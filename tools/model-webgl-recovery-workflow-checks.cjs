/* Use an actual Chromium WebGL loss/restoration and compare each mesh against a blank frame. */
const fs=require('fs'),path=require('path');
module.exports=async qa=>{
 const p=qa.page,{ok}=qa;await qa.open('?empty=1&case=model-device-recovery#base=blank');
 await p.evaluate(async()=>{window.__qaModelBlank=(await PortalProject.collect('Before model imports')).project;});
 await p.locator('#tab-models').click();await p.locator('#research-model-controls summary').click();await p.locator('#model-view-map').click();
 await p.waitForFunction(()=>PortalModels.current&&PortalModels.renderCount>0);
 const ids=await p.evaluate(async()=>{
  const anchor=PortalModels.current.center;
  const obj=await PortalLocalModels.load({file:new File(['v 0 0 0 0.2 0.03 0.03\nv 10 0 0 0.2 0.03 0.03\nv 0 4 12 0.2 0.03 0.03\nf 1 2 3\n'],'survey.obj'),placement:{anchorWGS84:[anchor[0]+.00032,anchor[1]+.00018]},quiet:true,keepPanel:true});
  const ring=[[0,0],[.00009,0],[.00009,.00008],[0,.00008],[0,0]].map(([x,y])=>[anchor[0]+x,anchor[1]+y]);
  const snap={features:[{type:'Feature',geometry:{type:'Polygon',coordinates:[ring]},properties:{height_m:9}}],fields:['height_m'],capabilities:{geometryAnalysis:true},provenance:{geometryQuality:'full-loaded-source-geometry',spatialEligible:true,featureRole:'buildings',heightField:'height_m',autoHeight:true,name:'Device test',scopeLabel:'Original footprint',licenses:['QA fixture']}};
  const built=await PortalLoD1.build(snap),bytes=PortalLoD1.makeGLB(built);
  const glb=await PortalLocalModels.load({file:new File([bytes],'footprint.glb',{type:'model/gltf-binary'}),placement:{anchorWGS84:[anchor[0]-.00035,anchor[1]-.00018],sourceUpAxis:'y'},quiet:true,keepPanel:true});
  portal.map.moveLayer('user-models','inventory-roof-model');
  portal.map.jumpTo({center:anchor,zoom:18,pitch:42,bearing:0,padding:{top:0,right:0,bottom:0,left:0}});
  return {obj:obj.id,glb:glb.id};
 });
 async function capture(label,state){
  const screenshot=await p.evaluate(async({ids,label,state,save})=>{
   const map=portal.map;
   if(state){
    PortalModels.setVisible(state==='research'||state==='all');
    for(const [kind,id]of Object.entries(ids))PortalLocalModels.setVisible(id,state===kind||state==='all');
   }
   // The research visibility filter updates its ordinary vector outline in a worker.
   await new Promise((resolve,reject)=>{const timer=setTimeout(()=>reject(Error('Map did not settle '+label)),10000);map.once('idle',()=>{clearTimeout(timer);resolve();});map.triggerRepaint();});
   let captureURL=null;
   const frame=await new Promise((resolve,reject)=>{
    const timer=setTimeout(()=>reject(Error('Map did not render '+label)),5500);
    map.once('render',()=>{clearTimeout(timer);const canvas=map.getCanvas(),copy=document.createElement('canvas');copy.width=canvas.width;copy.height=canvas.height;const ctx=copy.getContext('2d',{willReadFrequently:true});ctx.fillStyle='#fff';ctx.fillRect(0,0,copy.width,copy.height);ctx.drawImage(canvas,0,0);if(save)captureURL=copy.toDataURL('image/png');resolve(ctx.getImageData(0,0,copy.width,copy.height));});map.triggerRepaint();
   });
   (window.__qaModelDeviceFrames||={})[label]=frame;return captureURL;
  },{ids,label,state,save:process.env.PORTAL_QA_MODEL_FRAMES==='1'});
  if(screenshot)fs.writeFileSync(path.join(qa.out,label+'.png'),Buffer.from(screenshot.split(',')[1],'base64'));
 }
 for(const state of ['blank','research','obj','glb','all'])await capture('before-'+state,state);
 const state=()=>p.evaluate(()=>({id:PortalModels.current?.id,method:PortalModels.method,view:[...portal.map.getCenter().toArray(),portal.map.getZoom(),portal.map.getPitch(),portal.map.getBearing()],assets:PortalLocalModels.serializeModelEntries().map(m=>[m.name,m.sourceSha256,m.placement.anchorWGS84,m.visible]),counts:[PortalModels.renderCount,PortalLocalModels.renderCount]}));
 const modelRequests=[];
 p.on('request',request=>{if(/\/data\/models\/|\/(three\.module|OBJLoader|GLTFLoader)\.js/i.test(request.url()))modelRequests.push(request.url());});
 const before=await state();
 const publicStyle=await p.evaluate(async()=>{
  const map=portal.map,rs='inventory-roof-model',ls='user-models';
  const order=map.getLayersOrder(),research=PortalModels.current,entries=[...PortalLocalModels.models.values()];
  const sample=PortalModels.captureGraphics(order),imported=PortalLocalModels.captureGraphics(order);
  const detached=!map.getLayer(rs)&&!map.getLayer(ls);
  const loaded=new Promise(resolve=>map.once('style.load',resolve));map.setStyle(map.getStyle(),{diff:false});await loaded;
  const restored=[PortalModels.restoreGraphics(sample),PortalLocalModels.restoreGraphics(imported)];
  return {detached,restored,order:order.join()===map.getLayersOrder().join(),identity:research===PortalModels.current&&entries.every(m=>PortalLocalModels.models.get(m.id)===m)};
 });
 ok(publicStyle.detached&&publicStyle.restored.every(Boolean)&&publicStyle.order&&publicStyle.identity,'A full public style reset detaches and restores both layers in their original order with the exact same in-memory source objects');

 async function cycle(counts){
 const lost=await p.evaluate(async()=>{const c=portal.map.getCanvas(),ext=c.getContext('webgl2').getExtension('WEBGL_lose_context');if(!ext)return false;window.__qaModelGLExt=ext;const event=new Promise(resolve=>{c.addEventListener('webglcontextlost',()=>resolve(true),{once:true});setTimeout(()=>resolve(false),6000);});ext.loseContext();return event;});
 ok(lost,'Chromium actually releases the WebGL context with both original model files and research geometry loaded');
 await p.waitForTimeout(220);
 const restored=await p.evaluate(async()=>{const canvas=portal.map.getCanvas(),event=new Promise(resolve=>{canvas.addEventListener('webglcontextrestored',()=>resolve(true),{once:true});setTimeout(()=>resolve(false),12000);});window.__qaModelGLExt.restoreContext();return event;});
 ok(restored,'Chromium delivers the WebGL restored event to the existing map canvas');
 await p.waitForFunction(old=>PortalModels.renderCount>old[0]&&PortalLocalModels.renderCount>old[1],counts,{timeout:20000});
 }
 await cycle(before.counts);
 await capture('after-all',null); // Before toggling any model that could rebuild its resources.
 for(const s of ['blank','research','obj','glb'])await capture('after-'+s,s);
 await capture('end','all');
 const comparisons=await p.evaluate(()=>{
  const frames=window.__qaModelDeviceFrames,result={};
  const different=(a,b,i)=>Math.abs(a[i]-b[i])+Math.abs(a[i+1]-b[i+1])+Math.abs(a[i+2]-b[i+2])>70;
  for(const name of ['research','obj','glb','all']){
   const a=frames['before-'+name].data,b=frames['after-'+name].data,ba=frames['before-blank'].data,bb=frames['after-blank'].data;
   let old=0,now=0,overlap=0;for(let i=0;i<a.length;i+=4){const was=different(a,ba,i),is=different(b,bb,i);if(was)old++;if(is)now++;if(was&&is)overlap++;}
   result[name]={old,now,overlap,intersectionOverUnion:overlap/(old+now-overlap||1)};
  }
  delete window.__qaModelDeviceFrames;return result;
 });
 const after=await state(),report={before,after,comparisons,browserErrors:qa.errors};console.log('MODEL_RECOVERY_PIXELS',JSON.stringify(comparisons));
 const saveReport=()=>fs.writeFileSync(path.join(qa.out,'model-webgl-recovery.json'),JSON.stringify({...report,checks:qa.checks},null,2));
 saveReport();
 for(const [kind,result]of Object.entries(comparisons))ok(result.old>30&&result.now>30&&result.intersectionOverUnion>.90,'The '+kind+' geometry continues to draw at its original location after context restoration');
 ok(before.id===after.id&&before.method===after.method&&JSON.stringify(before.view)===JSON.stringify(after.view)&&JSON.stringify(before.assets)===JSON.stringify(after.assets),'Recovery retains the camera, research method and original OBJ/GLB checksums and placement');
 const exported=await p.evaluate(ids=>Object.values(ids).map(id=>PortalLocalModels.exportPlaced(id).metadata.triangles),ids);
 ok(exported.every(n=>n>0)&&!qa.errors.length,'Both restored imported meshes still export usable geometry without uncaught errors');
 await qa.screenshot('model-webgl-recovered.png');
 const second=await state();await p.evaluate(id=>PortalLocalModels.setVisible(id,false),ids.obj);
 await cycle(second.counts);
 const repeated=await state();
 ok(!repeated.assets[0][3]&&repeated.assets[1][3]&&JSON.stringify(repeated.view)===JSON.stringify(before.view),'A second device interruption preserves an individually hidden OBJ and the same camera');
 const stale=await p.evaluate(async()=>{
  const map=portal.map,order=map.getLayersOrder(),sample=PortalModels.captureGraphics(order),local=PortalLocalModels.captureGraphics(order);
  await PortalProject.restore(await PortalProject.prepare(window.__qaModelBlank));
  return {sample:PortalModels.restoreGraphics(sample),local:PortalLocalModels.restoreGraphics(local),visible:PortalModels.visible,installed:!!map.getLayer('user-models')||!!map.getLayer('inventory-roof-model')};
 });
 ok(!Object.values(stale).some(Boolean),'Replacing the Project while a style is detached cannot resurrect its old research, OBJ or GLB layers');
 ok(!modelRequests.length,'Neither style rebuilding nor device recovery rereads a model or downloads a parser');
 Object.assign(report,{publicStyle,repeated,stale,modelRequests});saveReport();

};
