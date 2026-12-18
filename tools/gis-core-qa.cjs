/* Actual Turf, coordinate conversion and original-vector GIS primitives. */
const fs=require('fs'),path=require('path'),vm=require('vm'),assert=require('assert'),root=path.resolve(__dirname,'..'),checks=[];
const ok=(v,m)=>{assert(v,m);checks.push(m);console.log('PASS',m);};
const ctx={console,setTimeout,clearTimeout,URL,DOMException,AbortController,document:{addEventListener(){}},localStorage:{getItem(){return null;},setItem(){}}};ctx.globalThis=ctx;ctx.window=ctx;vm.createContext(ctx);
for(const f of ['vendor/turf-7.2.0.min.js','vendor/proj4-2.12.1.js','workspace-crs.js','study-relations.js','analysis-data.js','inventory.js','gis-core.js']){const p=path.join(root,f);if(!fs.existsSync(p))throw Error('Missing '+f);vm.runInContext(fs.readFileSync(p,'utf8'),ctx,{filename:f});}
const G=ctx.PortalGISCore,T=ctx.turf,feature=(id,x=0)=>({type:'Feature',id,properties:{id,zero:0,flag:false,missing:null,long:'9007199254740993123'},geometry:{type:'Polygon',coordinates:[[[x,0],[x+1,0],[x+1,1],[x,1],[x,0]]]}}),a=feature('duplicate'),b=feature('duplicate',2),snapshot=features=>({features,fields:['id','zero','flag','missing','long'],provenance:{name:'Original source',featureRole:'buildings',autoHeight:true,heightField:'height_m',scopeLabel:'Loaded source',spatialEligible:true,licenses:['Source license'],vertexCount:features.length*5},capabilities:{geometryAnalysis:true,wholeLayer:true}}),range={mask:T.bboxPolygon([-.5,-.5,.5,1.5]),bounds:[-.5,-.5,.5,1.5],label:'Mask',meta:{kind:'box'}};
(async()=>{
 const p=ctx.PortalCRS.fromWGS84([-77,39],'EPSG:3857'),q=ctx.PortalCRS.fromWGS84([-76.99,39.01],'EPSG:3857'),mask=G.box([...p,...q],'EPSG:3857'),extent=T.bbox(mask);
 ok(Math.abs(extent[0]+77)<1e-8&&Math.abs(extent[3]-39.01)<1e-8&&mask.geometry.coordinates[0].length===65,'Projected rectangle edges are converted from working CRS with densification');
 assert.throws(()=>G.box([1,0,0,1],'EPSG:4326'),/increasing/);ok(true,'Reversed input extents cannot become a plausible boundary');
 assert.throws(()=>G.boundary('0,0\n1,1\n0,1\n1,0','EPSG:4326'),/invalid|crosses/);ok(true,'A self-crossing boundary is rejected');
 const stale={...a,bbox:[50,50,51,51],geometry:{...a.geometry,bbox:[50,50,51,51]}},staleMask={...range.mask,bbox:[-40,-40,-39,-39]};
 ok(G.filter([stale],staleMask)[0]===stale&&(await G.filterAsync([stale,b],staleMask))[0]===stale,'Spatial filters use actual geometry while preserving original record identity and supplied metadata');
 const inside=T.point([.2,.2]);
 ok(G.filter([inside],staleMask,'within').length===1&&G.filter([inside],staleMask,'representative-point').length===1,'Within and representative-point predicates honor the same actual boundary');
 const input=[a,b],before=JSON.stringify(input),extracted=await G.process([snapshot(input)],'extract-mask',{range});
 ok(extracted.features.length===1&&JSON.stringify(extracted.features[0])===JSON.stringify(a),'Extract by mask retains complete original outlines and every attribute');
 ok(extracted.provenance.featureRole==='buildings'&&extracted.provenance.autoHeight,'Full-outline extraction retains building semantics without inventing values');
 const clipped=await G.process([snapshot(input)],'clip',{range});ok(T.area(clipped.features[0])<T.area(a)&&clipped.provenance.operation==='clip','Clip changes outlines and records derived-geometry provenance');
 const erased=await G.process([snapshot([a])],'erase',{range});ok(erased.features.length===1&&T.bbox(erased.features[0])[0]===.5&&!erased.provenance.autoHeight,'Erase subtracts the mask without inheriting automatic 3D height');
 const merged=await G.process([snapshot([a]),snapshot([b])],'merge');ok(merged.features.length===2&&merged.features.every(f=>f.id==='duplicate')&&merged.features[0].properties.gis_source_layer==='Original source','Merge keeps duplicate source IDs, records and source-layer lineage');
 const collision=feature('x');collision.properties.gis_source_layer='Original value';const m=await G.process([snapshot([collision]),snapshot([a])],'merge');ok(m.features[0].properties.gis_source_layer==='Original value'&&m.features.every(f=>f.properties[m.provenance.sourceLayerField]==='Original source')&&m.provenance.sourceLayerField==='gis_source_layer_','Merge uses one discoverable source field across different schemas and preserves conflicting original attributes');
 const mergeAbort=new AbortController(),many=snapshot(Array(750).fill(a));
 setTimeout(()=>mergeAbort.abort(),0);
 await assert.rejects(G.process([many,many],'merge',{signal:mergeAbort.signal}),{name:'AbortError'});
 ok(many.features.length===750&&!Object.hasOwn(a.properties,'gis_source_layer'),'A canceled merge leaves the original layers intact and produces no partial output');
 const dissolved=await G.process([snapshot([a,feature('overlap',.5)])],'dissolve');ok(dissolved.features.length===1&&dissolved.features[0].properties.gis_record_count===2&&dissolved.provenance.autoHeight===false,'Dissolve unions overlapping polygons and drops automatic height assumptions');
 const dedup=await G.process([snapshot([a,JSON.parse(JSON.stringify(a)),b])],'deduplicate');ok(dedup.features.length===2,'Exact duplicate removal keeps the first geometry without conflating other duplicate IDs');
 const multi={...a,geometry:{type:'MultiPolygon',coordinates:[a.geometry.coordinates,b.geometry.coordinates]}};const singles=await G.process([snapshot([multi])],'singlepart');ok(singles.features.length===2&&singles.features.every(f=>f.geometry.type==='Polygon'),'Multipart conversion yields individual polygon records');
 ok(G.compare(null,'gt','1')===false&&G.compare(undefined,'ne','x')===false&&G.compare(null,'is-null','')&&G.compare(undefined,'missing',''),'Attribute selection distinguishes null, missing and comparable values');
 ok(G.compare('9007199254740993123','gt','9007199254740993122')&&G.compare(false,'eq','false')&&!G.compare(false,'eq','unknown'),'Attribute comparison preserves exact long IDs and boolean values');
 ok(JSON.stringify(input)===before,'GIS operations leave source geometry, nulls and raw values unchanged');
 const oldCells=G.limits.cells;G.limits.cells=1;
 const broad={mask:T.bboxPolygon([0,0,.2,.2]),bounds:[0,0,.2,.2],label:'Large range',meta:{kind:'box',licenses:['Boundary terms']}},owned={type:'Feature',properties:{usbf_id:'owned',height_m:12},geometry:T.bboxPolygon([.08,.08,.12,.12]).geometry};
 const remote={id:'remote',cfg:{type:'viewport',driver:'usbf',id:'usbf-live',analysisMode:'on-demand',license:'Data terms'},heightField:'height_m',fields:['usbf_id','height_m'],data:{features:[]},ensureData:async({bounds})=>({data:{type:'FeatureCollection',features:[owned]},fields:['usbf_id','height_m'],loaded:true,viewLimited:false,viewBounds:bounds,viewLoadedAt:'2026-11-03',viewBytes:16,release:{name:'USBF_v1',updated:'fixed',files:[{path:'original.parquet',sha256:'a'.repeat(64)}]}})};
 const partial=await G.capture(remote,{range:broad});ok(partial.features.length===1&&partial.provenance.limited&&partial.provenance.loadingCoverage.completePlan===false,'A large original-data request cannot claim complete coverage after its cell budget stops');
 ok(partial.provenance.release.files[0].path==='original.parquet'&&partial.provenance.licenses.includes('Boundary terms'),'Partitioned loading retains exact source-file and boundary-license provenance');
 const emptyRemote={...remote,ensureData:async({bounds})=>({data:{features:[]},viewBounds:bounds,viewBytes:8,release:{updated:'verified',releaseRef:{manifestSha256:'b'.repeat(64)}}})};
 const smallBox=[.1,.1,.101,.101],localArea={label:'No buildings',bounds:smallBox,mask:T.bboxPolygon(smallBox),meta:{crs:'EPSG:4326'}};
 const cached=await remote.ensureData({bounds:smallBox});cached.data.features.push({...owned,properties:{usbf_id:'another'}});
 const cachedRemote={...remote,ensureData:async()=>Object.freeze(cached)},oldRecords=G.limits.records;
 try{
  G.limits.records=1;
  const capped=await G.capture(cachedRemote,{range:localArea});
  ok(capped.features.length===1&&capped.provenance.limited&&capped.provenance.loadingCoverage.browserLimitReached,'A record cap flags only the current browser request as partial');
 }finally{G.limits.records=oldRecords;}
 const reloaded=await G.capture(cachedRemote,{range:localArea});
 ok(cached.data.features.length===2&&!cached.viewLimited&&reloaded.features.length===2&&!reloaded.provenance.limited,'A second read can use every original record from the same immutable loader response');
 const completedZero=await G.capture(emptyRemote,{range:localArea,allowEmpty:true}),partialZero=await G.capture(emptyRemote,{range:broad,allowEmpty:true});
 ok(!completedZero.features.length&&!completedZero.provenance.limited&&completedZero.provenance.loadingCoverage.completedCells===1&&completedZero.provenance.release.releaseRef.manifestSha256==='b'.repeat(64),'A successful empty original-data query retains checked cells and the source release');
 ok(!partialZero.features.length&&partialZero.provenance.limited&&partialZero.provenance.loadingCoverage.browserLimitReached,'An empty partial query cannot claim the entire boundary was checked');
 await assert.rejects(G.capture({...emptyRemote,ensureData:async()=>{throw Error('Provider unavailable');}},{range:localArea,allowEmpty:true}),/Provider unavailable/);
 ok(true,'An unavailable provider cannot be recorded as a completed zero-row request');
 G.limits.cells=oldCells;const controller=new AbortController();controller.abort();await assert.rejects(G.capture(remote,{range:broad,signal:controller.signal}),{name:'AbortError'});ok(true,'Cancelled area loading cannot return an analytical dataset');
 console.log(JSON.stringify({passed:true,checks:checks.length}));
})().catch(e=>{console.error(e.stack);process.exitCode=1;});
