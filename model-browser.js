import {loadThree} from './model-dependencies.js?v=1.27.0';
import './local-model-core.js?v=1.3';
const $=s=>document.querySelector(s),esc=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
let api,map,manifest,current,method='initial',collection='us-experiment',enabled=false,token=0,renderer,renderCount=0,initialized=false,initializing=null;
const cache=new Map();
let THREE,scene,camera,root,mesh,lines,detaching=false,pendingGraphics;
function prepareRenderer(beforeId){
 if(map.getLayer('inventory-roof-model'))return;
 if(!scene)createScene();
 try{map.addLayer(layer,beforeId);}catch(error){
  if(map.getLayer(layer.id))map.removeLayer(layer.id);else disposeScene();
  throw error;
 }
}
function createScene(){
 scene=new THREE.Scene();camera=new THREE.Camera();root=new THREE.Group();
 const light=new THREE.DirectionalLight(0xffffff,1.5);light.position.set(-250,-200,800);
 scene.add(root,new THREE.AmbientLight(0xffffff,1.4),light);
 mesh=new THREE.Mesh(new THREE.BufferGeometry(),new THREE.MeshStandardMaterial({vertexColors:true,side:THREE.DoubleSide,roughness:1,metalness:0,polygonOffset:true,polygonOffsetFactor:1,polygonOffsetUnits:1}));root.add(mesh);
 lines=new THREE.LineSegments(new THREE.BufferGeometry(),new THREE.LineBasicMaterial({color:'#394740',transparent:true,opacity:.7,depthWrite:false}));root.add(lines);lines.renderOrder=2;
}
function disposeScene(){
 renderer?.dispose();renderer=null;
 if(detaching)return;
 mesh?.geometry.dispose();mesh?.material.dispose();lines?.geometry.dispose();lines?.material.dispose();
 scene=null;camera=null;root=null;mesh=null;lines=null;
}
const layer={id:'inventory-roof-model',type:'custom',renderingMode:'3d',onAdd(m,gl){renderer=new THREE.WebGLRenderer({canvas:m.getCanvas(),context:gl});renderer.autoClear=false;renderer.outputColorSpace=THREE.SRGBColorSpace;},onRemove:disposeScene,render(gl,args){if(!enabled||!current)return;const origin=maplibregl.MercatorCoordinate.fromLngLat(current.anchor,0),s=origin.meterInMercatorCoordinateUnits();const projection=new THREE.Matrix4().fromArray(args.defaultProjectionData?.mainMatrix||args);camera.projectionMatrix=projection.multiply(new THREE.Matrix4().makeTranslation(origin.x,origin.y,0).scale(new THREE.Vector3(s,-s,s)));camera.projectionMatrixInverse.copy(camera.projectionMatrix).invert();renderer.resetState();renderer.setViewport(0,0,gl.drawingBufferWidth,gl.drawingBufferHeight);renderer.render(scene,camera);renderer.resetState();renderCount++;}};
function captureGraphics(order){
 if(!current)return null;
 if(!map?.getLayer(layer.id))return pendingGraphics?.model===current&&pendingGraphics.request===token?pendingGraphics:null;
 const ids=order||map.getLayersOrder();
 pendingGraphics={model:current,request:token,following:ids.slice(ids.indexOf(layer.id)+1)};
 detaching=true;
 try{map.removeLayer(layer.id);}finally{detaching=false;}
 return pendingGraphics;
}
function restoreGraphics(snapshot){
 if(!snapshot||snapshot!==pendingGraphics)return false;
 pendingGraphics=null;
 if(snapshot.model!==current||snapshot.request!==token||!scene)return false;
 prepareRenderer(snapshot.following.find(id=>map.getLayer(id)));
 map.triggerRepaint();return true;
}
function message(s,error=false){$('#model-message').textContent=s;$('#model-message').classList.toggle('error',error);}
function options(){if(!manifest)return;const rows=manifest.models.filter(m=>m.collection===collection);$('#model-building').innerHTML=rows.map(m=>'<option value="'+esc(m.id)+'" '+(m.id===current?.id?'selected':'')+'>'+esc(m.label+' · '+m.city)+'</option>').join('');const c=manifest.collections.find(c=>c.id===collection);$('#model-collection').value=collection;$('#model-collection-note').textContent=c.description;$('#model-research-link').href=c.url;}
async function getModel(item){if(cache.has(item.id))return cache.get(item.id);const p=(async()=>{const res=await fetch('./data/models/'+item.file);if(!res.ok)throw Error('Model file returned HTTP '+res.status);const bytes=await res.arrayBuffer();const hash=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes)),b=>b.toString(16).padStart(2,'0')).join('');if(hash!==item.sha256)throw Error('Model integrity check failed. Reload after deployment.');return JSON.parse(new TextDecoder().decode(bytes));})();cache.set(item.id,p);try{return await p;}catch(e){if(cache.get(item.id)===p)cache.delete(item.id);throw e;}}
function draw(){if(!current)return;const g=current.methods[method];if(!g)return;mesh.geometry.dispose();lines.geometry.dispose();mesh.geometry=new THREE.BufferGeometry();mesh.geometry.setAttribute('position',new THREE.Float32BufferAttribute(g.positions,3));mesh.geometry.computeVertexNormals();const colors=[],normals=mesh.geometry.getAttribute('normal');for(let t=0;t<g.positions.length/9;t++){const c=g.roof_mask[t]?new THREE.Color(current.collection==='training-reference'?'#7c9db8':'#cfab70'):new THREE.Color('#c7d1ce');for(let k=0;k<3;k++){const shade=.75+.25*Math.abs(normals.getZ(t*3+k));colors.push(c.r*shade,c.g*shade,c.b*shade);}}mesh.geometry.setAttribute('color',new THREE.Float32BufferAttribute(colors,3));if($('#model-roof-only').checked){const ids=[];g.roof_mask.forEach((roof,i)=>{if(roof)ids.push(i*3,i*3+1,i*3+2);});mesh.geometry.setIndex(ids);}lines.geometry=new THREE.BufferGeometry();lines.geometry.setAttribute('position',new THREE.Float32BufferAttribute($('#model-roof-only').checked?(g.roof_edges||g.edges):g.edges,3));root.position.z=current.display_offset_z||0;mesh.visible=enabled&&$('#model-visible').checked;lines.visible=mesh.visible&&$('#model-edges').checked;
 const check=g.edge_check_passed===null?'Roof surfaces only':g.edge_check_passed?'Passed the experiment edge check':'Candidate failed the experiment edge check';
 $('#model-details').innerHTML='<span class="model-status '+(g.edge_check_passed===false?'failed':'')+'">'+esc(current.kind)+'</span><h3>'+esc(current.label)+'</h3><dl><div><dt data-i18n>Location</dt><dd>'+esc(current.city)+'</dd></div><div><dt>Triangles</dt><dd>'+Number(g.positions.length/9).toLocaleString()+'</dd></div><div><dt>Roof faces</dt><dd>'+g.roof_count+'</dd></div><div><dt>'+(current.collection==='training-reference'?'Max roof above ground':'Model vertical extent')+'</dt><dd>'+(current.collection==='training-reference'?Math.max(...g.positions.filter((_,i)=>i%3===2)):Math.max(...g.positions.filter((_,i)=>i%3===2))-Math.min(...g.positions.filter((_,i)=>i%3===2))).toFixed(1)+' m</dd></div><div><dt data-i18n>Observation</dt><dd>'+esc(current.provenance.ahn_year||current.provenance.observation_year||'See source')+'</dd></div></dl><p class="model-check '+(g.edge_check_passed===false?'failed':'')+'">'+check+'</p><p>'+esc(current.notes)+'</p><p class="model-credit">'+esc(manifest.collections.find(c=>c.id===current.collection).attribution)+'</p>';
 $('#model-map-caption').hidden=!enabled;$('#model-map-kind').textContent=current.kind;$('#model-map-name').textContent=current.label+' · '+current.city;$('#map-place-name').textContent=current.city;map.setFilter('model-selected-outline',['==',['get','model_id'],mesh.visible?current.id:'']);map.triggerRepaint();api.saveView();document.dispatchEvent(new CustomEvent('portal-models-changed'));
}
function fit(){if(!current)return;api.setViewMode(true,false);map.fitBounds(current.bounds,{padding:{left:70,right:70,top:140,bottom:120},maxZoom:19.7,pitch:55,bearing:-25,duration:0});}
async function select(id,nextMethod,fitView=true){if(!initialized&&!await init())return;const item=manifest.models.find(m=>m.id===id);if(!item)return;const request=++token;message('Loading model…');try{const [d,three]=await Promise.all([getModel(item),loadThree()]);if(request!==token)return;THREE=three;prepareRenderer();current=d;collection=d.collection;method=d.methods[nextMethod]?nextMethod:Object.keys(d.methods)[0];enabled=true;$('#model-visible').checked=true;api.clearSelection();PortalLayers.clearExternalSelection();$('#welcome-card').hidden=true;options();$('#model-building').value=id;$('#model-method').innerHTML=Object.entries(d.methods).map(([id,g])=>'<option value="'+id+'">'+esc(g.name)+'</option>').join('');$('#model-method').value=method;draw();if(fitView)fit();$('#status-message').textContent=d.kind+' · '+d.label;message('');}catch(e){
  if(request!==token)return;
  if(current){collection=current.collection;options();$('#model-building').value=current.id;$('#model-method').value=method;}
  message(e.message,true);
 }}
