/* A separate recipient opens the actual URL and downloaded HTML with original 3D assets. */
const fs=require('node:fs'),path=require('node:path'),{pathToFileURL}=require('node:url');
module.exports=async qa=>{
 const p=qa.page,{ok}=qa;await qa.open('?empty=1&case=share-models#base=blank');
 await p.locator('#tab-models').click();await p.locator('#research-model-controls summary').click();await p.locator('#model-view-map').click();
 await p.waitForFunction(()=>PortalModels.current&&PortalModels.renderCount>0);await p.locator('#model-method').selectOption('ours');await p.locator('#model-roof-only').check();
 await p.locator('#models-panel [data-workspace-tool=model-import]').click();await p.locator('#local-model-file').setInputFiles({name:'Site survey.obj',mimeType:'text/plain',buffer:Buffer.from('o roof\nv 0 0 0\nv 6 0 0\nv 0 4 5\nf 1 2 3\n')});
 if(!await p.locator('#local-model-credit').isVisible())await p.locator('#local-model-placement summary').click();
 await p.locator('#local-model-credit').fill('Field survey · Example mapping team');await p.locator('#local-model-submit').click();await p.waitForFunction(()=>PortalLocalModels.models.size===1&&PortalLocalModels.renderCount>0);
 const expected=await p.evaluate(()=>{const item=PortalModels.current,collection=PortalModels.manifest.collections.find(c=>c.id===item.collection),model=PortalLocalModels.serializeModelEntries()[0];return {id:item.id,label:item.label,method:PortalModels.method,methodName:item.methods[PortalModels.method].name,collectionCredit:collection.attribution,collectionURL:collection.url,file:model.name,sourceSha256:model.sourceSha256,credit:model.placement.attribution,camera:[...portal.map.getCenter().toArray(),portal.map.getZoom(),portal.map.getPitch(),portal.map.getBearing()]};});
 await p.evaluate(()=>PortalMapShare.open());await p.locator('#map-share-title').fill('Engineering and research roofs');await p.locator('[data-share-prepare]').click();await p.waitForFunction(()=>!!PortalMapShare.current);
 const url=await p.locator('#map-share-link').inputValue(),file=await qa.download(()=>p.locator('[data-share-download]').click(),'shared-models.html');
 ok(url.includes('shared-map.html#map=')&&fs.statSync(file).size>1000,'The author can prepare both an interactive link and a portable HTML with the two models');
 let includeHidden,hiddenTitle,glbShare;const glbURL='https://models.example.test/verified-roof.glb?revision=2';
 if(!process.env.PORTAL_MODEL_SHARE_BASELINE){
  const outcome=await p.evaluate(async()=>{
   const project=(await PortalProject.collect('Model origin review')).project,original=project.models[0],file=project.assets.find(a=>a.id===original.asset),copies=[];
   for(const record of [
    {sourceURL:'https://files.example.org/model.obj?version=1',source:'https://files.example.org/model.obj?version=1',kept:'https://files.example.org/model.obj?version=1'},
    {sourceURL:null,source:'https://files.example.org/original.obj',kept:'https://files.example.org/original.obj'},
    {sourceURL:'https://files.example.org/model.obj?token=fixture-only',source:'../fixtures/model.obj',kept:null},
    {sourceURL:'',source:'./models/building.obj',kept:null},{sourceURL:null,source:'',kept:null}
   ]){
    const clone=structuredClone(project);Object.assign(clone.models[0].placement,{sourceURL:record.sourceURL,source:record.source,headers:{authorization:'fixture-private-header'}});
    const shared=await PortalShareCore.envelope(clone),checked=await PortalShareCore.validate(shared),saved=checked.project.models[0].placement;
    copies.push(saved.sourceURL===record.kept&&saved.source===(record.kept||file.name)&&saved.attribution===original.placement.attribution&&checked.project.assets[0].sha256===file.sha256&&clone.models[0].placement.sourceURL===record.sourceURL&&clone.models[0].placement.source===record.source&&!JSON.stringify(shared).includes('fixture-only')&&!JSON.stringify(shared).includes('fixture-private-header')&&clone.models[0].placement.headers.authorization==='fixture-private-header');
   }
   PortalModels.setVisible(false);const id=PortalLocalModels.models.keys().next().value;PortalLocalModels.setVisible(id,false);
   const without=await PortalMapShare.collect(),withHidden=await PortalMapShare.collect({includeHidden:true});
   PortalLocalModels.setVisible(id,true);PortalModels.setVisible(true);
   const map=portal.map,camera={center:map.getCenter().toArray(),pitch:map.getPitch(),bearing:map.getBearing()};
   portal.setViewMode(false,false);map.jumpTo({pitch:0,bearing:0});const before=PortalModels.renderCount;
   await new Promise(resolve=>{map.once('render',resolve);map.triggerRepaint();});
   const topDown=await PortalMapShare.collect(),drawn=PortalModels.renderCount>before;
   portal.setViewMode(true,false);map.jumpTo(camera);
   return {copies,topDownCaptured:drawn&&!!topDown.project.research&&!topDown.project.models.length,without:{research:without.project.research,models:without.project.models.length,assets:without.project.assets.length},withHidden};
  });
  ok(outcome.topDownCaptured,'A visible top-down research mesh is included in a 2D share while imported models shown only in 3D are omitted');
  ok(outcome.copies.every(Boolean),'Shared copies retain public and legacy public model URLs, remove private, relative and empty addresses, and keep the author’s original model credit and bytes');
  ok(!outcome.without.research&&!outcome.without.models&&!outcome.without.assets&&!outcome.withHidden.project.research.visible&&!outcome.withHidden.project.models[0].visible,'The default share omits hidden models and their bytes while explicitly including hidden models preserves both unchecked states');
  hiddenTitle=outcome.withHidden.title;includeHidden=await p.evaluate(async document=>new URL('shared-map.html',window.location.href).href+'#map='+await PortalShareCore.encode(document),outcome.withHidden);
  const legacyClean=await p.evaluate(async project=>{
   const copy=structuredClone(project);copy.models[0].placement.sourceURL=copy.models[0].placement.source='https://models.example.test/older.obj?token=fixture-only';
   const raw=new TextEncoder().encode(JSON.stringify(copy)),hash=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',raw)),b=>b.toString(16).padStart(2,'0')).join('');
   const checked=await PortalShareCore.validate({format:'USBF shared map',version:1,readonly:true,project:copy,sha256:hash});
   return !checked.project.models[0].placement.sourceURL&&checked.project.models[0].placement.source==='Site survey.obj'&&checked.sha256===hash;
  },outcome.withHidden.project);
  ok(legacyClean,'Previously issued model shares still verify their original checksum and omit non-public origins in the current reader');
  const glb=await p.evaluate(async source=>{
   const snapshot={features:source.features.slice(0,1),fields:['height_m','usbf_id'],capabilities:{geometryAnalysis:true},provenance:{geometryQuality:'full-loaded-source-geometry',spatialEligible:true,featureRole:'buildings',heightField:'height_m',autoHeight:true,name:'Survey heights',scopeLabel:'One survey footprint',licenses:['QA fixture']}};
   return Array.from(PortalLoD1.makeGLB(await PortalLoD1.build(snapshot)));
  },qa.buildings);
  await p.route(glbURL,route=>route.fulfill({status:200,contentType:'model/gltf-binary',headers:{'access-control-allow-origin':'*'},body:Buffer.from(glb)}));
  await p.locator('[data-share-close]').click();await p.locator('#models-panel [data-workspace-tool=model-import]').click();
  await p.locator('#local-model-source').selectOption('url');await p.locator('#local-model-url').fill(glbURL);
  if(!await p.locator('#local-model-credit').isVisible())await p.locator('#local-model-placement summary').click();
  await p.locator('#local-model-credit').fill('LoD1 survey heights · Field team');await p.locator('#local-model-submit').click();await p.waitForFunction(()=>PortalLocalModels.models.size===2);
  glbShare=await p.evaluate(async()=>{const shared=await PortalMapShare.collect({title:'Published GLB survey'}),asset=shared.project.models.find(m=>m.placement.sourceURL?.includes('verified-roof.glb'));return {url:new URL('shared-map.html',location.href).href+'#map='+await PortalShareCore.encode(shared),sha:asset.placement.sourceSha256};});
 }
 const context=await qa.browser.newContext({viewport:{width:1100,height:800}});context.setDefaultTimeout(30000);context.setDefaultNavigationTimeout(60000);const reader=await context.newPage(),errors=[];
 reader.on('pageerror',err=>errors.push(err.message));
 try{
  for(const [name,target]of [['link',url],['HTML',pathToFileURL(file).href]]){
   if(name==='HTML')await reader.setViewportSize({width:390,height:844});
   await reader.goto(target,{waitUntil:'domcontentloaded'});const owner=reader.locator('#shared-frame');await owner.waitFor();const frame=await(await owner.elementHandle()).contentFrame();
   await frame.waitForFunction(()=>window.PortalReader?.loaded&&PortalModels.renderCount>0&&PortalLocalModels.renderCount>0,null,{timeout:90000});
   const map=await frame.evaluate(()=>({id:PortalModels.current.id,method:PortalModels.method,roofOnly:document.querySelector('#model-roof-only').checked,file:PortalLocalModels.serializeModelEntries()[0],camera:[...portal.map.getCenter().toArray(),portal.map.getZoom(),portal.map.getPitch(),portal.map.getBearing()],layers:document.querySelector('#reader-panel').innerText}));
   ok(map.id===expected.id&&map.method===expected.method&&map.roofOnly&&map.file.sourceSha256===expected.sourceSha256&&map.camera.every((v,i)=>Math.abs(v-expected.camera[i])<1e-7),'A fresh recipient of the '+name+' restores both actual meshes, original OBJ checksum, research method and camera');
   if(process.env.PORTAL_MODEL_SHARE_BASELINE){console.log('READER_CONTENTS',JSON.stringify(map.layers));await frame.locator('[data-reader-tab=sources]').click();console.log('READER_SOURCES',JSON.stringify(await frame.locator('#reader-panel').innerText()));continue;}
   const sample=frame.locator('[data-reader-model=research]'),local=frame.locator('[data-reader-model=imported]');
   ok(await sample.textContent().then(s=>s.includes(expected.label))&&await local.textContent().then(s=>s.includes(expected.file)),'The '+name+' recipient sees both included objects with distinct model labels');
   const recipientView=await frame.evaluate(()=>{portal.map.jumpTo({bearing:portal.map.getBearing()+11,zoom:portal.map.getZoom()-.25});return [...portal.map.getCenter().toArray(),portal.map.getZoom(),portal.map.getBearing()];});
   await frame.locator('#close-model-view').click();await frame.waitForFunction(()=>!PortalModels.enabled);
   ok(!await sample.locator('input').isChecked(),'Closing the '+name+' map caption also updates its Contents checkbox');await sample.locator('input').check();
   await sample.locator('input').uncheck();await local.locator('input').uncheck();
   ok(await frame.evaluate(()=>!document.querySelector('#model-visible').checked&&!PortalLocalModels.models.values().next().value.visible&&PortalReader.document.project.research.visible&&PortalReader.document.project.models[0].visible),'Recipient visibility changes affect the '+name+' map without rewriting its frozen Project');
   await sample.locator('input').check();await local.locator('input').check();await frame.locator('[data-reader-tab=sources]').click();
   ok(await frame.evaluate(v=>JSON.stringify(v)===JSON.stringify([...portal.map.getCenter().toArray(),portal.map.getZoom(),portal.map.getBearing()]),recipientView),'Changing '+name+' model visibility preserves the recipient’s chosen camera');
   const info=await frame.locator('#reader-panel').innerText();
   ok([expected.methodName,expected.collectionCredit,expected.file,expected.credit,expected.sourceSha256].every(value=>info.includes(value))&&await frame.locator('#reader-panel a').evaluateAll((links,url)=>links.some(link=>link.href===url),expected.collectionURL),'The '+name+' source panel identifies the reconstruction, collection credit and original embedded model provenance');
   await frame.locator('#reader-language').selectOption('zh-CN');const zh=await frame.locator('#reader-panel').innerText();
   await reader.waitForFunction(()=>document.documentElement.lang==='zh-CN'&&document.querySelector('header span')?.textContent.includes('需要联网')&&document.querySelector('#shared-status')?.textContent.includes('只读'));
   if(name==='HTML')await reader.screenshot({path:path.join(qa.out,'model-sharing-sources-mobile.png')});
   if(name==='HTML')ok(await frame.evaluate(()=>{const panel=document.getElementById('reader-panel');return document.documentElement.scrollWidth<=innerWidth&&panel.scrollWidth<=panel.clientWidth+1;}),'The mobile source panel wraps long SHA256 checksums without horizontal scrolling');
   ok(await frame.locator('[data-reader-tab=sources]').textContent()==='来源'&&await frame.locator('#reader-language').getAttribute('aria-label')==='界面语言'&&zh.includes(expected.credit)&&zh.includes(expected.methodName)&&zh.includes(expected.file)&&zh.includes('来源'),'Chinese localizes the '+name+' source panel and preserves the model names, raw credits and method');
  }
  if(includeHidden){
   await reader.goto(includeHidden,{waitUntil:'domcontentloaded'});const frame=await(await reader.locator('#shared-frame').elementHandle()).contentFrame();await frame.waitForFunction(()=>window.PortalReader?.loaded);
   const rows=frame.locator('[data-reader-model] input');ok(await rows.count()===2&&await rows.evaluateAll(inputs=>inputs.every(el=>!el.checked)),'Explicitly shared hidden models start unchecked in the receiver');
   await frame.locator('[data-reader-model=research] input').check();await frame.locator('[data-reader-model=imported] input').check();
   ok(await frame.evaluate(()=>PortalModels.visible&&PortalLocalModels.models.values().next().value.visible&&!PortalReader.document.project.models[0].visible&&!PortalReader.document.project.research.visible),'The recipient can reveal explicitly included models without changing the frozen scope');
  }
  if(glbShare){
   let remoteReads=0;reader.on('request',request=>{if(request.url()===glbURL)remoteReads++;});
   await reader.goto(glbShare.url,{waitUntil:'domcontentloaded'});await reader.waitForFunction(()=>document.querySelector('#shared-title')?.textContent==='Published GLB survey',null,{timeout:9500}).catch(async error=>{throw Error('New map was not displayed after changing the shared URL fragment. Outer title: '+await reader.locator('#shared-title').textContent()+' / '+await reader.locator('#shared-status').textContent(),{cause:error});});const frame=await(await reader.locator('#shared-frame').elementHandle()).contentFrame();
   await frame.waitForFunction(()=>window.PortalReader?.loaded&&PortalLocalModels.renderCount>0,null,{timeout:22000}).catch(async error=>{const state=await frame.evaluate(()=>({status:document.querySelector('#reader-status')?.textContent,ready:window.portal?.ready,research:window.PortalModels?.current?.id,count:window.PortalLocalModels?.models.size,renders:window.PortalLocalModels?.renderCount}));throw Error('Recipient GLB failed '+JSON.stringify(state),{cause:error});});
   ok(await reader.locator('#shared-title').textContent()==='Published GLB survey','Opening another shared URL in the same tab replaces the previous map and its reader state');
   ok(await frame.locator('[data-reader-model=imported]').count()===2&&await frame.evaluate(sha=>Array.from(PortalLocalModels.models.values()).some(model=>model.name==='verified-roof.glb'&&model.sourceSha256===sha),glbShare.sha)&&remoteReads===0,'A publicly sourced GLB renders directly from verified shared bytes alongside the independent OBJ');
   await frame.locator('[data-reader-tab=sources]').click();
   ok(await frame.locator('#reader-panel a').evaluateAll((links,url)=>links.some(a=>a.href===url),glbURL)&&(await frame.locator('#reader-panel').innerText()).includes('LoD1 survey heights · Field team'),'The recipient can open the original public GLB source and read its supplied attribution');
  }
  if(glbShare&&includeHidden){
   await reader.goBack({waitUntil:'domcontentloaded'});await reader.waitForFunction(title=>document.querySelector('#shared-title')?.textContent===title,hiddenTitle);
   const prior=await(await reader.locator('#shared-frame').elementHandle()).contentFrame();await prior.waitForFunction(()=>window.PortalReader?.loaded);
   ok(await prior.locator('[data-reader-model] input').evaluateAll(items=>items.length===2&&items.every(el=>!el.checked)),'Browser Back restores the previous frozen share and its original visibility');
   await reader.goto(qa.base+'shared-map.html#map=invalid',{waitUntil:'domcontentloaded'});await reader.locator('#shared-status.error').waitFor();
   await reader.goto(url,{waitUntil:'domcontentloaded'});await reader.waitForFunction(()=>document.querySelector('#shared-title')?.textContent==='Engineering and research roofs');
   ok(!await reader.locator('#shared-status').evaluate(el=>el.classList.contains('error')),'A valid share can replace an invalid link in the same tab without stale error feedback');
  }
  ok(!errors.length,'Both isolated read-only viewers complete without uncaught errors');
 }finally{await context.close();}
 fs.writeFileSync(path.join(qa.out,'model-sharing.json'),JSON.stringify({checks:qa.checks,expected},null,2));
};
