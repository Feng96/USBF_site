import {loadThree,loadOBJParser,loadGLBParser} from './model-dependencies.js?v=1.27.0';
import './model-asset-guard.js?v=1.3';
import './local-model-core.js?v=1.3';
const core=globalThis.PortalLocalModelCore,$=s=>document.querySelector(s),models=new Map();
let THREE,camera;
const esc=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
let map,renderer,sequence=0,renderCount=0,generation=0,replacing=false,replacementView=null,pendingGraphics;
const pendingImports=new Set(),replacementToken=Symbol('model replacement');
function savedSourceURL(placement){const value=placement?.sourceURL||placement?.source;if(!value||!/^https:/i.test(value))return null;const url=new URL(value);if(url.protocol!=='https:'||url.username||url.password)throw Error('The saved model address is invalid.');return url.href;}
function cancellation(){const e=Error('Model import cancelled.');e.name='AbortError';return e;}
function cancelPending(){generation++;for(const request of pendingImports)request.controller?.abort();return generation;}
function message(s,error=false){$('#local-model-message').textContent=s;$('#local-model-message').classList.toggle('error',error);}
function dispose(o){o.traverse(n=>{n.geometry?.dispose();for(const m of Array.isArray(n.material)?n.material:[n.material])if(m){for(const v of Object.values(m))if(v?.isTexture)v.dispose();m.dispose();}});}
function refresh(){
 const list=$('#local-model-list');if(!list)return;
 const focused=list.contains(document.activeElement)?document.activeElement:null;
 const action=focused?.getAttributeNames().find(name=>name.startsWith('data-local-model-'));
 list.innerHTML=Array.from(models.values(),m=>{
  const status=m.visible?'<p class="local-model-2d-note" data-i18n>This model appears in 3D view.</p>':'<p data-i18n>Hidden from the map</p>';
  const format=esc(m.name.split('.').pop().toUpperCase());
  return `<article class="local-model-card"><strong>${esc(m.name)}</strong>${status}
   <div><button type="button" data-local-model-fit="${m.id}" data-i18n>Locate in 3D</button>
   <button type="button" data-local-model-toggle="${m.id}" data-i18n>${m.visible?'Hide model':'Show model'}</button>
   <details class="local-model-downloads"><summary data-i18n>Download</summary><div>
   <button type="button" data-local-model-export="${m.id}" data-i18n>Placed OBJ with location</button>
   <button type="button" data-local-model-original="${m.id}"><span data-i18n>Original file</span> · ${format}</button>
   <button type="button" data-local-model-meta="${m.id}" data-i18n>Location details</button></div></details>
   <button type="button" data-local-model-remove="${m.id}" data-i18n>Remove</button></div></article>`;
 }).join('');
 if(action)list.querySelector('['+action+'="'+CSS.escape(focused.getAttribute(action))+'"]')?.focus({preventScroll:true});
 document.dispatchEvent(new CustomEvent('portal-models-changed'));
}
function fit(model){
 portal.setViewMode(true,false);
 const box=new THREE.Box3().setFromObject(model.group),center=box.getCenter(new THREE.Vector3());
 const cameraPitch=55*Math.PI/180,bearing=-20*Math.PI/180;
 const sinPitch=Math.sin(cameraPitch),cosPitch=Math.cos(cameraPitch),east=Math.sin(bearing),north=Math.cos(bearing);
 const canvas=map.getCanvas(),width=canvas.clientWidth,height=canvas.clientHeight;
 const margin=Math.min(72,Math.min(width,height)*.12),tanFov=Math.tan(map.getVerticalFieldOfView()*Math.PI/360);
 const tanHorizontal=tanFov*(width-2*margin)/height,tanVertical=tanFov*(height-2*margin)/height;
 const targetZ=model.altitude+center.z;
 let distance=Math.max(8,(1-targetZ)/cosPitch);
 // Move the eye back until all eight corners fit the padded camera frustum.
 for(const x of [box.min.x,box.max.x])for(const y of [box.min.y,box.max.y])for(const z of [box.min.z,box.max.z]){
  const dx=x-center.x,dy=y-center.y,dz=z-center.z,along=dx*east+dy*north;
  const right=dx*north-dy*east,up=along*cosPitch+dz*sinPitch,forward=along*sinPitch-dz*cosPitch;
  distance=Math.max(distance,Math.abs(right)/tanHorizontal-forward,Math.abs(up)/tanVertical-forward);
 }
 const origin=maplibregl.MercatorCoordinate.fromLngLat(model.anchor),scale=origin.meterInMercatorCoordinateUnits();
 function onSightLine(along,z){
  return new maplibregl.MercatorCoordinate(origin.x+(center.x+east*along)*scale,origin.y-(center.y+north*along)*scale,z*scale);
 }
 const eye=onSightLine(-distance*sinPitch,targetZ+distance*cosPitch);
 // Aim through the 3D midpoint at a sea-level map center so Projects can reproduce the camera.
 const ground=onSightLine(targetZ*Math.tan(cameraPitch),0);
 const cameraOptions=map.calculateCameraOptionsFromTo(eye.toLngLat(),eye.toAltitude(),ground.toLngLat(),0);
 map.jumpTo({...cameraOptions,padding:{top:0,right:0,bottom:0,left:0}});
 setVisible(model.id,true);map.triggerRepaint();
 if(innerWidth<=700){PortalSidebar.close();map.getCanvas().focus({preventScroll:true});}
}
function makeDialog(){if($('#local-model-dialog'))return;const d=document.createElement('dialog');d.id='local-model-dialog';d.className='workspace-dialog';d.innerHTML=`<div class="workspace-dialog-heading"><h2 data-i18n>Add a 3D model</h2><button data-close-local-model aria-label="Close" data-i18n-aria-label>×</button></div><div class="workspace-dialog-body"><p data-i18n>Choose a building model and place it at your map center. Your file stays on this device.</p><form id="local-model-form" class="workspace-form"><label data-i18n>Source<select id="local-model-source"><option value="file" data-i18n>Local file</option><option value="url" data-i18n>Web address</option></select></label><label id="local-model-file-row" data-i18n>OBJ or GLB file<input id="local-model-file" type="file" accept=".obj,.glb"></label><label id="local-model-url-row" hidden data-i18n>Model web address<input id="local-model-url" type="url" placeholder="https://…/building.glb"></label><div class="local-model-location"><strong data-i18n>Location</strong><p id="local-model-location-text" data-i18n-system>Map center</p><button type="button" id="local-model-center" data-i18n>Use current map center</button></div><label data-i18n>Model units<select id="local-model-units"><option value="metres" data-i18n>Metres</option><option value="feet" data-i18n>Feet</option></select></label><details class="local-model-placement" id="local-model-placement"><summary data-i18n>Placement adjustments</summary><div class="form-row"><label data-i18n>Longitude<input id="local-model-lng" type="number" min="-180" max="180" step="any" required></label><label data-i18n>Latitude<input id="local-model-lat" type="number" min="-85" max="85" step="any" required></label></div><div class="form-row"><label data-i18n>Height above map · m<input id="local-model-altitude" type="number" value="0" step="any" required></label><label data-i18n>Turn clockwise · degrees<input id="local-model-heading" type="number" value="0" step="any" required></label></div><div class="form-row"><label data-i18n>Up direction<select id="local-model-up"><option value="y" data-i18n>Y · GLB default</option><option value="z" data-i18n>Z · usual OBJ setting</option></select></label><label data-i18n>Model scale<input id="local-model-scale" type="number" min="0.000001" value="1" step="any" required></label></div><label data-i18n>Source credit <span class="composer-optional" data-i18n>optional</span><input id="local-model-credit" maxlength="250" placeholder="Creator or data source" data-i18n-placeholder></label><p class="local-model-note" data-i18n>Coordinates use longitude and latitude. Height is measured from the map’s zero-elevation plane.</p></details><p class="workspace-message" id="local-model-message" role="status" data-i18n-system></p><div class="workspace-actions"><button class="primary" id="local-model-submit" type="submit" data-i18n>Add model</button></div></form></div>`;document.body.append(d);d.querySelector('[data-close-local-model]').onclick=()=>d.close();$('#local-model-source').onchange=()=>{const local=$('#local-model-source').value==='file';$('#local-model-file-row').hidden=!local;$('#local-model-url-row').hidden=local;};$('#local-model-file').onchange=()=>{if($('#local-model-file').files[0])$('#local-model-up').value=/\.obj$/i.test($('#local-model-file').files[0].name)?'z':'y';};$('#local-model-center').onclick=center;for(const id of ['local-model-lng','local-model-lat'])$('#'+id).oninput=locationLabel;$('#local-model-form').onsubmit=async e=>{e.preventDefault();$('#local-model-submit').disabled=true;message('Opening model…');try{await load();d.close();}catch(error){message(error.message,true);}finally{$('#local-model-submit').disabled=false;}};}
function locationLabel(){const lng=Number($('#local-model-lng').value),lat=Number($('#local-model-lat').value);$('#local-model-location-text').textContent=Number.isFinite(lng)&&Number.isFinite(lat)?lng.toFixed(5)+'°, '+lat.toFixed(5)+'°':'Use the center of your map, or enter coordinates below.';}
function center(){const c=map.getCenter();$('#local-model-lng').value=c.lng.toFixed(6);$('#local-model-lat').value=c.lat.toFixed(6);locationLabel();}
function open(){if(!map){window.portal?.toast?.('The map is still opening.');return;}makeDialog();center();message('');$('#local-model-dialog').showModal();}
function placementInput(p={}){const anchor=p.anchorWGS84||p.anchor||[];return {lng:p.lng??anchor[0],lat:p.lat??anchor[1],altitude:p.altitude??p.baseElevationMetres??0,scale:p.scale??1,heading:p.heading??p.headingDegrees??0,up:p.up??p.sourceUpAxis??'z',units:p.units??p.sourceUnits??'metres'};}
async function load(input){
 if(replacing&&input?.transactionToken!==replacementToken)throw Error('Wait for the project to finish opening.');
 if(models.size+Array.from(pendingImports).filter(r=>r.generation===generation).length>=3)throw Error('Remove a model before adding another.');
 const request={generation,controller:null};pendingImports.add(request);let allocated=null,registered=false;
 function check(){if(request.generation!==generation)throw cancellation();}
 try{
  const place=core.placement(input?placementInput(input.placement||input):{lng:$('#local-model-lng').value,lat:$('#local-model-lat').value,altitude:$('#local-model-altitude').value,scale:$('#local-model-scale').value,heading:$('#local-model-heading').value,up:$('#local-model-up').value,units:$('#local-model-units').value});
  let buffer,name,sourceURL=input?.restoredSourceURL||null,originalFile,sourceCredit=input?.attribution||(!input?$('#local-model-credit').value.trim():'');
  if(input?.file||!input&&$('#local-model-source').value==='file'){const f=input?.file||$('#local-model-file').files[0];if(!f)throw Error('Choose an OBJ or GLB file.');if(f.size>core.maxBytes)throw Error('The model file is too large. Choose a smaller OBJ or GLB.');name=f.name;originalFile=f;buffer=await f.arrayBuffer();}
  else{const url=new URL(input?.url||$('#local-model-url').value);if(url.protocol!=='https:'||url.username||url.password)throw Error('Use a public HTTPS model address.');sourceURL=url.href;name=decodeURIComponent(url.pathname.split('/').pop())||'model.glb';const controller=request.controller=new AbortController(),timer=setTimeout(()=>controller.abort(),45000);try{const r=await fetch(url,{credentials:'omit',signal:controller.signal});if(!r.ok)throw Error('The model source returned HTTP '+r.status);if(Number(r.headers.get('content-length'))>core.maxBytes)throw Error('The model file is too large. Choose a smaller OBJ or GLB.');const chunks=[],reader=r.body.getReader();let bytes=0;while(true){const {value,done}=await reader.read();if(done)break;bytes+=value.byteLength;if(bytes>core.maxBytes){await reader.cancel();throw Error('The model file is too large. Choose a smaller OBJ or GLB.');}chunks.push(value);}buffer=await new Blob(chunks).arrayBuffer();}finally{clearTimeout(timer);}}
  check();if(!originalFile)originalFile=new File([buffer],name,{type:/\.glb$/i.test(name)?'model/gltf-binary':'text/plain'});
  const sourceSha256=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',buffer)),b=>b.toString(16).padStart(2,'0')).join('');check();
  if(input?.expectedSha256&&input.expectedSha256!==sourceSha256)throw Error('This file does not match the saved model. Choose the original file.');
  let object;
  if(/\.obj$/i.test(name)){
   const text=new TextDecoder().decode(buffer);core.validateOBJ(text);
   THREE=await loadThree();check();const {OBJLoader}=await loadOBJParser();check();object=new OBJLoader().parse(text);
  }else if(/\.glb$/i.test(name)){
   const validated=core.validateGLB(buffer);sourceCredit=sourceCredit||validated.json.asset?.copyright||'';
   THREE=await loadThree();check();const {GLTFLoader}=await loadGLBParser();check();
   const manager=new THREE.LoadingManager();manager.setURLModifier(url=>{if(!/^data:/i.test(url)&&!/^blob:/i.test(url))throw Error('External model assets are not supported.');return url;});
   object=(await new GLTFLoader(manager).parseAsync(buffer,'')).scene;
  }else throw Error('Use an OBJ or self-contained GLB file.');
  allocated=object;check();
  let triangles=0,vertices=0;object.traverse(n=>{if(n.isMesh){const instances=n.isInstancedMesh?n.count:1;triangles+=(n.geometry.index?.count||n.geometry.attributes.position?.count||0)/3*instances;vertices+=(n.geometry.attributes.position?.count||0)*instances;if(n.material)for(const m of Array.isArray(n.material)?n.material:[n.material])m.side=THREE.DoubleSide;}});if(!triangles||triangles>core.maxTriangles||vertices>450000)throw Error('This model is too detailed. Choose a simpler version.');
  const orient=new THREE.Group();orient.add(object);if(place.up==='y')orient.rotation.x=Math.PI/2;orient.updateMatrixWorld(true);const box=new THREE.Box3().setFromObject(orient);if(![box.min.x,box.min.y,box.min.z,box.max.x,box.max.y,box.max.z].every(Number.isFinite))throw Error('The model has invalid or empty geometry.');const offset=new THREE.Group();offset.add(orient);offset.position.set(-(box.min.x+box.max.x)/2,-(box.min.y+box.max.y)/2,-box.min.z);const group=new THREE.Group();group.add(offset);allocated=group;const factor=place.scale*(place.units==='feet'?.3048:1);group.scale.setScalar(factor);group.rotation.z=-place.heading*Math.PI/180;group.updateMatrixWorld(true);if(Math.max(...new THREE.Box3().setFromObject(group).getSize(new THREE.Vector3()).toArray())>20000)throw Error('The model covers a very large area. Check its units and scale.');
  const scene=new THREE.Scene();scene.add(new THREE.AmbientLight(0xffffff,1.7));const sun=new THREE.DirectionalLight(0xffffff,2);sun.position.set(-100,-100,300);scene.add(sun,group);const m={id:'local-model-'+(++sequence),name,scene,group,object,triangles:Math.ceil(triangles),visible:true,...place,sourceURL,originalFile,sourceSha256,attribution:sourceCredit||'User-supplied model: '+name,addedAt:new Date().toISOString()};check();ensureRenderer();models.set(m.id,m);registered=true;if(input?.keepPanel!==true){PortalSidebar.open('models');if($('#research-model-controls'))$('#research-model-controls').open=false;}refresh();if(input?.fitView===true)fit(m);else map.triggerRepaint();if(!input?.quiet)portal.toast('Model added. Choose “Locate in 3D” to see it on the map.');return m;
 }finally{pendingImports.delete(request);if(!registered&&allocated)dispose(allocated);}
}
function saveFile(name,data,type){const a=document.createElement('a'),u=URL.createObjectURL(data instanceof Blob?data:new Blob([data],{type}));a.href=u;a.download=name;a.click();setTimeout(()=>URL.revokeObjectURL(u),1000);}
function modelMetadata(m,baked=false){return {format:'US Buildings model location 2',name:m.name,source:m.sourceURL||m.name,sourceURL:m.sourceURL||null,sourceSha256:m.sourceSha256||null,attribution:m.attribution,originalName:m.originalFile?.name||m.name,anchorWGS84:m.anchor.slice(),baseElevationMetres:m.altitude,sourceUnits:m.units,scale:m.scale,headingDegrees:m.heading,rotationConvention:'clockwise about local up',sourceUpAxis:m.up,alignment:'horizontal bounding-box center and minimum z',triangles:m.triangles,createdAt:m.addedAt,geometryBaked:baked,...(baked?{objCoordinates:{axes:['east','north','up'],units:'metres',originWGS84:m.anchor.slice(),originElevationMetres:0,elevationReference:'Map sea-level plane; no terrain fit or vertical-datum transformation',heightOffsetIncluded:true,sourceTransformsIncluded:true,nativeGISCRS:false}}:{})};}
function downloadMetadata(m){saveFile(m.name+'-location.json',JSON.stringify(modelMetadata(m),null,2),'application/json');}
function exportPlaced(value){
 const m=typeof value==='string'?models.get(value):value;if(!m)throw Error('Choose a model to download.');m.group.updateWorldMatrix(true,true);const meshes=[],point=new THREE.Vector3(),instance=new THREE.Matrix4();
 m.group.traverse(n=>{if(!n.isMesh)return;const position=n.geometry.getAttribute('position');if(!position)return;n.skeleton?.update();const positions=new Float64Array(position.count*3);for(let i=0;i<position.count;i++){n.getVertexPosition(i,point);positions[i*3]=point.x;positions[i*3+1]=point.y;positions[i*3+2]=point.z;}const count=n.isInstancedMesh?n.count:1;for(let i=0;i<count;i++){const matrix=n.matrixWorld.clone();if(n.isInstancedMesh){n.getMatrixAt(i,instance);matrix.multiply(instance);}meshes.push({name:n.name||'building',positions,indices:n.geometry.index?.array||null,matrix:matrix.elements.slice()});}});
 const obj=core.placedOBJ(meshes,{altitude:m.altitude}),metadata=modelMetadata(m,true);metadata.export={vertices:obj.vertices,triangles:obj.triangles,coordinatePrecision:'12 significant digits'};const stem=String(m.name).replace(/\.(obj|glb)$/i,'').replace(/[^\p{L}\p{N}_.-]+/gu,'-').replace(/^[.-]+/,'').slice(0,80)||'building';
 const notes='This download contains the model as placed in US Buildings.\n'+stem+'.obj uses metres: x east, y north, z up, at the geographic origin in location.json. Units, source up axis, scale, clockwise rotation, horizontal centering, base alignment and elevation are already included.\nOBJ does not define a GIS coordinate system. Use location.json to georeference it in other software. No vertical-datum or terrain fit was performed.\nOriginal textures/materials are available in the Original file download. Source rights and credits remain with the original model.\n';
 const archive=core.zipFiles([{name:stem+'.obj',data:obj.text},{name:'location.json',data:JSON.stringify(metadata,null,2)},{name:'README.txt',data:notes}]);return {name:stem+'-placed.zip',archive,obj:obj.text,metadata};
}
async function downloadPlaced(m){portal.toast('Preparing model download…');await new Promise(r=>setTimeout(r,0));try{const result=exportPlaced(m);saveFile(result.name,result.archive,'application/zip');}catch(err){portal.toast(err.message);}}
function serializeModelEntries(options={}){return Array.from(models.values()).map(m=>({id:m.id,name:m.name,visible:m.visible,sourceURL:m.sourceURL,sourceSha256:m.sourceSha256,placement:modelMetadata(m),originalFileAvailable:!!m.originalFile,...(options.includeOriginal?{originalFile:m.originalFile}:{})}));}
async function importPlacedModel(file,placement,options={}){if(!map)throw Error('The map is still opening.');if(placement?.geometryBaked)throw Error('Restore this location with the original model file, rather than the placed OBJ export.');const m=await load({file,placement,restoredSourceURL:savedSourceURL(placement),transactionToken:options.transactionToken,fitView:options.fit===true,keepPanel:options.keepPanel===true,quiet:options.quiet===true,expectedSha256:placement?.sourceSha256,attribution:options.attribution||placement?.attribution});if(options.visible===false)setVisible(m.id,false);return m;}
function setVisible(id,value){
 const model=models.get(id);if(!model)return false;
 const visible=!!value;if(model.visible===visible)return true;
 model.visible=visible;refresh();map.triggerRepaint();return true;
}
function releaseEmptyRenderer(){
 if(models.size||replacementView)return;
 pendingGraphics=null;
 if(map?.getLayer('user-models'))map.removeLayer('user-models');
}
function remove(id){const m=models.get(id);if(!m)return;dispose(m.group);models.delete(id);releaseEmptyRenderer();refresh();map.triggerRepaint();}
async function replaceModels(entries){
 if(replacing)throw Error('A project is already opening.');if(!Array.isArray(entries)||entries.length>3)throw Error('A project can contain up to three imported models.');
 for(const entry of entries){if(!entry?.file||typeof entry.file.arrayBuffer!=='function'||entry.file.size>core.maxBytes)throw Error('Choose the original file for each saved model.');if(entry.placement?.geometryBaked)throw Error('Restore saved locations with original model files.');core.placement(placementInput(entry.placement||{}));}
 cancelPending();const old=new Map(models);replacing=true;replacementView=old;models.clear();
 try{for(const entry of entries)await importPlacedModel(entry.file,entry.placement,{visible:entry.visible,attribution:entry.attribution,fit:false,keepPanel:true,quiet:true,transactionToken:replacementToken});for(const m of old.values())dispose(m.group);return Array.from(models.values());}
 catch(error){cancelPending();for(const m of models.values())dispose(m.group);models.clear();for(const [id,m] of old)models.set(id,m);throw error;}
 finally{replacing=false;replacementView=null;releaseEmptyRenderer();refresh();map.triggerRepaint();}
}
function ensureRenderer(beforeId){if(map.getLayer('user-models'))return;camera=new THREE.Camera();map.addLayer({id:'user-models',type:'custom',renderingMode:'3d',onAdd(m,gl){renderer=new THREE.WebGLRenderer({canvas:m.getCanvas(),context:gl});renderer.autoClear=false;renderer.outputColorSpace=THREE.SRGBColorSpace;},onRemove(){renderer?.dispose();renderer=null;camera=null;},render(gl,args){if(!portal.view3d)return;for(const m of (replacementView||models).values()){if(!m.visible)continue;const origin=maplibregl.MercatorCoordinate.fromLngLat(m.anchor,m.altitude),s=origin.meterInMercatorCoordinateUnits(),matrix=new THREE.Matrix4().fromArray(args.defaultProjectionData?.mainMatrix||args);camera.projectionMatrix=matrix.multiply(new THREE.Matrix4().makeTranslation(origin.x,origin.y,origin.z).scale(new THREE.Vector3(s,-s,s)));camera.projectionMatrixInverse.copy(camera.projectionMatrix).invert();renderer.resetState();renderer.setViewport(0,0,gl.drawingBufferWidth,gl.drawingBufferHeight);renderer.render(m.scene,camera);renderer.resetState();renderCount++;}}},beforeId);}
function captureGraphics(order){
 if(!map?.getLayer('user-models'))return pendingGraphics||null;
 const ids=order||map.getLayersOrder();
 pendingGraphics={entries:Array.from((replacementView||models).values()),following:ids.slice(ids.indexOf('user-models')+1)};
 map.removeLayer('user-models');
 return pendingGraphics;
}
function restoreGraphics(snapshot){
 if(!snapshot||snapshot!==pendingGraphics)return false;
 pendingGraphics=null;
 const available=replacementView||models;
 if(!snapshot.entries.some(model=>available.get(model.id)===model))return false;
 ensureRenderer(snapshot.following.find(id=>map.getLayer(id)));
 map.triggerRepaint();return true;
}
function init(){if(map||!window.portal?.ready)return;map=portal.map;refresh();}
document.addEventListener('portal-ready',init);document.addEventListener('click',e=>{const b=e.target.closest('[data-local-model-fit],[data-local-model-toggle],[data-local-model-meta],[data-local-model-export],[data-local-model-original],[data-local-model-remove]');if(!b)return;const m=models.get(b.dataset.localModelFit||b.dataset.localModelToggle||b.dataset.localModelMeta||b.dataset.localModelExport||b.dataset.localModelOriginal||b.dataset.localModelRemove);if(!m)return;if(b.dataset.localModelFit)fit(m);if(b.dataset.localModelToggle)setVisible(m.id,!m.visible);if(b.dataset.localModelMeta)downloadMetadata(m);if(b.dataset.localModelOriginal)saveFile(m.name,m.originalFile,m.originalFile.type);if(b.dataset.localModelExport)downloadPlaced(m);if(b.dataset.localModelRemove)remove(m.id);});
window.PortalLocalModels={captureGraphics,restoreGraphics,open,load,fit,remove,setVisible,cancelPending,replaceModels,clear(){cancelPending();for(const id of Array.from(models.keys()))remove(id);},exportPlaced,serializeModelEntries,importPlacedModel,get models(){return models;},get renderCount(){return renderCount;}};init();
