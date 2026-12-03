/* Real projected bounds and canvas pixels for three placed mesh sizes in MapLibre 5.6. */
const fs=require('node:fs'),path=require('node:path');
module.exports=async qa=>{
 const p=qa.page,{ok}=qa;
 await qa.open('?empty=1&case=frame-entire-model#base=blank');await p.locator('#tab-models').click();
 const names=await p.evaluate(async()=>{
  function box(x,y,z){
   const v=[[0,0,0],[x,0,0],[x,y,0],[0,y,0],[0,0,z],[x,0,z],[x,y,z],[0,y,z]];
   const f=[[1,2,3],[1,3,4],[5,6,7],[5,7,8],[1,2,6],[1,6,5],[2,3,7],[2,7,6],[3,4,8],[3,8,7],[4,1,5],[4,5,8]];
   return v.map(v=>'v '+v.join(' ')+' 0.35 0.12 0.04').concat(f.map(f=>'f '+f.join(' '))).join('\n');
  }
  const tower=await PortalLocalModels.load({file:new File([box(20,20,180)],'Tower 180m.obj'),placement:{anchor:[-77.07333,38.9104]},keepPanel:true,quiet:true});
  const ring=[[-150,64],[-149.998,64],[-149.998,64.00025],[-150,64.00025],[-150,64]];
  const input={features:[{type:'Feature',geometry:{type:'Polygon',coordinates:[ring]},properties:{height_m:27}}],fields:['height_m'],capabilities:{geometryAnalysis:true},provenance:{geometryQuality:'full-loaded-source-geometry',spatialEligible:true,featureRole:'buildings',heightField:'height_m',autoHeight:true,name:'Elevated wing',scopeLabel:'Test footprint',licenses:['QA fixture']}};
  const bytes=PortalLoD1.makeGLB(await PortalLoD1.build(input));
  const wing=await PortalLocalModels.load({file:new File([bytes],'Raised wing.glb'),placement:{anchor:[-150,64],sourceUpAxis:'y',headingDegrees:35,baseElevationMetres:120,scale:1.3},keepPanel:true,quiet:true});
  const small=await PortalLocalModels.load({file:new File([box(12,5,9)],'Small cabin.obj'),placement:{anchor:[-86.8,36.11],sourceUnits:'feet',headingDegrees:-35},keepPanel:true,quiet:true});
  // Observe the same public custom-layer projection matrix that MapLibre sends the renderer.
  const {loadThree}=await import('./model-dependencies.js?v=1.27.0'),three=await loadThree();
  function projection(gl,params){
   const model=[...PortalLocalModels.models.values()].find(m=>m.name===window.__qaFrameName);if(!model)return;
   const origin=maplibregl.MercatorCoordinate.fromLngLat(model.anchor,model.altitude),scale=origin.meterInMercatorCoordinateUnits();
   const matrix=new three.Matrix4().fromArray(params.defaultProjectionData.mainMatrix).multiply(new three.Matrix4().makeTranslation(origin.x,origin.y,origin.z).scale(new three.Vector3(scale,-scale,scale)));
   const b=new three.Box3().setFromObject(model.group),canvas=portal.map.getCanvas(),corners=[];
   for(const x of [b.min.x,b.max.x])for(const y of [b.min.y,b.max.y])for(const z of [b.min.z,b.max.z]){
    const v=new three.Vector4(x,y,z,1).applyMatrix4(matrix);
    corners.push([(v.x/v.w+1)*canvas.clientWidth/2,(1-v.y/v.w)*canvas.clientHeight/2,v.z/v.w,v.w]);
   }
   window.__qaFrameBounds={width:canvas.clientWidth,height:canvas.clientHeight,corners,view:[...portal.map.getCenter().toArray(),portal.map.getZoom(),portal.map.getBearing(),portal.map.getPitch()]};
  }
  portal.map.addLayer({id:'qa-model-projection',type:'custom',renderingMode:'3d',render:projection});
  return [tower.name,wing.name,small.name];
 });
 const outcomes={};
 async function measure(name) {
  return p.evaluate(async label=>{
   const map=portal.map,model=[...PortalLocalModels.models.values()].find(m=>m.name===label);
   function frame(){return new Promise(resolve=>{map.once('render',()=>{const canvas=map.getCanvas(),copy=document.createElement('canvas');copy.width=canvas.width;copy.height=canvas.height;const ctx=copy.getContext('2d',{willReadFrequently:true});ctx.drawImage(canvas,0,0);resolve(ctx.getImageData(0,0,copy.width,copy.height));});map.triggerRepaint();});}
   const visible=await frame();PortalLocalModels.setVisible(model.id,false);await frame();const hidden=await frame();
   PortalLocalModels.setVisible(model.id,true);await frame();
   const pixels={count:0,minX:visible.width,maxX:0,minY:visible.height,maxY:0};
   for(let index=0;index<visible.data.length;index+=4){
    const a=visible.data,b=hidden.data;
    if(Math.abs(a[index]-b[index])+Math.abs(a[index+1]-b[index+1])+Math.abs(a[index+2]-b[index+2])<45)continue;
    const pixel=index/4,x=pixel%visible.width,y=Math.floor(pixel/visible.width);pixels.count++;
    pixels.minX=Math.min(pixels.minX,x);pixels.maxX=Math.max(pixels.maxX,x);pixels.minY=Math.min(pixels.minY,y);pixels.maxY=Math.max(pixels.maxY,y);
   }
   return {...window.__qaFrameBounds,pixels,sha:model.sourceSha256,placement:PortalLocalModels.serializeModelEntries().find(m=>m.id===model.id).placement};
  },name);
 }
 function check(name,result){
  const {width,height,corners,pixels}=result;
  const padding=Math.min(16,Math.min(width,height)*.06);
  ok(corners.every(([x,y,z,w])=>w>0&&z>=-1&&z<=1&&x>=padding&&x<=width-padding&&y>=padding&&y<=height-padding),name+' has all eight transformed corners in front of the camera and inside the visible map');
  ok(pixels.count>60&&pixels.minX>5&&pixels.maxX<width-5&&pixels.minY>5&&pixels.maxY<height-5,name+' draws actual unclipped geometry on the WebGL canvas');
 }
 for(const [i,name] of names.entries()){
  if(i===1)await p.setViewportSize({width:390,height:844});
  await p.evaluate(label=>{window.__qaFrameName=label;PortalSidebar.open('models');},name);
  await p.locator('.local-model-card').filter({hasText:name}).locator('[data-local-model-fit]').click();
  const result=await measure(name);outcomes[name]=result;check(name,result);
  await qa.screenshot('located-3d-'+i+'.png');
 }
 const saved=await p.evaluate(async()=>{const data=(await PortalProject.collect('Exact model camera')).project;await PortalProject.restore(await PortalProject.prepare(data));return data.view;});
 const restored=await measure(names[2]);
 ok(restored.sha===outcomes[names[2]].sha&&restored.view.every((v,i)=>Math.abs(v-outcomes[names[2]].view[i])<1e-6)&&restored.corners.every((c,i)=>c.slice(0,2).every((v,j)=>Math.abs(v-outcomes[names[2]].corners[i][j])<.01)),'Saving and reopening the Project reproduces the camera and the model’s actual screen placement');
 ok(!qa.errors.length,'Framing wide, high, raised, rotated and small models produces no uncaught error');
 fs.writeFileSync(path.join(qa.out,'model-framing.json'),JSON.stringify({outcomes,saved,restored,checks:qa.checks},null,2));
};
