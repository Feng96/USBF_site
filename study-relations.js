/* Whole-record relationships against a polygon or the union of several polygons.
   Empty records have no spatial relationship, even for a disjoint query. */
(function(root){
 'use strict';
 const T=()=>root.turf;
 const labels=Object.freeze({
  intersects:'Intersects · includes boundary contact',
  within:'Within · fully inside',
  partial:'Partly inside',
  touches:'Touches only',
  outside:'Outside · disjoint',
  'area-overlap':'Positive area inside',
  'representative-point':'Representative point inside or on the boundary'
 });
 const descriptions={
  intersects:'Include any contact, even a shared edge or corner.',
  within:'No part lies outside and some interior lies inside. A footprint may share an edge with the area.',
  partial:'Some interior lies inside and some part lies outside. A shared edge alone does not qualify.',
  touches:'The geometries meet only at the boundary. They share no interior.',
  outside:'Only disjoint records in the chosen input qualify. Areas beyond the loaded data are not searched.',
  'area-overlap':'Include polygons with positive area inside, including fully contained polygons. Boundary contact alone contributes zero.',
  'representative-point':'Test one point on each feature, including points on the boundary. The rest of the feature may extend outside.'
 };
 function check(predicate='intersects'){
  if(!Object.hasOwn(labels,predicate))throw Error('Choose a supported spatial relationship.');
  return predicate;
 }
 const ui=s=>root.PortalI18n?.t(s)||s;
 function note(predicate,scope){
  const parts=[descriptions[check(predicate)]];
  if(predicate==='outside'&&scope==='area')parts.push('The input already intersects the saved area. Choose all workset records or a selection to find records outside that same area.');
  return parts.map(ui).join(' ');
 }
 function options(){
  return Object.entries(labels).map(([id,text])=>'<option value="'+id+'" data-i18n>'+text+'</option>').join('');
 }
 // Ignore caller-supplied bboxes, which may refer to an earlier transformation.
 function geometry(value){
  const g=value?.type==='Feature'?value.geometry:value;
  if(!g)return null;
  if(g.type==='GeometryCollection'){
   const geometries=g.geometries.map(geometry).filter(Boolean);
   return geometries.length?{type:g.type,geometries}:null;
  }
  if(!Array.isArray(g.coordinates))throw Error('Invalid geometry coordinates.');
  return g.coordinates.length?{type:g.type,coordinates:g.coordinates}:null;
 }
 const overlaps=(a,b)=>a[0]<=b[2]&&a[2]>=b[0]&&a[1]<=b[3]&&a[3]>=b[1];
 const contains=(a,b)=>a[0]<=b[0]&&a[1]<=b[1]&&a[2]>=b[2]&&a[3]>=b[3];
 const polygon=g=>g.type==='Polygon'||g.type==='MultiPolygon';
 function source(value){
  const g=geometry(value);if(!g)return null;
  const bounds=T().bbox(g);if(!bounds.every(Number.isFinite))return null;
  return {g,bounds};
 }
 function prepare(mask){
  const area=source(mask);
  if(!area||!polygon(area.g))throw Error('Choose a nonempty polygon boundary.');
  return area;
 }
 function union(features){
  if(!features.length)throw Error('Choose a nonempty polygon boundary.');
  if(features.length===1)return prepare(features[0]);
  return prepare(T().union(T().featureCollection(features.map(f=>T().feature(prepare(f).g)))));
 }
 function intersects(item,area){
  return overlaps(item.bounds,area.bounds)&&T().booleanIntersects(item.g,area.g);
 }
 const pointInside=(p,area)=>T().booleanPointInPolygon(p,area.g);
 function representative(item,area){
  return overlaps(item.bounds,area.bounds)&&pointInside(T().pointOnFeature(T().feature(item.g)),area);
 }
 // "Within" requires no exterior points and at least one interior point.
 // Splitting every line segment at boundary intersections also catches paths
 // which leave a concave area or cross holes between two inside endpoints.
 function pointsAndLines(g,area){
  let interior=false,exterior=false,contact=false;
  function probe(p){
   if(!pointInside(p,area))exterior=true;
   else if(T().booleanPointInPolygon(p,area.g,{ignoreBoundary:true}))interior=true;
   else contact=true;
  }
  function segment(a,b){
   const dx=b[0]-a[0],dy=b[1]-a[1];
   if(!dx&&!dy)return;
   const cuts=[0,1],at=f=>[a[0]+f*dx,a[1]+f*dy];
   if(!area.rings)area.rings=area.g.type==='Polygon'?area.g.coordinates:area.g.coordinates.flat();
   for(const ring of area.rings)for(let j=1;j<ring.length;j++){
    const c=ring[j-1],d=ring[j],ex=d[0]-c[0],ey=d[1]-c[1],x=c[0]-a[0],y=c[1]-a[1];
    const cross=dx*ey-dy*ex;
    if(cross){
     const t=(x*ey-y*ex)/cross,u=(x*dy-y*dx)/cross;
     if(t>=0&&t<=1&&u>=0&&u<=1){cuts.push(t);contact=true;}
    }else if(x*dy===y*dx){
     for(const q of [c,d]){
      const t=Math.abs(dx)>=Math.abs(dy)?(q[0]-a[0])/dx:(q[1]-a[1])/dy;
      if(t>=0&&t<=1){cuts.push(t);contact=true;}
     }
    }
   }
   cuts.sort((a,b)=>a-b);
   for(let j=1;j<cuts.length;j++)if(cuts[j]>cuts[j-1])probe(at((cuts[j]+cuts[j-1])/2));
  }
  if(g.type==='Point')probe(g.coordinates);
  else if(g.type==='MultiPoint')g.coordinates.forEach(probe);
  else if(g.type==='LineString'||g.type==='MultiLineString'){
   for(const line of g.type==='LineString'?[g.coordinates]:g.coordinates){
    line.forEach(probe);
    for(let i=1;i<line.length&&!(interior&&exterior);i++)segment(line[i-1],line[i]);
   }
  }else throw Error('Unsupported geometry type: '+g.type);
  return {interior,exterior,contact};
 }
 function topology(item,area){
  const {g,bounds}=item;
  const result={interior:false,exterior:false,contact:false,wholeAreaM2:0,intersectionAreaM2:0};
  if(g.type==='GeometryCollection'){
   for(const member of g.geometries){
    const sub=source(member);if(!sub)continue;
    const info=topology(sub,area);
    for(const key of ['interior','exterior','contact'])result[key]||=info[key];
    result.wholeAreaM2+=info.wholeAreaM2;result.intersectionAreaM2+=info.intersectionAreaM2;
   }
   return result;
  }
  if(polygon(g))result.wholeAreaM2=T().area(g);
  if(!overlaps(bounds,area.bounds))return {...result,exterior:true};
  if(!polygon(g))return {...result,...pointsAndLines(g,area)};
  if(!intersects(item,area))return {...result,exterior:true};
  // A vertex-only containment test misses holes and concave edges. Polygon
  // difference handles both and works on disconnected MultiPolygons.
  const pair=T().featureCollection([T().feature(g),T().feature(area.g)]);
  if(contains(area.bounds,bounds)&&!T().difference(pair)){
   return {...result,interior:true,intersectionAreaM2:result.wholeAreaM2};
  }
  const common=T().intersect(pair),inside=common?T().area(common):0;
  return {...result,exterior:true,contact:inside===0,interior:inside>0,intersectionAreaM2:inside};
 }
 function classify(item,area){
  if(!item)return null;
  const {interior,exterior,contact,wholeAreaM2,intersectionAreaM2}=topology(item,area);
  const relation=interior?(exterior?'partial':'within'):contact?'touches':'outside';
  return {relation,wholeAreaM2,intersectionAreaM2};
 }
 function matches(info,predicate,item,area){
  if(!info)return false;
  if(predicate==='intersects')return info.relation!=='outside';
  if(predicate==='area-overlap')return info.intersectionAreaM2>0;
  if(predicate==='representative-point')return representative(item,area);
  return info.relation===predicate;
 }
 function matcher(mask,predicate='intersects'){
  check(predicate);
  const area=prepare(mask);
  return feature=>{
   const item=source(feature);if(!item)return false;
   // Keep the common interactive selection path free of polygon overlay.
   if(predicate==='intersects'||predicate==='outside')return intersects(item,area)===(predicate==='intersects');
   if(predicate==='representative-point')return representative(item,area);
   return matches(classify(item,area),predicate,item,area);
  };
 }
 function summary(name,predicate){
  return {name,predicate:check(predicate),matched:0,within:0,partial:0,touches:0,outside:0,intersects:0,positiveArea:0,excluded:0,wholeAreaM2:0,intersectionAreaM2:0};
 }
 function accumulate(row,item,area){
  const info=classify(item,area);
  if(!info){row.excluded++;return false;}
  row[info.relation]++;
  if(info.relation!=='outside')row.intersects++;
  if(info.intersectionAreaM2>0)row.positiveArea++;
  if(!matches(info,row.predicate,item,area))return false;
  row.matched++;row.wholeAreaM2+=info.wholeAreaM2;row.intersectionAreaM2+=info.intersectionAreaM2;
  return true;
 }
 // A transient reference only. Saving or switching the active area is unnecessary.
 function savedZones(){
  const layers=root.PortalDataWorkspace.areas();
  if(!layers.length)throw Error('Choose a saved study area.');
  const licenses=new Set(),features=[];let limited=false;
  for(const layer of layers){
   const p=layer.data.provenance,range=p.workspaceArea.range;
   for(const license of [layer.cfg.license,...(p.licenses||[]),...(range.meta?.licenses||[])])if(license)licenses.add(license);
   limited||=!!(layer.viewLimited||p.limited||range.meta?.limited);
   features.push({type:'Feature',properties:{name:layer.cfg.name,area_id:range.meta?.areaId||layer.id},geometry:range.mask.geometry});
  }
  return {id:'__zones__',cfg:{type:'geojson',name:ui('All saved study areas')},fields:['name','area_id'],data:{type:'FeatureCollection',features,provenance:{licenses:[...licenses],limited,spatialEligible:true,autoHeight:false}}};
 }
 root.PortalStudyRelations={labels,note,options,check,source,prepare,union,matcher,classify,summary,accumulate,savedZones};
})(globalThis);
