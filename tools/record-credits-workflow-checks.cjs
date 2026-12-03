/* Verify source credits with mixed original records and a prior Project's scalar credit. */
module.exports=async qa=>{
 const {page:p,ok}=qa;
 await qa.open('?empty=1&case=scoped-source-credits#base=blank');
 const result=await p.evaluate(async data=>{
  const [a,b,c]=data.features;
  a.properties.licence='Town survey';a.properties.Attribution='署名 Surveyor';
  b.properties.copyright='Different county';c.properties.license=null;
  const layer=await PortalLayers.addGeoJSON('Mixed original footprints',data,{license:'Layer terms',attribution:'Archive catalog',dataRole:'buildings'});
  layer.data.provenance={licenses:'Legacy project credit'};layer.cfg.provenance={licenses:['Archive catalog','Earlier source']};
  PortalGISSelection.set(layer,[layer.data.features[0],layer.data.features[2]],'replace');
  const selected=await PortalDataWorkspace.capture(layer,{mode:'selection'}),all=await PortalDataWorkspace.capture(layer,{mode:'all'});
  const mapSource=PortalComposer.sources().layers.find(entry=>entry.name===layer.cfg.name);
  const csv=PortalComposer.prepareExport(selected,{format:'csv'}),geo=PortalComposer.prepareExport(selected,{format:'geojson'}),exported=JSON.parse(geo.body);
  const derived=PortalGISCore.result(selected.features,[selected],'selected-to-layer');
  return {selected:selected.provenance.licenses,all:all.provenance.licenses,map:mapSource.licenses,csv:csv.metadata.licenses,rows:csv.body,geo:exported.provenance.licenses,derived:derived.provenance.licenses,empty:PortalAnalysisData.collectLicenses([{properties:{license:null}}],{cfg:{}})};
 },qa.buildings);
 const scoped=['Town survey','署名 Surveyor','Legacy project credit','Layer terms','Archive catalog','Earlier source'];
 for(const kind of ['selected','csv','geo','derived'])ok(scoped.every(s=>result[kind].includes(s))&&!result[kind].includes('Different county')&&new Set(result[kind]).size===result[kind].length,kind+' preserves both original selected credits and deduplicated inherited credits, excluding the unselected county');
 ok(['all','map'].every(kind=>scoped.concat('Different county').every(s=>result[kind].includes(s))),'A whole-layer report and a map source include credits from all three displayed records');
 ok(result.rows.includes('Town survey')&&!result.rows.includes('Different county')&&result.empty.length===0,'CSV preserves the selected raw credit fields and absent credits stay absent');
 ok(!qa.errors.length,'Mixed-source analyses and exports complete without an uncaught error');
};
