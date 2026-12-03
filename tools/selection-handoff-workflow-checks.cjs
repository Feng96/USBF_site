/* Hand off a spatial selection, with a map and file that use the same original rows. */
const fs=require('fs'),path=require('path');
module.exports=async qa=>{
 const p=qa.page,{ok}=qa;
 await qa.open();
 const project=await p.evaluate(async()=>{
  const mask=PortalGISRange.value(PortalGISCore.box([-78,37,-77.9,37.1]),'Separate saved area',{kind:'box',crs:'EPSG:4326'});
  await PortalDataWorkspace.saveArea(mask,'Separate saved area');
  const features=Array.from({length:320},(_,i)=>{
   const x=-77+(i%20)*.0006,y=39+Math.floor(i/20)*.0006;
   return {type:'Feature',id:'original-duplicate',properties:{original_row:i,group:i<240?'handoff':'other',long_id:'900719925474099312'+i,empty:null,flag:false},geometry:{type:'Polygon',coordinates:[[[x,y],[x+.0002,y],[x+.0002,y+.0002],[x,y+.0002],[x,y]]]}};
  });
  const l=await PortalLayers.addGeoJSON('Handoff source',{type:'FeatureCollection',features},{dataRole:'buildings'});PortalInventory.openTable(l.id,{scope:'loaded'});
  return {id:l.id,area:JSON.stringify(PortalDataWorkspace.range()),features:features.slice(0,240)};
 });
 const select=p.locator('#table-selection-actions');
 await select.locator('summary').click();
 ok(await select.locator('[data-table-check-mode]').isVisible()&&await select.locator('[data-table-selection-action="selected-new"]').isDisabled(),'Multi-selection is available before the first record is selected and data actions wait for a selection');
 await select.locator('summary').click();
 await p.locator('#workspace-tools-toggle').click();await p.locator('#toolbar-select-trigger').click();await p.locator('[data-gis-action="attribute-select"]').click();
 await p.locator('[data-query-field]').selectOption('group');await p.locator('[data-query-value]').fill('handoff');await p.locator('#gis-attribute-selection button[type=submit]').click();await p.locator('[data-query-close]').click();
 await p.waitForFunction(()=>document.querySelector('[data-table-selection-count]').textContent==='240');
 const command=async name=>{await select.locator('summary').click();await select.locator('[data-table-selection-action="'+name+'"]').click();};
 const visible=()=>p.evaluate(()=>{
  const selected=PortalGISSelection.features(),b=PortalGISCore.extent(selected),map=portal.map,viewport=map.getContainer().getBoundingClientRect(),table=document.querySelector('#attribute-table').getBoundingClientRect();
  const corners=[[b[0],b[1]],[b[2],b[1]],[b[2],b[3]],[b[0],b[3]]].map(c=>map.project(c));
  return corners.every(c=>c.x>=0&&c.y>=0&&c.x<=viewport.width&&c.y<table.top-viewport.top);
 });
 await p.locator('#table-search').fill('intentionally unmatched');
 await command('zoom-selection');
 ok(await visible()&&await p.evaluate(area=>JSON.stringify(PortalDataWorkspace.range())===area,project.area),'All 240 selected buildings fit above the open desktop table and the saved study area stays fixed');
 await p.setViewportSize({width:390,height:844});await p.evaluate(()=>{portal.map.jumpTo({center:[-120,35],zoom:4});portal.map.resize();});await command('zoom-selection');
 ok(await visible(),'The same selection fits in the visible map on a phone');
 await p.locator('#interface-language').selectOption('zh-CN');await select.locator('summary').click();
 ok((await select.locator('[data-table-selection-action="export-selected-geojson"]').innerText()).includes('GeoJSON')&&await select.locator('.table-selection-menu').evaluate(el=>{const r=el.getBoundingClientRect();return r.left>=0&&r.right<=innerWidth;}),'A phone shows the selected-object export format in the localized action menu');
 const file=await qa.download(()=>select.locator('[data-table-selection-action="export-selected-geojson"]').click());
 const exported=JSON.parse(fs.readFileSync(file));
 ok(path.basename(file)==='Handoff source-selected-240.geojson','The downloaded filename identifies its source layer, selected count and GeoJSON format');
 ok(JSON.stringify(exported.features)===JSON.stringify(project.features)&&exported.provenance.inputContract.recordCount===240&&exported.provenance.inputContract.selectedSourceRows.at(-1)===239,'Selected GeoJSON retains all 240 complete original shapes, duplicate IDs, raw values and source rows despite the empty table search');
 await p.setViewportSize({width:1440,height:960});
 await p.evaluate(async id=>{
  const l=PortalLayers.layers.get(id),fixed=l.data.features.slice(175,183);
  PortalInventory.openTable(id,{scope:'loaded',records:fixed,contract:PortalDataWorkspace.inputContract(l,'selection',fixed)});
  await PortalLayers.addGeoJSON('Unrelated active layer',{type:'FeatureCollection',features:[{type:'Feature',properties:{other:true},geometry:{type:'Point',coordinates:[-110,30]}}]});
 },project.id);
 await p.waitForFunction(()=>document.querySelector('[data-table-selection-count]').textContent==='8');
 const fixedFile=await qa.download(()=>command('export-selected-geojson'),'fixed-input.geojson');
 ok(JSON.parse(fs.readFileSync(fixedFile)).features.map(f=>f.properties.original_row).join(',')==='175,176,177,178,179,180,181,182'&&await p.evaluate(()=>PortalLayers.active.cfg.name==='Unrelated active layer'),'A pinned table exports the selection inside its eight-record input even when another layer is active');
 await command('selected-new');await p.waitForFunction(()=>PortalLayers.active.cfg.name.includes('selected'));
 ok(await p.evaluate(()=>PortalLayers.active.data.features.length===8&&PortalLayers.active.data.provenance.lineage[0].inputContract.recordCount===8),'The table creates a reusable layer from exactly the same eight selected source records');
 // A separate browser context represents a teammate's new project and storage.
 const context=await qa.browser.newContext({viewport:{width:1440,height:960}}),recipient=await context.newPage();
 try{
  await recipient.route('**/*',route=>new URL(route.request().url()).origin===new URL(qa.base).origin?route.continue():route.abort());
  await recipient.goto(qa.base+'?empty=1#base=blank');await recipient.waitForFunction(()=>window.portal?.ready&&window.PortalImport);
  await recipient.locator('[data-add-data]:visible').first().click();await recipient.locator('#source-tab-file').click();
  const before=await recipient.evaluate(()=>portal.map.getCenter().toArray());await recipient.locator('#data-file').setInputFiles(file);await recipient.locator('#data-local-form [type=submit]').click();
  await recipient.waitForFunction(()=>PortalLayers.active?.data?.features.length===240);
  const received=await recipient.evaluate(async()=>{const l=PortalLayers.active,saved=(await PortalProject.collect('Recipient project')).project;await PortalProject.restore(await PortalProject.prepare(saved));return {features:PortalLayers.active.data.features,sourceRows:PortalLayers.active.data.provenance.inputContract.selectedSourceRows,center:portal.map.getCenter().toArray(),usable:PortalDataWorkspace.ready(PortalLayers.active),scope:PortalDataWorkspace.area()?.cfg.name||null};});
  ok(JSON.stringify(received.features)===JSON.stringify(project.features)&&received.sourceRows.length===240&&received.usable&&!received.scope&&received.center.every((n,i)=>Math.abs(n-before[i])<1e-6),'A fresh teammate project imports the selected buildings through Add data, keeps its own map view and restores complete analytical records after saving');
 }finally{await context.close();}
 ok(!qa.errors.length,'Selection navigation, scoped export and re-import produced no uncaught browser errors');
 fs.writeFileSync(path.join(qa.out,'selection-handoff.json'),JSON.stringify({checks:qa.checks},null,2));
};