async function open(id){if(!initialized&&!await init())return;PortalSidebar.open('models');if($('#research-model-controls'))$('#research-model-controls').open=true;const target=id||current?.id||manifest.models.find(m=>m.collection===collection)?.id;await select(target,method);}
function hide(){enabled=false;token++;if(mesh)mesh.visible=false;if(lines)lines.visible=false;$('#model-map-caption').hidden=true;if(map){if(map.getLayer('model-selected-outline'))map.setFilter('model-selected-outline',['==',['get','model_id'],'']);map.triggerRepaint();api.saveView();document.dispatchEvent(new CustomEvent('portal-models-changed'));}}
function setVisible(value){
 if(!current||!mesh)return false;
 if(value){enabled=true;if(!map.getLayer(layer.id)&&!pendingGraphics)prepareRenderer();}
 $('#model-visible').checked=!!value;draw();return true;
}
function writeShare(q){if(enabled&&current){q.set('sample',current.id);q.set('method',method);if($('#model-roof-only').checked)q.set('roof','1');if(!$('#model-edges').checked)q.set('edges','0');if(!$('#model-visible').checked)q.set('model_visible','0');}}
function identify(e){if(!enabled||!map.getLayer('model-hit'))return false;const hits=map.queryRenderedFeatures(e.point,{layers:['model-hit']});if(!hits.length)return false;select(hits[0].properties.model_id,method,false);return true;}
function save(name,data,type){const u=URL.createObjectURL(new Blob([data],{type})),a=document.createElement('a');a.href=u;a.download=name;a.click();setTimeout(()=>URL.revokeObjectURL(u),1000);}
function download(kind){if(!current)return;const g=current.methods[method],name=current.label.replace(/[^a-z0-9_-]/gi,'_')+'-'+method;if(kind==='json'){save(name+'.json',JSON.stringify({...current,methods:{[method]:g}}),'application/json');return;}let obj='# '+current.kind+' · '+current.id+'\n# '+g.name+'\n# Local east/north/up metres at '+current.anchor.join(', ')+'\n# Display vertical offset '+(current.display_offset_z||0)+' m. This is research geometry, not certified roof accuracy.\n# '+manifest.collections.find(c=>c.id===current.collection).attribution+'\n';for(let i=0;i<g.positions.length;i+=3)obj+='v '+g.positions[i]+' '+g.positions[i+1]+' '+(g.positions[i+2]+(current.display_offset_z||0))+'\n';for(let t=0;t<g.positions.length/9;t++)if(!$('#model-roof-only').checked||g.roof_mask[t])obj+='f '+(t*3+1)+' '+(t*3+2)+' '+(t*3+3)+'\n';save(name+'.obj',obj,'text/plain');}
function exportPackage(){
 if(!current)throw Error('Choose a model first.');const g=current.methods[method],collectionInfo=manifest.collections.find(c=>c.id===current.collection),indices=[];for(let t=0;t<g.positions.length/9;t++)if(!$('#model-roof-only').checked||g.roof_mask[t])indices.push(t*3,t*3+1,t*3+2);
 const geometry=PortalLocalModelCore.placedOBJ([{name:current.id,positions:g.positions,indices}],{altitude:current.display_offset_z||0});
 const metadata={format:'US Buildings research model location 2',id:current.id,name:current.label,role:current.kind,collection:current.collection,method,nameOfMethod:g.name,source:current.source,sourceUrl:collectionInfo.url,attribution:collectionInfo.attribution,anchorWGS84:current.anchor,geometryBaked:true,objCoordinates:{axes:['east','north','up'],units:'metres',originWGS84:current.anchor,originElevationMetres:0,displayOffsetIncluded:current.display_offset_z||0,nativeGISCRS:false},roofOnly:$('#model-roof-only').checked,triangles:geometry.triangles,accuracyVerified:g.accuracy_verified===true,edgeCheckPassed:g.edge_check_passed,provenance:current.provenance,notes:current.notes,createdAt:new Date().toISOString()};
 const name=current.id+'-'+method,readme='Research roof model exported from US Buildings.\n'+name+'.obj uses local east/north/up metres at the geographic origin in location.json; the displayed vertical offset is included. OBJ itself does not define a GIS CRS.\n'+current.kind+'. '+current.notes+'\nSource: '+collectionInfo.attribution+'\n';return {name:name+'.zip',archive:PortalLocalModelCore.zipFiles([{name:name+'.obj',data:geometry.text},{name:'location.json',data:JSON.stringify(metadata,null,2)},{name:'README.txt',data:readme}]),metadata,obj:geometry.text};
}
function init(){
 if(initialized)return Promise.resolve(true);
 if(!window.portal?.ready)return Promise.resolve(false);
 if(!initializing)initializing=loadCatalog().finally(()=>{initializing=null;});
 return initializing;
}
async function loadCatalog(){api=portal;map=api.map;try{const r=await fetch('./data/models/manifest.json');if(!r.ok)throw Error('Model index returned HTTP '+r.status);const catalog=await r.json();if(!Array.isArray(catalog.models)||!Array.isArray(catalog.collections))throw Error('Invalid model catalog');manifest=catalog;const features=manifest.models.map(m=>({type:'Feature',properties:{model_id:m.id,kind:m.kind},geometry:m.footprint}));map.addSource('model-index',{type:'geojson',data:{type:'FeatureCollection',features}});map.addLayer({id:'model-hit',type:'fill',source:'model-index',paint:{'fill-color':'#af8d54','fill-opacity':0}});map.addLayer({id:'model-selected-outline',type:'line',source:'model-index',filter:['==',['get','model_id'],''],paint:{'line-color':'#b78942','line-width':2}});initialized=true;options();
 const packageButton=document.createElement('button');packageButton.id='download-model-package';packageButton.setAttribute('data-i18n','');packageButton.textContent='Model + location';$('.model-downloads').prepend(packageButton);packageButton.onclick=()=>{try{const result=exportPackage();save(result.name,result.archive,'application/zip');}catch(e){message(e.message,true);}};
 $('#model-collection').onchange=()=>{collection=$('#model-collection').value;options();select(manifest.models.find(m=>m.collection===collection).id);};$('#model-building').onchange=e=>select(e.target.value,method);$('#model-method').onchange=e=>{method=e.target.value;draw();};['#model-edges','#model-roof-only'].forEach(s=>$(s).onchange=draw);$('#model-visible').onchange=e=>setVisible(e.target.checked);$('#model-fit').onclick=fit;$('#model-view-map').onclick=async()=>{const selected=$('#model-building').value;if(current?.id!==selected||!enabled||!$('#model-visible').checked)await select(selected,method);else fit();if(innerWidth<=700&&enabled&&current?.id===selected)PortalSidebar.close();};$('#close-model-view').onclick=hide;
 function step(direction){const rows=manifest.models.filter(m=>m.collection===collection),i=rows.findIndex(m=>m.id===current?.id);select(rows[(i+direction+rows.length)%rows.length].id,method);}$('#model-previous').onclick=()=>step(-1);$('#model-next').onclick=()=>step(1);$('#download-model-obj').onclick=()=>download('obj');$('#download-model-json').onclick=()=>download('json');
 const q=new URLSearchParams(api.initialHash.slice(1));if(q.has('sample')){$('#model-roof-only').checked=q.get('roof')==='1';$('#model-edges').checked=q.get('edges')!=='0';$('#tab-models').click();await select(q.get('sample'),q.get('method'),!q.has('v'));if(q.get('model_visible')==='0'){$('#model-visible').checked=false;draw();}}
 return true;
 }catch(error){message(window.PortalI18n?.t('The model catalog could not load. Check your connection and try again.')||'The model catalog could not load. Check your connection and try again.',true);return false;}}
