/* Keep drafts, browser revisions, imported originals and portable files separate during cache cleanup. */
const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto');
module.exports=async qa=>{
 const {page:p,ok}=qa;const appOrigin=new URL(qa.base).origin;
 const sha=file=>crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex');
 const openProjects=page=>page.locator('#workspace-document').click();
 const chooser=async(page,file)=>{
  const opened=page.waitForEvent('filechooser');
  await page.locator('#project-file-picker').click();await(await opened).setFiles(file);
 };
 const mapState=page=>page.evaluate(()=>({id:PortalProjects.current.id,name:PortalProjects.current.name,revision:PortalProjects.current.revision,dirty:PortalProjects.dirty,center:portal.map.getCenter().toArray(),zoom:portal.map.getZoom(),layers:[...PortalLayers.layers.values()].map(l=>[l.cfg.name,l.data?.features?.length||0,l.data?.features?.[0]?.properties?.identity||null])}));
 const home=async page=>{await page.goto(qa.base+'#base=blank',{waitUntil:'domcontentloaded'});await page.waitForFunction(()=>window.portal?.ready&&window.PortalProjects?.current?.id);};
 const note=page=>page.locator('#project-message');
 const layerData={type:'FeatureCollection',features:[{type:'Feature',properties:{identity:'9007199254740993123',SourceLabel:'原始名 / Original'},geometry:{type:'Point',coordinates:[-77.04,38.91]}}]};
 const source=path.join(qa.out,'personal-buildings.geojson');fs.writeFileSync(source,JSON.stringify(layerData));const sourceHash=sha(source);
 await p.setViewportSize({width:390,height:844});await home(p);await p.locator('#interface-language').selectOption('zh-CN');
 ok((await p.locator('#workspace-document').getAttribute('aria-label')).includes('保存或打开项目'),'The mobile project-name button exposes its save/open purpose in Chinese');
 for(const width of [320,1280,390]){
  await p.setViewportSize({width,height:844});
  const header=await p.locator('#workspace-document').evaluate(el=>{
   const r=el.getBoundingClientRect(),mark=getComputedStyle(el,'::after');
   return el.getAttribute('aria-haspopup')==='dialog'&&r.width>18&&r.left>=0&&r.right<=innerWidth&&mark.content==='""'&&parseFloat(mark.width)>0&&document.documentElement.scrollWidth===innerWidth;
  });
  ok(header,'The project control shows its disclosure arrow and fits the header at '+width+' px');
 }
 await openProjects(p);await p.locator('#map-project-dialog [data-example-project]').click();await p.waitForFunction(()=>PortalProjects.current.name.includes('Dupont'));
 await p.locator('[data-add-data]:visible').first().click();await p.locator('#source-tab-file').click();await p.locator('#data-file').setInputFiles(source);await p.locator('#data-local-form [type=submit]').click();
 await p.waitForFunction(()=>[...PortalLayers.layers.values()].some(l=>l.data?.features?.[0]?.properties?.identity==='9007199254740993123'));
 await openProjects(p);const dialog=p.locator('#map-project-dialog'),picker=p.locator('#project-file-picker'),saveFolder=p.locator('#project-save-folder');
 ok(await saveFolder.isDisabled(),'Saving to a workspace folder is unavailable while no folder is connected');
 await p.locator('#project-name').fill('地图试用 · Dupont Circle');await p.locator('#project-save-button').click();await p.waitForFunction(()=>!PortalProjects.busy&&PortalProjects.current.revision===1);
 const saved=await mapState(p),original=await p.evaluate(async id=>(await PortalProjectStore.get(id)).json,saved.id);
 ok(saved.layers.length===3&&await saveFolder.isDisabled(),'Saving in this browser retains all three map layers without enabling a disconnected folder');
 ok(await picker.innerText()==='打开项目文件'&&await p.locator('#project-export-button').innerText()==='下载项目文件'&&await p.locator('#project-save-copy').innerText()==='复制为新项目'&&await picker.evaluate(el=>{const b=el.getBoundingClientRect();return b.top>=0&&b.bottom<=innerHeight;}),'Open file, download file and duplicate project are distinct actions visible on the first phone screen');
 const file=await qa.download(()=>p.locator('#project-export-button').click());
 const downloadHash=sha(file);
 ok(await p.locator('[data-project-save-outcome]>p').first().innerText()===path.basename(file)&&path.basename(file)==='地图试用-Dupont-Circle.usbf.json','The download receipt exactly matches the suggested filename, including normalized spaces and punctuation');
 await p.screenshot({path:path.join(qa.out,'phone-project-files.png'),animations:'disabled'});
 await p.locator('#project-name').fill('未保存的修改');await p.waitForFunction(()=>PortalProjects.dirty);const draft=await mapState(p);
 const cache=p.locator('#project-clear-cache');
 ok(await cache.innerText()==='清理地图临时缓存'&&(await p.locator('#project-cache-note').innerText()).includes('新建项目'),'The cache button names its scope and explains how to start an empty map');
 await cache.click();const kept=await mapState(p);
 ok(JSON.stringify(kept)===JSON.stringify(draft)&&await p.locator('#project-confirm-dialog[open]').count()===0,'Clearing an idle cache preserves the unsaved name, camera, layers and project state without an extra prompt');
 ok(await p.evaluate(async ({id,json})=>(await PortalProjectStore.get(id)).json===json,{id:saved.id,json:original})&&sha(source)===sourceHash&&sha(file)===downloadHash,'Cache cleanup retains the saved browser revision and leaves the original and downloaded files byte-identical');
 await p.locator('#project-new').click();await p.locator('[data-project-answer="cancel"]').click();
 ok(JSON.stringify(await mapState(p))===JSON.stringify(draft),'Canceling New project preserves the unsaved working map');
 await p.locator('#project-new').click();await p.locator('[data-project-answer="discard"]').click();await p.waitForFunction(()=>PortalLayers.layers.size===0&&!PortalProjects.busy);
 ok(await dialog.locator('[data-project-load="'+saved.id+'"]').count()===1&&!(await mapState(p)).dirty,'Choosing New project explicitly starts blank and keeps the earlier saved revision available');
 const deleteCopy=dialog.locator('[data-project-delete="'+saved.id+'"]');await deleteCopy.focus();await p.keyboard.press('Enter');
 ok(await p.locator('#project-confirm-dialog [data-project-answer="cancel"]').evaluate(el=>el===document.activeElement),'The saved-project deletion confirmation initially focuses Cancel');
 await p.keyboard.press('Enter');
 ok(await p.evaluate(async id=>!!await PortalProjectStore.get(id),saved.id),'A repeated Enter key preserves the saved browser copy');
 await dialog.locator('[data-project-load="'+saved.id+'"]').click();await p.waitForFunction(id=>PortalProjects.current.id===id&&!PortalProjects.busy,saved.id);
 ok(JSON.stringify((await mapState(p)).layers)===JSON.stringify(saved.layers),'The browser library reopens the exact saved map and original building attributes');
 await p.reload();await p.waitForFunction(()=>window.PortalProjects?.current?.id&&window.portal?.ready);await openProjects(p);
 await dialog.locator('[data-project-load="'+saved.id+'"]').click();await p.waitForFunction(id=>PortalProjects.current.id===id,saved.id);
 ok((await mapState(p)).layers.length===3,'A browser reload retains the saved project in the same profile');
 const recipient=await qa.browser.newContext({viewport:{width:390,height:844},acceptDownloads:true});const fresh=await recipient.newPage();
 try{
  await fresh.route('**/*',r=>new URL(r.request().url()).origin===appOrigin?r.continue():r.abort());await home(fresh);await fresh.locator('#interface-language').selectOption('zh-CN');await openProjects(fresh);await chooser(fresh,file);
  await fresh.waitForFunction(()=>PortalProjects.current.name.includes('Dupont')&&!PortalProjects.busy);
  const opened=await mapState(fresh);
  ok(opened.id!==saved.id&&opened.dirty&&JSON.stringify(opened.layers)===JSON.stringify(saved.layers)&&JSON.stringify(opened.center)===JSON.stringify(saved.center),'A new browser opens the downloaded file as its own project copy with the saved camera, area and 30 DC GIS buildings');
  ok((await note(fresh).innerText()).includes('独立副本')&&await fresh.locator('#project-library-list [data-project-load]').count()===0,'Opening a file explains that the new browser copy still needs saving');
  await fresh.locator('#project-save-button').click();await fresh.waitForFunction(()=>PortalProjects.current.revision===1&&!PortalProjects.dirty);
  ok(await fresh.locator('[data-project-load="'+opened.id+'"]').count()===1&&sha(file)===downloadHash,'Saving the recipient copy in its own profile preserves the original portable file');
 }finally{await recipient.close();}
 await dialog.locator('[data-close-project]').click();
 await p.locator('#workspace-tools-toggle').click();await p.locator('#toolbar-project-trigger').click();await p.locator('[data-clear-cache]').click();
 ok((await p.locator('#toast').innerText()).includes('本地文件')&&await p.locator('#project-confirm-dialog[open]').count()===0,'The toolbar cache command reports what was preserved');
 await p.evaluate(()=>{portal.map.jumpTo({center:[-77.041,38.91],zoom:16});});await openProjects(p);
 const url='https://maps2.dcgis.dc.gov/**/query*';let release;const held=new Promise(resolve=>{release=resolve;});
 await p.route(url,async route=>{
  const ids=new URL(route.request().url()).searchParams.get('returnIdsOnly')==='true';if(ids)await held;
  const data=ids?{objectIds:[22]}:{type:'FeatureCollection',features:[{type:'Feature',properties:{OBJECTID:22},geometry:{type:'Point',coordinates:[-77.041,38.91]}}]};
  await route.fulfill({status:200,headers:{'access-control-allow-origin':'*'},contentType:'application/json',body:JSON.stringify(data)}).catch(()=>{});
 });
 try{
  const first=p.waitForRequest(r=>r.url().includes('dcgis.dc.gov')&&r.url().includes('returnIdsOnly'));
  await p.evaluate(()=>{void PortalLayers.add(PortalPublicSources.catalog.find(c=>c.id==='dc-government'),{restore:true});});await first;
  const liveId=await p.evaluate(()=>{
   const l=[...PortalLayers.layers.values()].find(l=>l.cfg.id==='dc-government'),clear=l.clearCache;l.qaClearVisits=0;
   l.clearCache=function(...args){if(++l.qaClearVisits>2)throw Error('Cleanup revisited the same live layer');return clear.apply(this,args);};return l.id;
  });
  await cache.click();
  ok(await p.evaluate(id=>{const l=PortalLayers.layers.get(id);return l.viewLoading&&!l.error&&l.qaClearVisits===1;},liveId)&&(await note(p).innerText()).includes('正在读取'),'Clearing cache visits a loading live source once and lets its in-flight building request continue');
  release();await p.waitForFunction(id=>{const l=PortalLayers.layers.get(id);return !l.viewLoading&&l.loaded&&l.data.features.length===1;},liveId);
  await cache.click();
  ok(await p.evaluate(id=>{const l=PortalLayers.layers.get(id);return l.qaClearVisits===2&&l.data.features[0].properties.OBJECTID===22&&!l.error;},liveId),'An idle live source can refresh and reorder the registry without freezing cleanup or losing the displayed source row');
  await dialog.locator('[data-close-project]').click();
  await p.evaluate(()=>PortalDeviceSettings.open('storage'));
  const device=p.locator('#device-settings-dialog'),action=device.locator('[data-ds-action="clear-browser-cache"]');
  if(!(await action.count()))await device.locator('[data-ds-tab="storage"]').click();
  await p.evaluate(id=>{PortalLayers.layers.get(id).qaClearVisits=0;},liveId);
  await action.click();
  ok((await device.locator('#device-settings-message').innerText()).includes('本地文件')&&await p.evaluate(id=>PortalLayers.layers.get(id).qaClearVisits===1,liveId),'Storage settings uses the same safe temporary map-cache cleanup');
 }finally{release();await p.unroute(url);}
 ok(!qa.errors.length,'Project saving, opening and cache cleanup produce no uncaught browser errors');
 fs.writeFileSync(path.join(qa.out,'project-cache-file.json'),JSON.stringify({checks:qa.checks,name:path.basename(file),sourceHash,downloadHash},null,2));
};
