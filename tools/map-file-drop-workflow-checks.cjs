/* Trusted Chromium file drags exercise exactly the same import form as a chooser. */
const fs=require('fs'),path=require('path');
module.exports=async qa=>{
 const p=qa.page,{ok}=qa;await qa.open('?empty=1#base=blank');
 const dir=path.join(qa.out,'input-files');fs.mkdirSync(dir,{recursive:true});
 const write=(name,content)=>{const f=path.join(dir,name);fs.writeFileSync(f,content);return f;};
 const cdp=await qa.context.newCDPSession(p);const outboundWrites=[];
 p.on('request',request=>{if(/^(POST|PUT|PATCH)$/i.test(request.method())&&/^https?:/.test(request.url())&&new URL(request.url()).origin!==new URL(qa.base).origin)outboundWrites.push(request.url());});
 async function osDrag(files,steps=['dragEnter','dragOver','drop'],target='#map'){
  const rect=await p.locator(target).boundingBox(),x=rect.x+rect.width*.55,y=rect.y+rect.height*(target==='#map'?.56:.18);
  for(const type of steps)await cdp.send('Input.dispatchDragEvent',{type,x,y,data:{items:[],files,dragOperationsMask:1}});
 }
 async function synthetic(page,{target='#map',files=[],string=false,type='drop'}){
  return page.evaluate(({target,files,string,type})=>{const dataTransfer=new DataTransfer();
   if(string)dataTransfer.setData('text/plain','map text');for(const name of files)dataTransfer.items.add(new File(['{}'],name,{type:'application/json'}));
   const event=new DragEvent(type,{bubbles:true,cancelable:true,dataTransfer});document.querySelector(target).dispatchEvent(event);return event.defaultPrevented;
  },{target,files,string,type});
 }
 const initial=await p.evaluate(async()=>{const old=(await PortalProject.collect('Dragged project')).project;return {camera:portal.map.getCenter().toArray(),project:old};});
 const csv=write('projected-observations.csv','Easting,Northing,reading\n-8571600,4707357,42\n');
 await osDrag([csv],['dragEnter','dragOver']);ok(await p.locator('.map-file-drop').isVisible(),'Dragging an actual desktop file over the map shows the temporary drop target');await qa.screenshot('map-file-drop-desktop.png');
 await osDrag([csv],['dragCancel']);await p.locator('.map-file-drop').waitFor({state:'hidden'});
 ok(!await p.locator('#data-dialog').isVisible(),'Canceling a desktop file drag clears the overlay without opening anything');
 await osDrag([csv],['dragEnter','dragOver']); await osDrag([csv],['drop']);await p.locator('#data-local-form').waitFor();
 ok(!await p.locator('.map-file-drop').isVisible()&&await p.locator('#import-file-summary').innerText().then(t=>t.includes('projected-observations.csv'))&&await p.evaluate(()=>PortalLayers.layers.size===0),'Dropping a CSV fills the ordinary Local file review form and waits for Add to map');
 await p.locator('#local-import-options > summary').click();await p.locator('#local-import-crs').fill('EPSG:3857');await p.locator('#local-import-x').fill('Easting');await p.locator('#local-import-y').fill('Northing');
 await p.locator('#data-local-form [type=submit]').click();await p.waitForFunction(()=>PortalLayers.active?.cfg.name==='projected-observations.csv');
 const imported=await p.evaluate(()=>({point:PortalLayers.active.data.features[0].geometry.coordinates,center:portal.map.getCenter().toArray(),crs:PortalLayers.active.cfg.originalCrs,total:PortalLayers.layers.size}));
 ok(Math.abs(imported.point[0]+77)<.001&&Math.abs(imported.point[1]-38.9)<.01&&imported.crs==='EPSG:3857'&&JSON.stringify(imported.center)===JSON.stringify(initial.camera),'The chosen coordinate fields and CRS are applied without moving the current view');
 await p.locator('#data-dialog').waitFor({state:'hidden'});
 const foo=write('buildings.geojson',JSON.stringify(qa.buildings)),bar=write('other.kml','<kml/>');
 await osDrag([foo,bar]);await p.waitForFunction(()=>document.querySelector('#toast').textContent.includes('one file'));ok(!await p.locator('#data-dialog').isVisible()&&await p.evaluate(()=>PortalLayers.layers.size===1),'A multi-file drop gives actionable feedback and imports none of the files');
 await osDrag([write('footprints.shp','x')]);await p.waitForFunction(()=>document.querySelector('#toast').textContent.includes('ZIP'));ok(!await p.locator('#data-dialog').isVisible(),'Loose Shapefile components explain how to use the supported ZIP input');
 await osDrag([write('notes.exe','test')]);await p.waitForFunction(()=>document.querySelector('#toast').textContent.includes('not supported'));ok(await p.evaluate(()=>PortalLayers.layers.size===1),'Unrecognized files leave the workspace untouched');
 const mapRect=await p.locator('#map').boundingBox(),beforePan=await p.evaluate(()=>portal.map.getCenter().lng);
 const mx=mapRect.x+mapRect.width*.6,my=mapRect.y+mapRect.height*.55;await p.mouse.move(mx,my);await p.mouse.down();await p.mouse.move(mx+65,my+8,{steps:5});await p.mouse.up();
 await p.waitForFunction(before=>Math.abs(portal.map.getCenter().lng-before)>.000001,beforePan);ok(!await p.locator('.map-file-drop').isVisible(),'Ordinary pointer dragging still pans the map');
 ok(!await synthetic(p,{string:true,type:'dragover'})&&!await p.locator('.map-file-drop').isVisible(),'Dragging map text or other non-file content is left to the browser');
 ok(await synthetic(p,{target:'.app-header',files:['a.geojson']})&&!await p.locator('#data-dialog').isVisible(),'A file released outside the map is prevented from navigating the page');
 // A sparse disk fixture reaches the normal import limit without allocating 33MB in JS.
 const large=write('large.geojson','{}');fs.truncateSync(large,33*1024*1024);await osDrag([large]);await p.locator('#data-local-form [type=submit]').click();
 await p.waitForFunction(()=>document.querySelector('#data-message').textContent.includes('32 MB'));
 ok(await p.evaluate(()=>PortalLayers.layers.size===1),'The normal local vector size limit still runs after a drop');await p.locator('#close-data-dialog').click();
 const projectFile=write('teammate.usbf.json',JSON.stringify(initial.project));
 await osDrag([projectFile]);await p.locator('[data-project-answer=cancel]').click();ok(await p.evaluate(()=>PortalLayers.active.cfg.name==='projected-observations.csv'),'Canceling a dropped Project preserves unsaved local layers');
 await p.locator('#map-project-dialog[open] button[aria-label]').first().click();
 const plain=write('renamed.json',JSON.stringify({...initial.project,format:'USBF map'}));await osDrag([plain]);await p.locator('[data-project-answer=discard]').click();
 await p.waitForFunction(()=>PortalProjects.current.name==='Dragged project');ok(await p.evaluate(()=>PortalLayers.layers.size===0),'A renamed .json Project also uses the guarded opener and can replace the workspace after confirmation');
 await p.locator('#map-project-dialog[open] button[aria-label]').first().click();
 const odd=write('unknown-header.json',' '.repeat(9000)+JSON.stringify({...initial.project,name:'Explicit JSON Project'}));await osDrag([odd]);await p.locator('.map-file-drop-choice button').waitFor();ok(await p.evaluate(()=>PortalProjects.current.name==='Dragged project'),'An ambiguous large JSON stays in file review and offers an explicit Open as Project action');
 await p.locator('.map-file-drop-choice button').click();await p.locator('[data-project-answer=discard]').click();
 await p.waitForFunction(()=>PortalProjects.current.name==='Explicit JSON Project');
 ok(true,'The JSON review choice opens the same protected Project action');
 await p.locator('#map-project-dialog[open] button[aria-label]').first().click();
 await p.setViewportSize({width:390,height:844});await p.locator('#interface-language').selectOption('zh-CN');await p.locator('[data-add-data]:visible').first().click();await p.locator('#source-tab-file').click();await p.locator('#data-file').setInputFiles(foo);
 ok(await p.locator('#import-file-summary').innerText().then(t=>t.includes('buildings.geojson'))&&!await p.locator('.map-file-drop').isVisible(),'The original file chooser remains usable on a phone');
 await osDrag([csv],['dragEnter','dragOver','drop'],'#data-local-form .file-drop');
 ok(await p.locator('#import-file-summary').innerText().then(t=>t.includes('projected-observations.csv'))&&!await p.locator('.map-file-drop').isVisible(),'Dropping on the existing Local file review box uses the same form and leaves the map overlay hidden');

 await p.locator('#close-data-dialog').click();await osDrag([foo],['dragEnter','dragOver']);ok((await p.locator('.map-file-drop').innerText()).includes('拖入数据文件'),'The drag hint follows the interface language');await osDrag([foo],['drop']);await p.locator('#close-data-dialog').click();
 const read=await qa.context.newPage();try{
  await read.goto(qa.base+'?readonly=1&empty=1#base=blank');await read.waitForFunction(()=>window.PortalReadOnlyMode&&document.querySelector('#map'));
  ok(await synthetic(read,{files:['x.usbf.json']})&&!await read.locator('.map-file-drop').count()&&!await read.locator('#data-dialog').isVisible(),'The read-only renderer prevents file navigation and opens no authoring action');
  await read.goto(qa.base+'shared-map.html');await read.waitForSelector('#shared-title');
  ok(await synthetic(read,{target:'#shared-title',files:['x.csv']})&&!await read.locator('.map-file-drop').count(),'The shared-map outer header also intercepts file navigation without exposing import controls');
  const exported=await p.evaluate(async()=>PortalMapShare.html(await PortalMapShare.collect()));
  await read.goto('about:blank');await read.setContent(exported,{waitUntil:'domcontentloaded'});await read.locator('#shared-frame[data-file-drop-guard]').waitFor();
  ok(await synthetic(read,{target:'#shared-title',files:['x.csv']})&&!await synthetic(read,{target:'#shared-title',string:true,type:'dragover'})&&await read.locator('#shared-status').innerText().then(t=>/read-only|只读/.test(t)),'The standalone shared HTML blocks file navigation, explains read-only mode and leaves text drags alone');
 }finally{await read.close();await cdp.detach();}
 ok(outboundWrites.length===0,'Reviewing and adding the dropped local files made no external upload requests');
 ok(!qa.errors.length,'Desktop file drops and Project cancellation produce no uncaught browser errors');
 fs.writeFileSync(path.join(qa.out,'map-file-drop.json'),JSON.stringify({checks:qa.checks,imported},null,2));
};
