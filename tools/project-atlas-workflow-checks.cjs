/* Reuse original records, separate map display settings, and keep an optional area. */
module.exports=async function(qa){
 const {page,ok}=qa;
 await qa.open('?empty=1#base=blank');
 const tabs=page.locator('#project-maps'),dialog=page.locator('#atlas-dialog');
 const action=name=>'[data-atlas-action="'+name+'"]';
 const {id,first}=await page.evaluate(async data=>{
  portal.map.jumpTo({center:[-77.07125,38.91215],zoom:17});
  const l=await PortalLayers.addGeoJSON('Knox building',data,{dataRole:'buildings'});
  PortalLayers.setStyle(l.id,{color:'#a85b17',opacity:0.42});
  PortalGISSelection.set(l,[l.data.features[0]],'replace');
  return {id:l.id,first:PortalAtlas.current().id};
 },qa.buildings);
 ok(await tabs.locator(action('switch')).count()===1,'A project starts with a single explore map');
 await tabs.locator(action('new')).click();
 await dialog.locator('[data-atlas-input]').selectOption(id);
 await dialog.locator('[data-atlas-name]').fill('Knox study');
 await dialog.locator(action('confirm')).click();
 const second=await page.evaluate(()=>PortalAtlas.current().id);
 ok(first!==second&&await page.evaluate(id=>PortalLayers.layers.size===1&&PortalAtlas.maps().every(m=>m.layerIds.includes(id))&&PortalGISSelection.count(PortalLayers.layers.get(id))===0,id),'Two maps reference one dataset with independent selections');
 await page.evaluate(id=>{
  portal.map.jumpTo({zoom:15});
  PortalLayers.setStyle(id,{color:'#205bce',opacity:0.88});
 },id);
 const switchTo=key=>tabs.locator('[data-atlas-id="'+key+'"]').click();
 await switchTo(first);
 ok(await page.evaluate(id=>{
  const l=PortalLayers.layers.get(id);
  return l.color==='#a85b17'&&l.opacity===0.42&&portal.map.getZoom()===17&&PortalGISSelection.count(l)===1;
 },id),'Returning restores camera, opacity, color and the original selection');
 await tabs.locator(action('options')).click();
 await dialog.locator(action('compare')).click();
 await page.locator('.atlas-comparison canvas').waitFor();
 await qa.screenshot('map-comparison.png');
 await tabs.locator(action('stop')).click();
 ok(await page.locator('.atlas-comparison').count()===0,'Closing comparison releases the extra map');
 await switchTo(second);
 ok(await page.evaluate(id=>PortalLayers.layers.get(id).color==='#205bce'&&portal.map.getZoom()===15,id),'The analysis map retains its own style');
 ok(await page.evaluate(id=>{
  PortalAtlas.removeLayer(id);
  const hidden=PortalLayers.layers.size===1&&!PortalLayers.layers.get(id).visible&&!PortalAtlas.contains(id)&&!PortalDataWorkspace.current();
  PortalAtlas.addLayer(id);return hidden&&PortalLayers.layers.get(id).visible;
 },id),'Remove from map leaves the project copy available to add again');
 const project=await page.evaluate(async()=>{
  const {project}=await PortalProject.collect('Two maps');
  const {project:shared}=await PortalProject.collect('Shared map',{workspaceState:false,visibleOnly:true});
  return {project,shared};
 });
 ok(project.project.layers.length===1&&project.project.presentation.atlas.maps.length===2&&!project.shared.presentation.atlas,'Project writes one copy of the records and public export excludes other maps');
 ok(await page.evaluate(async p=>{
  p.presentation.atlas.maps[0].layers[0].key='layer-999';
  try{await PortalProject.prepare(p);return false;}catch{return PortalAtlas.maps().length===2;}
 },project.project),'Invalid map references are rejected before replacing the project');
 ok(await page.evaluate(async p=>{
  await PortalProject.restore(await PortalProject.prepare(p));
  const before=PortalAtlas.current().name==='Knox study'&&PortalLayers.active.color==='#205bce';
  await PortalAtlas.switchTo(PortalAtlas.maps()[0].id);
  return before&&PortalLayers.active.color==='#a85b17'&&portal.map.getZoom()===17;
 },project.project),'Reloaded project preserves map names, references, styles and camera');
 await tabs.locator(action('new')).click();
 await dialog.locator('[data-atlas-name]').fill('Original records');
 await dialog.locator(action('confirm')).click();
 const panel=page.locator('#data-workspace-panel');
 await panel.locator('[data-dw-source]').selectOption(await page.evaluate(()=>PortalLayers.active.id));
 ok((await panel.locator('[data-dw-handoff-map]').innerText()).includes('Original records')&&await panel.locator('[data-dw-map]').inputValue()==='new'&&!await panel.locator('[data-dw-keep]').isChecked(),'The wizard offers a new analysis map with optional boundary saving');
 await panel.locator('[data-dw-load]').click();
 await page.waitForFunction(()=>PortalAtlas.maps().length===3&&!PortalDataWorkspace.loading);
 ok(await page.evaluate(()=>{
  const l=PortalDataWorkspace.current();
  return PortalAtlas.current().name==='Original records'&&l.data.features.length===3&&PortalAtlas.maps().filter(m=>m.layerIds.includes(l.id)).length===1&&
    PortalDataWorkspace.areas().length===0&&!!PortalDataWorkspace.loadingRange(l);
 }),'A new map receives the result without forcing a saved area or modifying the original map');
 await page.evaluate(async()=>{
  const l=PortalDataWorkspace.current();
  PortalDataWorkspace.hide();
  await PortalDataWorkspace.keepLoadingArea(l);
  PortalProjectContents.show('areas');
  PortalI18n.setLocale('zh-CN');
 });
 ok(await page.evaluate(()=>PortalDataWorkspace.areas().length===1&&PortalDataWorkspace.range().meta.areaId&&PortalDataWorkspace.range().meta.revision===1),'Recovering the original request creates a reusable vector with a stable ID');
 await qa.screenshot('study-areas-zh.png');
 ok(await page.evaluate(async()=>{
  const r=PortalGISRange.value(turf.polygon([[[-77.072,38.912],[-77.071,38.912],[-77.071,38.913],[-77.072,38.912]]]),'Triangle',{kind:'boundary'});
  const original=PortalDataWorkspace.area(),triangle=await PortalDataWorkspace.saveArea(r,'Triangle');
  PortalDataWorkspace.chooseArea(original.id);
  const node=document.createElement('div'),widget=PortalGISRange.mount(node);
  widget.setKind('saved');
  node.querySelector('[data-range-study]').value=triangle.id;
  const exact=await widget.resolve();
  node.querySelector('[data-range-method]').value='box';
  const envelope=await widget.resolve();
  const valid=exact.mask.geometry.coordinates[0].length===4&&envelope.mask.geometry.coordinates[0].length===5&&envelope.meta.sourceAreaId===exact.meta.areaId&&PortalDataWorkspace.area()===original;
  PortalLayers.remove(triangle.id);
  return valid;
 }),'A GIS range picker can use another exact boundary or its box without changing the active study area');

 await tabs.locator(action('new')).click();
 await dialog.locator('[data-atlas-kind]').selectOption('layout');
 await dialog.locator(action('confirm')).click();
 await page.locator('#map-composer-dialog[open]').waitFor();
 ok(await page.evaluate(()=>PortalAtlas.current().kind==='layout'&&PortalAtlas.maps().length===4&&PortalLayers.layers.size===3),'Layout uses the same data and opens the page designer');
 ok(!qa.errors.length,'No browser errors across map changes or project round trips');
};
