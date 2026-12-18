/* Offline consistency checks using the exact Turf bundle in the browser. */
const assert=require('node:assert/strict');
global.turf=require('../vendor/turf-7.2.0.min.js');
for(const file of ['study-relations','analysis-data','gis-core','study-reports'])require('../'+file+'.js');
const R=PortalStudyRelations,G=PortalGISCore,A=PortalAnalysisData;
const b=(...coords)=>turf.bboxPolygon(coords);
const ring=(...coords)=>b(...coords).geometry.coordinates[0];
const area=turf.polygon([ring(0,0,10,10),ring(4,4,6,6)]);
const areaInfo=R.prepare(area);
const multi=(...features)=>turf.multiPolygon(features.map(f=>f.geometry.coordinates));
const expected={
 within:[b(1,1,2,2),b(0,0,2,2),area,turf.point([1,1]),turf.multiPoint([[1,1],[0,2]]),multi(b(1,1,2,2),b(8,8,9,9)),turf.multiLineString([[[0,3],[3,3]],[[0,4],[0,6]]])],
 partial:[b(9,1,11,3),b(1,1,8,8),multi(b(1,1,2,2),b(12,12,13,13)),turf.lineString([[1,5],[9,5]]),turf.multiLineString([[[1,1],[2,2]],[[13,13],[14,14]]]),turf.multiPoint([[5,5],[1,1]])],
 touches:[b(10,2,11,3),b(10,10,11,11),b(4,4,6,6),turf.point([4,5]),turf.point([0,0]),turf.lineString([[0,1],[0,2]]),turf.lineString([[-1,1],[1,-1]])],
 outside:[b(12,12,13,13),b(4.1,4.1,5.9,5.9),turf.point([5,5]),turf.lineString([[11,10],[11,5]])]
};
const absent=[null,{type:'Point',coordinates:[]},{type:'Polygon',coordinates:[]},{type:'MultiPolygon',coordinates:[]},{type:'GeometryCollection',geometries:[]}].map(geometry=>({type:'Feature',geometry,properties:{}}));
const mkLayer=(id,features)=>({id,cfg:{type:'geojson',name:id},data:turf.featureCollection(features),fields:['usbf_id','height_m'],loaded:true});
(async()=>{
 for(const [key,features] of Object.entries(expected)){
  for(const feature of features){
   const classification=R.classify(R.source(feature),areaInfo);
   assert.equal(classification.relation,key,JSON.stringify(feature.geometry));
   for(const mode of Object.keys(expected))assert.equal(G.filter([feature],area,mode).length,Number(mode===key));
   assert.equal(G.filter([feature],area).length,Number(key!=='outside'));
  }
 }
 for(const p of Object.keys(R.labels))assert.deepEqual(G.filter(absent,area,p),[]);
 assert.throws(()=>G.filter([],area,'unknown'),/supported spatial/);
 assert.throws(()=>G.filter([],absent[2],'outside'),/nonempty/);
 const stale=b(1,1,2,2);stale.bbox=stale.geometry.bbox=[-50,-50,-49,-49];
 const staleMask={...area,bbox:[30,30,40,40]};
 assert.equal((await G.filterAsync([stale],staleMask,'within'))[0],stale);
 assert.equal(G.filter([stale],staleMask,'area-overlap')[0],stale);
 assert.equal(G.filter([stale],staleMask,'representative-point')[0],stale);
 const left=b(0,0,5,5),right=b(5,0,10,5),across=b(3,1,7,2),other=b(12,1,13,2);
 const records=[across,b(1,1,2,2),b(-1,1,0,2),other,...absent];
 records.forEach((feature,i)=>{feature.properties={usbf_id:'repeat',height_m:10+i};});
 const buildings=mkLayer('buildings',records),zones=mkLayer('zones',[left,right]);
 const before=JSON.stringify(records);
 const snapshot=await A.capture(buildings),reference=await A.capture(zones);
 const query=predicate=>A.run(snapshot,'filter',{reference,predicate});
 const inside=await query('within');
 assert.equal(inside.features.length,2);
 assert.deepEqual(inside.features[0],across);
 assert.equal(inside.analysis.summaries[0].excluded,absent.length);
 assert.deepEqual((await query('outside')).features,[other]);
 assert.equal((await query('intersects')).features.length,3);
 assert.equal((await query('touches')).features.length,1);
 assert.equal((await query('area-overlap')).features.length,2);
 assert.equal((await query('partial')).features.length,0);
 await assert.rejects(query('no-such-predicate'),/supported spatial/);
 const aggregate=await A.run(snapshot,'aggregate',{reference,predicate:'partial'});
 assert.equal(aggregate.features.length,2);
 for(const row of aggregate.analysis.summaries){
  assert.equal(row.matched,1);assert.equal(row.outside+row.within+row.partial+row.touches+row.excluded,records.length);
  assert.equal(row.intersects,row.within+row.partial+row.touches);
  assert.equal(row.wholeAreaM2,turf.area(across));
  assert(Math.abs(row.intersectionAreaM2*2-row.wholeAreaM2)<.01);
 }
 const cancelled=new AbortController();cancelled.abort();
 await assert.rejects(A.run(snapshot,'filter',{reference,signal:cancelled.signal}),{name:'AbortError'});
 global.PortalLayers={layers:new Map([[buildings.id,buildings],[zones.id,zones]])};
 global.PortalDataWorkspace={isArea:()=>false,ready:()=>true,coverage:()=>'',records:(l,mode)=>mode==='selection'?[across]:l.data.features};
 global.PortalGISSelection={features:()=>[across]};
 const report=await PortalStudyReports.runZones(buildings,zones,{mode:'selection',predicate:'partial'});
 assert.equal(report.rows.length,2);
 for(const row of report.rows){assert.equal(row.inputRecords,1);assert.equal(row.records,1);assert.equal(row.meanHeight,10);}
 const all=await PortalStudyReports.runZones(buildings,zones);
 assert.equal(all.rows[0].records,3);assert.equal(all.rows[0].touches,1);assert.equal(all.rows[0].excluded,absent.length);
 assert.equal(all.rows[0].wholeBuildingAreaM2>all.rows[0].intersectionAreaM2,true);
 assert.equal(all.output.features[0].properties[all.outputFields.intersection_area_m2],all.rows[0].intersectionAreaM2);
 const outside=await PortalStudyReports.runZones(buildings,zones,{predicate:'outside'});
 assert.equal(outside.rows[0].densityPerKm2,null);
 assert.equal(outside.output.provenance.zonalReport.defaultMetricField,outside.outputFields.building_records);
 assert.equal(JSON.stringify(records),before);
 const local=mkLayer('native',[]);local.cfg.nativeSource={workspaceId:'native'};
 await assert.rejects(PortalStudyReports.runZones(local,zones,{predicate:'outside'}),/Native zone reports/);
 console.log('PASS Spatial predicates, multi-part geometry, empty records, set membership, per-zone measurements, selections and native guard');
})().catch(error=>{console.error(error);process.exitCode=1;});