document.addEventListener('portal-ready',init);
document.addEventListener('click',event=>{
 if(initialized)return;
 if(event.target.closest('#model-view-map'))void open();
 else if(event.target.closest('#research-model-controls summary,[data-tab="models"],[data-open-models]'))void init();
});
document.addEventListener('click',e=>{const c=e.target.closest('[data-model-collection]');if(c&&manifest){$('#data-dialog').close();collection=c.dataset.modelCollection;open(manifest.models.find(m=>m.collection===collection)?.id);}else if(e.target.closest('[data-model-id]'))open(e.target.closest('[data-model-id]').dataset.modelId);});
window.PortalModels={ensureReady:init,captureGraphics,restoreGraphics,clearCache(options={}){cache.clear();if(options.reset){hide();current=null;method=null;pendingGraphics=null;if(map?.getLayer(layer.id))map.removeLayer(layer.id);else disposeScene();$('#model-details').innerHTML='<p data-i18n>Select a sample to load its 3D geometry.</p>';$('#model-building').value='';$('#model-method').innerHTML='';}},open,hide,setVisible,writeShare,identify,get manifest(){return manifest;},get current(){return current;},get method(){return method;},get enabled(){return enabled;},get visible(){return enabled&&!!$('#model-visible')?.checked;},get ready(){return initialized;},get renderCount(){return renderCount;},get triangles(){return (mesh?.geometry.getAttribute('position')?.count||0)/3;},select,exportPackage};init();
