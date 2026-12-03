/* Browser cold-start budget for optional research models, local models and LoD1. */
const fs=require('fs'),path=require('path');
module.exports=async qa=>{
 const p=qa.page,{ok}=qa,revision=process.env.PORTAL_MODEL_QA_BEFORE_REV;
 // Keep the surrounding site and fixtures identical when comparing historical model code.
 if(revision){
  if(!/^[a-f0-9]{7,40}$/i.test(revision)||process.env.PORTAL_MODEL_QA_PHASE!=='before')throw Error('Use a commit hash with the before measurement.');
  const {execFileSync}=require('node:child_process');
  const files=['model-browser.js','local-models.js','lod1-ui.js','lod1-export.js','vendor/OBJLoader-r169.js','vendor/GLTFLoader-r169.js','vendor/BufferGeometryUtils-r169.js'];
  for(const file of files){
   const body=execFileSync('git',['show',revision+':'+file],{cwd:path.join(__dirname,'..')});
   await p.route('**/'+file+'*',route=>route.fulfill({status:200,contentType:'text/javascript',body}));
  }
 }
 await p.addInitScript(()=>{
  performance.setResourceTimingBufferSize(3000);
  window.__THREE_DEVTOOLS__=new EventTarget();window.__qaRendererCount=0;
  window.__THREE_DEVTOOLS__.addEventListener('observe',event=>{if(event.detail?.isWebGLRenderer)window.__qaRendererCount++;});
 });
 async function snapshot(){return p.evaluate(()=>{
  const files=performance.getEntriesByType('resource').filter(r=>r.name.startsWith(location.origin+'/'));
  const rows=files.map(r=>({file:new URL(r.name).pathname,bytes:r.encodedBodySize,transfer:r.transferSize}));
  const heavy=rows.filter(r=>/\/(?:three\.module|OBJLoader-r169|GLTFLoader-r169|BufferGeometryUtils-r169)\.js$/.test(r.file));
  return {sameOriginRequests:rows.length,bodyBytes:rows.reduce((n,r)=>n+r.bytes,0),heavy,heavyBodyBytes:heavy.reduce((n,r)=>n+r.bytes,0),renderers:window.__qaRendererCount,modelLayers:['inventory-roof-model','user-models'].filter(id=>portal.map.getLayer(id)),geometry:rows.filter(r=>r.file.includes('/data/models/')&&!r.file.endsWith('/manifest.json')).map(r=>r.file)};
 });}
 await qa.open('?empty=1#base=blank');await p.waitForLoadState('networkidle');
 const baseline=await snapshot();fs.writeFileSync(path.join(qa.out,'cold-start.json'),JSON.stringify(baseline,null,2));console.log('COLD_START',JSON.stringify(baseline));
 if(process.env.PORTAL_MODEL_QA_PHASE==='before')return;
 ok(!baseline.heavy.length&&!baseline.renderers&&!baseline.modelLayers.length&&!baseline.geometry.length,'A blank 2D map loads neither 3D dependencies nor sample geometry and creates no Three renderers');
 const view=()=>p.evaluate(()=>[...portal.map.getCenter().toArray(),portal.map.getZoom(),portal.map.getPitch(),portal.map.getBearing()]);
 const originalView=await view(),emptyProject=await p.evaluate(async()=>(await PortalProject.collect('Empty map')).project);
 await p.locator('#tab-models').click();await p.locator('#research-model-controls summary').click();
 await p.locator('#models-panel [data-workspace-tool=model-import]').click();await p.locator('#local-model-dialog[open]').waitFor();
 await p.keyboard.press('Escape');
 const catalog=await snapshot();
 ok(!catalog.heavy.length&&!catalog.renderers&&!catalog.geometry.length&&JSON.stringify(originalView)===JSON.stringify(await view()),'Browsing the model collections and opening the local file chooser do not load 3D data, allocate a renderer or move the camera');
 await p.locator('#interface-language').selectOption('zh-CN');
 let blocked=0;
 await p.route('**/vendor/three.module.js',route=>{blocked++;return route.abort();},{times:1});
 await p.locator('#model-view-map').click();await p.waitForFunction(()=>document.querySelector('#model-message').classList.contains('error'));
 ok(blocked===1&&!(await snapshot()).renderers&&JSON.stringify(originalView)===JSON.stringify(await view())&&/重试/.test(await p.locator('#model-message').textContent()),'A failed runtime fetch leaves the map in place and gives an actionable message in the chosen interface language');
 await p.locator('#interface-language').selectOption('en');
 await p.locator('#model-view-map').click();await p.waitForFunction(()=>PortalModels.current&&PortalModels.renderCount>0);
 const research=await snapshot(),chosen=await p.evaluate(()=>({id:PortalModels.current.id,coordinate:PortalModels.current.anchor,triangles:PortalModels.triangles,available:PortalModels.manifest.models.length}));
 ok(research.renderers===1&&chosen.triangles>0&&chosen.available>1&&!research.heavy.some(r=>r.file.includes('Loader-')),'The same sample retries in place, verifies its real geometry and renders without loading OBJ or GLB parsers');
 const localOBJ={name:'QA-survey.obj',mimeType:'text/plain',buffer:Buffer.from('o survey\nv 0 0 0\nv 2 0 0\nv 0 2 3\nf 1 2 3\n')};
 await p.locator('#models-panel [data-workspace-tool=model-import]').click();await p.locator('#local-model-file').setInputFiles(localOBJ);await p.locator('#local-model-submit').click();
 await p.waitForFunction(()=>PortalLocalModels.models.size===1||document.querySelector('#local-model-message').classList.contains('error'));
 ok(await p.evaluate(()=>PortalLocalModels.models.size===1),'A valid OBJ can still use its parser after the earlier Three fetch failure');
 const saved=await p.evaluate(async()=>{const project=(await PortalProject.collect('Models before lazy loading')).project;return {project,triangles:PortalLocalModels.exportPlaced(PortalLocalModels.models.keys().next().value).metadata.triangles};});
 ok(saved.project.models.length===1&&saved.project.research?.id===chosen.id&&saved.triangles===1,'Project capture and synchronous placed OBJ export retain original entries and geometry');
 await qa.open('?empty=1&case=project#base=blank');ok(!(await snapshot()).renderers&&!(await snapshot()).heavy.length,'The Project opens in a fresh document that has not fetched its 3D runtime');await p.evaluate(async value=>{await PortalProject.restore(await PortalProject.prepare(value));},saved.project);
 await p.waitForFunction(()=>PortalLocalModels.models.size===1&&PortalModels.current&&PortalLocalModels.renderCount>0&&PortalModels.renderCount>0);
 const restored=await p.evaluate(()=>({placed:PortalLocalModels.serializeModelEntries()[0],research:PortalModels.current.id,triangles:PortalModels.triangles}));
 ok(restored.placed.sourceSha256===saved.project.models[0].placement.sourceSha256&&restored.research===chosen.id&&restored.triangles===chosen.triangles,'A saved Project restores both the research example and original local mesh from a cold tab');
 const legacy={...saved.project,version:1};
 const mixed=await p.evaluate(async value=>{
  const ensure=PortalModels.ensureReady;delete PortalModels.ensureReady;
  try{return (await PortalProject.prepare(value)).project.research.id;}finally{PortalModels.ensureReady=ensure;}
 },legacy);
 ok(mixed===chosen.id,'An already available older model catalog API can still prepare a version 1 Project');
 await p.evaluate(async()=>{PortalModels.clearCache({reset:true});await PortalLocalModels.replaceModels([]);});
 ok(!(await snapshot()).modelLayers.length&&await p.evaluate(()=>PortalModels.triangles===0&&PortalLocalModels.models.size===0),'Resetting the last sample and imported model releases both custom render layers');
 let releaseCatalog;const hold=new Promise(resolve=>{releaseCatalog=resolve;});
 const blockedCatalog=async route=>{await hold;await route.fulfill({status:503,body:'temporarily unavailable'});};
 await p.route('**/data/models/manifest.json',blockedCatalog);
 await p.goto(qa.base+'?empty=1&case=catalog#base=blank',{waitUntil:'domcontentloaded'});await p.waitForFunction(()=>window.portal?.ready&&window.PortalModels?.ensureReady&&window.PortalProject);
 await p.evaluate(async value=>PortalProject.restore(await PortalProject.prepare(value)),emptyProject);
 ok(!await p.evaluate(()=>PortalModels.ready)&&!(await snapshot()).heavy.length,'An ordinary 2D Project restores while the optional catalog request is still pending');
 const first=p.evaluate(async value=>{try{await PortalProject.prepare(value);return '';}catch(error){return error.message;}},legacy);
 await p.waitForFunction(()=>!PortalModels.ready);releaseCatalog();
 ok(/catalog could not load/i.test(await first),'An unavailable catalog has a recoverable network message distinct from a retired model');
 await p.unroute('**/data/models/manifest.json',blockedCatalog);
 await p.evaluate(async value=>PortalProject.restore(await PortalProject.prepare(value)),legacy);
 await p.waitForFunction(()=>PortalModels.renderCount>0&&PortalLocalModels.renderCount>0);
 ok(await p.evaluate(()=>PortalModels.current?.id)===chosen.id,'Retrying the original version 1 Project recovers its catalog, original imported asset and camera');
 const missing=await p.evaluate(async value=>{value.research.id='missing-archived-model';try{await PortalProject.prepare(value);return '';}catch(error){return error.message;}},legacy);
 ok(/no longer available/i.test(missing),'A missing research model remains distinct from a temporarily unavailable catalog');
 await qa.open('?empty=1&case=lod1#base=blank');
 await p.evaluate(async source=>{await PortalLayers.addGeoJSON('Survey footprints',source,{dataRole:'buildings',heightField:'height_m',attribution:'QA survey'});PortalLoD1.open();},qa.buildings);
 await p.locator('#lod1-scope').selectOption('layer');ok(!(await snapshot()).heavy.length,'Checking a source and configuring heights needs no 3D engine');
 await p.locator('#lod1-create').click();await p.waitForFunction(()=>PortalLoD1.model&&!PortalLoD1.busy);
 const glb=await p.evaluate(()=>Array.from(PortalLoD1.makeGLB(PortalLoD1.model)));
 const generated=await snapshot();
 await p.locator('#lod1-format').selectOption('glb');
 const download=await qa.download(()=>p.locator('#lod1-download').click(),'computed-lod1-glb.zip');
 ok(glb.length>100&&fs.statSync(download).size>glb.length&&!generated.renderers&&!generated.heavy.some(r=>r.file.includes('Loader-')),'Creating and downloading a LoD1 package uses geometry math with zero display renderers or file parsers');
 await p.locator('#lod1-close').click();await p.locator('#tab-models').click();await p.locator('#models-panel [data-workspace-tool=model-import]').click();
 await p.locator('#local-model-file').setInputFiles({name:'from-footprints.glb',mimeType:'model/gltf-binary',buffer:Buffer.from(glb)});
 await p.route('**/vendor/BufferGeometryUtils-r169.js*',route=>route.abort(),{times:1});
 await p.locator('#local-model-submit').click();await p.waitForFunction(()=>document.querySelector('#local-model-message')?.classList.contains('error'));
 ok(!(await snapshot()).renderers&&await p.evaluate(()=>PortalLocalModels.models.size===0),'A transient failure inside the GLB parser creates no empty render layer');
 await p.locator('#local-model-submit').click();await p.waitForFunction(()=>PortalLocalModels.models.size===1);
 const glbProject=await p.evaluate(async()=>(await PortalProject.collect('LoD1 GLB')).project);
 ok((await snapshot()).renderers===1&&!((await snapshot()).heavy.some(r=>r.file.includes('OBJLoader')))&&glbProject.models[0].placement.triangles>0,'The GLB parser retries its nested dependency, loads the original triangles and does not download the OBJ parser');
 await qa.open('?empty=1&case=glb#base=blank');await p.evaluate(async value=>PortalProject.restore(await PortalProject.prepare(value)),glbProject);
 ok(await p.evaluate(()=>PortalLocalModels.serializeModelEntries()[0].sourceSha256)===glbProject.models[0].placement.sourceSha256,'The original GLB mesh also restores from a cold saved Project');
 const compatible=await p.evaluate(async()=>{
  const [legacyOBJ,legacyGLB,legacyLoD1,newRuntime]=await Promise.all([import('./vendor/OBJLoader-r169.js'),import('./vendor/GLTFLoader-r169.js'),import('./lod1-export.js?v=1.3'),import('./model-dependencies.js?v=1.27.0')]);
  const three=await newRuntime.loadThree(),parsed=new legacyOBJ.OBJLoader().parse('v 0 0 0\nv 1 0 0\nv 0 1 0\nf 1 2 3');
  const bytes=await PortalLocalModels.models.values().next().value.originalFile.arrayBuffer();
  const scene=(await new legacyGLB.GLTFLoader().parseAsync(bytes,'')).scene;
  return parsed instanceof three.Group&&scene instanceof three.Group&&typeof legacyLoD1.exportPackage==='function';
 });
 ok(compatible&&(await snapshot()).heavy.filter(r=>r.file.endsWith('three.module.js')).length===1,'Historical unversioned OBJ/GLB entry points and the v1.3 LoD1 URL interoperate with the new runtime using one copy of Three');

 await qa.open('?empty=1&case=cancel#base=blank');
 let releaseParser,parserStarted;
 const parserWait=new Promise(resolve=>{releaseParser=resolve;}),start=new Promise(resolve=>{parserStarted=resolve;});
 await p.route('**/vendor/OBJLoader-r169.js*',async route=>{parserStarted();await parserWait;return route.continue();},{times:1});
 await p.locator('#tab-models').click();await p.locator('#models-panel [data-workspace-tool=model-import]').click();
 await p.locator('#local-model-file').setInputFiles(localOBJ);await p.locator('#local-model-submit').click();await start;
 await p.evaluate(async value=>PortalProject.restore(await PortalProject.prepare(value)),emptyProject);releaseParser();
 await p.waitForFunction(()=>/cancel/i.test(document.querySelector('#local-model-message')?.textContent));
 ok(!(await snapshot()).renderers&&await p.evaluate(()=>PortalLocalModels.models.size===0&&!portal.map.getLayer('user-models')),'Restoring another Project during the first parser download cancels the old import before it creates a model or renderer');
 const firstSample=await p.evaluate(()=>PortalModels.manifest.models[0]);
 let releaseGeometry,sampleStarted;
 const geometryWait=new Promise(resolve=>{releaseGeometry=resolve;}),sampleStart=new Promise(resolve=>{sampleStarted=resolve;});
 await p.route('**/data/models/'+firstSample.file,async route=>{sampleStarted();await geometryWait;return route.continue();},{times:1});
 const stale=p.evaluate(id=>PortalModels.select(id,null,false),firstSample.id);await sampleStart;
 await p.evaluate(()=>PortalModels.clearCache({reset:true}));releaseGeometry();await stale;
 ok(!(await snapshot()).renderers&&await p.evaluate(()=>!PortalModels.current&&PortalModels.triangles===0),'Clearing an in-flight research sample prevents its late geometry from recreating the removed map layer');
 ok(!qa.errors.length,'Opening, retrying and restoring optional 3D tools produces no uncaught browser errors');
 fs.writeFileSync(path.join(qa.out,'model-runtime.json'),JSON.stringify({baseline,catalog,research,chosen,restored,checks:qa.checks},null,2));
};
