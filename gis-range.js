/* Shared area selector: current view, official administrative boundary, projected
   bbox/polygon input, loaded layer extent or polygon mask. */
(function(root){
 'use strict';
 const nativePreview=l=>(!!l?.cfg?.nativeSource||l?.data?.provenance?.geometryQuality==='bounded-native-preview')&&!root.PortalNativeResults?.live(l);
 const base='https://tigerweb.geo.census.gov/arcgis/rest/services/TIGERweb/State_County/MapServer/',cache=new Map(),esc=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
 async function request(layer,params,signal){
  const u=new URL(base+layer+'/query');u.search=new URLSearchParams({f:'geojson',outFields:'GEOID,STATE,NAME,STUSAB',outSR:'4326',...params});
  const response=await fetch(u,{credentials:'omit',signal:AbortSignal.any([...(signal?[signal]:[]),AbortSignal.timeout(30000)])});if(!response.ok)throw Error('Administrative boundary service returned HTTP '+response.status+'.');
  const reader=response.body.getReader(),parts=[];let size=0;while(true){const v=await reader.read();if(v.done)break;size+=v.value.byteLength;if(size>12*1024*1024){await reader.cancel();throw Error('This boundary is too large. Import a smaller regional boundary.');}parts.push(v.value);}
  const data=JSON.parse(await new Blob(parts).text());if(data.error)throw Error(data.error.message||'The boundary query failed.');return data;
 }
 async function list(kind,state,signal){
  if(kind==='county'&&!/^\d{2}$/.test(state))throw Error('Choose a state first.');const key=kind+'|'+(state||'');if(cache.has(key))return cache.get(key);
  const data=await request(kind==='state'?0:1,{where:kind==='state'?'1=1':"STATE='"+state+"'",returnGeometry:'false',outFields:kind==='state'?'GEOID,STATE,NAME,STUSAB':'GEOID,STATE,NAME',orderByFields:'NAME',resultRecordCount:'2000'},signal);
  if(data.exceededTransferLimit)throw Error('The boundary list arrived incomplete. Try again.');const rows=(data.features||[]).map(f=>f.properties).filter(p=>new RegExp(kind==='state'?'^\\d{2}$':'^\\d{5}$').test(p.GEOID));cache.set(key,rows);return rows;
 }
 async function administrative(kind,id,signal){
  if(!new RegExp(kind==='state'?'^\\d{2}$':'^\\d{5}$').test(id))throw Error('Choose an administrative area.');
  const d=await request(kind==='state'?0:1,{where:"GEOID='"+id+"'",returnGeometry:'true',outFields:'GEOID,STATE,NAME'},signal);
  if(d.features?.length!==1||d.exceededTransferLimit)throw Error('The administrative boundary arrived incomplete.');
  const mask=root.PortalGISCore.validateMask(d.features[0]);return value(mask,d.features[0].properties.NAME,{kind,geoid:id,provider:'U.S. Census Bureau TIGERweb',url:base,licenses:['U.S. Census Bureau geographic data'],crs:'EPSG:4326',retrievedAt:new Date().toISOString()});
 }
 function value(mask,label,meta={}){return {mask,label,bounds:root.turf.bbox(mask),meta:{...meta,label,geometry:root.PortalGISCore.clone(mask.geometry)}};}
 function envelope(r){
  if(!r?.mask)throw Error('Choose a saved study area first.');
  const {areaId,revision,limited,license,licenses}=r.meta||{};
  return value(root.turf.bboxPolygon(root.turf.bbox(r.mask)),r.label+' · '+(root.PortalI18n?.t('Bounding box')||'Bounding box'),{kind:'area-extent',crs:'EPSG:4326',sourceAreaId:areaId,sourceRevision:revision,limited,license,licenses});
 }
 function mount(container,{initial='view'}={}){
  container.innerHTML='<div class="gis-range-fields"><label><span data-i18n>Area source</span><select data-range-kind><option value="view" data-i18n>Current map view</option><option value="saved" data-i18n>Saved study area</option><option value="selected-extent" data-i18n>Selected records extent</option><option value="state" data-i18n>U.S. state</option><option value="county" data-i18n>U.S. county</option><option value="box" data-i18n>Bounding box in working CRS</option><option value="boundary" data-i18n>Polygon boundary in working CRS</option><option value="extent" data-i18n>Layer extent</option><option value="mask" data-i18n>Polygon layer boundary</option><option value="drawn" data-i18n>Last map box</option></select></label><div data-range-admin hidden><label><span data-i18n>State</span><select data-range-state><option value="" data-i18n>Choose a state</option></select></label><label data-range-county-wrap hidden><span data-i18n>County</span><select data-range-county></select></label><a href="https://tigerweb.geo.census.gov/tigerwebmain/TIGERweb_restmapservice.html" target="_blank" rel="noopener">U.S. Census Bureau · TIGERweb ↗</a></div><div data-range-box hidden><label><span data-i18n>xmin, ymin, xmax, ymax</span><input data-range-coordinates placeholder="-77.08, 38.90, -77.06, 38.92"></label><button type="button" data-range-use-view data-i18n>Use current view coordinates</button></div><div data-range-boundary hidden><label><span data-i18n>Polygon GeoJSON or x,y pairs, one per line</span><textarea data-range-text rows="4" spellcheck="false"></textarea></label><label><span data-i18n>Open a boundary GeoJSON</span><input data-range-file type="file" accept=".json,.geojson,application/geo+json"></label></div><label data-range-layer-wrap hidden><span data-i18n>Reference layer</span><select data-range-layer></select></label><p data-range-crs class="gis-note"></p><p data-range-status class="gis-note" role="status" data-i18n-system></p></div>';
  const $=s=>container.querySelector(s),kind=$('[data-range-kind]');let revision=0;
  const standalone=!container.hasAttribute('data-dw-range');
  if(standalone)kind.parentElement.insertAdjacentHTML('afterend','<div data-range-study-wrap hidden><label><span data-i18n>Study area</span><select data-range-study></select></label><label><span data-i18n>Boundary mode</span><select data-range-method><option value="exact" data-i18n>Exact boundary</option><option value="box" data-i18n>Bounding box</option></select></label></div>');
  function studyChoices(k){
   if(!standalone)return;
   $('[data-range-study-wrap]').hidden=k!=='saved';
   if(k!=='saved')return;
   const select=$('[data-range-study]'),rows=root.PortalDataWorkspace?.areas()||[],id=select.value||root.PortalDataWorkspace?.area()?.id;
   select.replaceChildren(...rows.map(a=>new Option(a.cfg.name,a.id)));
   if(rows.some(a=>a.id===id))select.value=id;
  }
  kind.value=initial;let workingCRS=root.PortalCRS.get(),pendingFile=null;
  const fileInput=$('[data-range-file]'),textInput=$('[data-range-text]'),boxInput=$('[data-range-coordinates]'),status=$('[data-range-status]');
  const stateInput=$('[data-range-state]'),countyInput=$('[data-range-county]');
  function clearCoordinates(){
   pendingFile=null;fileInput.value='';textInput.value='';boxInput.value='';
  }
  function reset(){
   clearCoordinates();
   stateInput.value='';countyInput.innerHTML='';$('[data-range-layer]').value='';
   status.textContent='';kind.value=initial;
   update();
  }
  $('[data-range-use-view]').onclick=()=>{const b=root.portal.map.getBounds(),points=[[b.getWest(),b.getSouth()],[b.getEast(),b.getSouth()],[b.getEast(),b.getNorth()],[b.getWest(),b.getNorth()]].map(p=>root.PortalCRS.fromWGS84(p,workingCRS));boxInput.value=[Math.min(...points.map(p=>p[0])),Math.min(...points.map(p=>p[1])),Math.max(...points.map(p=>p[0])),Math.max(...points.map(p=>p[1]))].join(', ');boxInput.dispatchEvent(new Event('input',{bubbles:true}));};
  async function update(){if(workingCRS!==root.PortalCRS.get()){workingCRS=root.PortalCRS.get();clearCoordinates();status.textContent='Working CRS changed. Re-enter boundary coordinates.';}const own=++revision,k=kind.value;studyChoices(k);$('[data-range-admin]').hidden=!['state','county'].includes(k);$('[data-range-county-wrap]').hidden=k!=='county';$('[data-range-box]').hidden=k!=='box';$('[data-range-boundary]').hidden=k!=='boundary';$('[data-range-layer-wrap]').hidden=!['extent','mask'].includes(k);$('[data-range-crs]').textContent=['box','boundary'].includes(k)?root.PortalCRS.label(root.PortalCRS.get())+' · x / y':'';
   const choices=Array.from(root.PortalLayers.layers.values()).filter(l=>k==='mask'?root.PortalAnalysisData.capabilities(l).wholeLayer&&l.data?.features?.length&&l.data.features.every(f=>['Polygon','MultiPolygon'].includes(f.geometry?.type)):l.bounds);
   const old=$('[data-range-layer]').value;$('[data-range-layer]').innerHTML=choices.map(l=>'<option value="'+esc(l.id)+'" '+(nativePreview(l)?'disabled':'')+'>'+esc(l.cfg.name)+(nativePreview(l)?' · '+esc(root.PortalI18n?.t('Preview extent unavailable')||'Preview extent unavailable'):'')+'</option>').join('');if(old)$('[data-range-layer]').value=old;
   if(['state','county'].includes(k)&&!$('[data-range-state]').dataset.loaded){$('[data-range-status]').textContent='Loading administrative areas…';try{const rows=await list('state');if(own!==revision)return;$('[data-range-state]').innerHTML='<option value="" data-i18n>Choose a state</option>'+rows.map(p=>'<option value="'+p.GEOID+'">'+esc(p.NAME)+'</option>').join('');$('[data-range-state]').dataset.loaded='1';$('[data-range-status]').textContent='';}catch(e){if(own===revision)$('[data-range-status]').textContent=e.message;}}
  }
  stateInput.onchange=async()=>{
   if(kind.value!=='county')return;
   const state=stateInput.value,own=++revision;
   countyInput.innerHTML='';
   if(!state){status.textContent='';return;}
   status.textContent='Loading administrative areas…';
   try{
    const rows=await list('county',state);
    if(own!==revision)return;
    const prompt=rows.length===1?'':'<option value="" data-i18n>Choose a county</option>';
    countyInput.innerHTML=prompt+rows.map(p=>'<option value="'+p.GEOID+'">'+esc(p.NAME)+'</option>').join('');
    status.textContent='';
   }catch(e){if(own===revision)status.textContent=e.message;}
  };
  textInput.oninput=()=>{
   if(pendingFile||fileInput.value){pendingFile=null;fileInput.value='';}
   status.textContent='';
  };
  fileInput.onchange=async()=>{
   const file=fileInput.files[0];
   pendingFile=null;textInput.value='';status.textContent='';
   if(!file)return;
   if(file.size>12*1024*1024){status.textContent='Choose a smaller boundary file.';fileInput.value='';return;}
   pendingFile=file;status.textContent='Reading boundary file…';
   try{
    const text=await file.text();
    if(pendingFile!==file)return;
    pendingFile=null;textInput.value=text;status.textContent='';
    fileInput.dispatchEvent(new Event('input',{bubbles:true}));
   }catch(e){
    if(pendingFile!==file)return;
    pendingFile=null;fileInput.value='';
    status.textContent='The boundary file could not be read. Choose another file.';
   }
  };
  kind.onchange=()=>{
   if(pendingFile){pendingFile=null;fileInput.value='';}
   status.textContent='';
   update();if(kind.value==='county'&&stateInput.value)stateInput.onchange();
  };
  update();
  async function resolve(signal){const k=kind.value,crs=workingCRS,G=root.PortalGISCore;
   if(k==='saved'){
    if(!standalone)return root.PortalDataWorkspace.range();
    const a=root.PortalDataWorkspace.areas().find(l=>l.id===$('[data-range-study]').value);
    if(!a)throw Error('Choose a saved study area first.');
    const r=root.PortalGISCore.clone(a.data.provenance.workspaceArea.range);
    return $('[data-range-method]').value==='box'?envelope(r):r;
   }
   if(k==='selected-extent'){const l=root.PortalLayers.active;if(nativePreview(l))throw Error('A bounded native preview cannot define the full result extent. Choose a saved study area.');if(l?.cfg.nativeSource){const b=root.PortalNativeResults.selection(l)?.bounds;if(!b)throw Error('Select original records first.');return value(root.turf.bboxPolygon(b),l.cfg.name+' · selected extent',{kind:k,crs:'EPSG:4326'});}const fs=root.PortalGISSelection.features(l);if(!fs.length)throw Error('Select original records first.');return value(root.turf.bboxPolygon(root.turf.bbox(root.turf.featureCollection(fs))),l.cfg.name+' · selected extent',{kind:k,crs:'EPSG:4326'});}
   if(k==='state'||k==='county'){
    const selected=k==='state'?stateInput:countyInput,id=selected.value,own=revision;
    const result=await administrative(k,id,signal);
    if(own!==revision||selected.value!==id||kind.value!==k)throw new DOMException('Cancelled.','AbortError');
    return result;
   }
   if(k==='view'){const b=root.portal.map.getBounds();return value(root.turf.bboxPolygon([b.getWest(),b.getSouth(),b.getEast(),b.getNorth()]),'Current map view',{kind:k,crs:'EPSG:4326'});}
   if(k==='drawn'){if(!root.PortalGISSelection?.lastBox)throw Error('Draw a selection box on the map first.');return value(root.PortalGISSelection.lastBox,'Last map box',{kind:k,crs:'EPSG:4326'});}
   if(k==='box'){const raw=$('[data-range-coordinates]').value.split(/[\s,]+/).filter(Boolean).map(Number);return value(G.box(raw,crs),'Bounding box',{kind:k,crs,coordinates:raw});}
   if(k==='boundary'){
    if(pendingFile)throw Error('Wait for the boundary file to finish loading.');
    return value(G.boundary(textInput.value,crs),'Input boundary',{kind:k,crs});
   }
   const l=root.PortalLayers.layers.get($('[data-range-layer]').value);if(!l)throw Error('Choose a reference layer.');if(nativePreview(l))throw Error('A bounded native preview cannot define the full result extent. Choose a saved study area.');
   if(k==='mask'&&l.cfg.nativeSource)throw Error('Use a saved boundary layer as a mask; native previews are display-only.');if(k==='extent'){const box=l.cfg.nativeSource?l.nativeMap.bounds:!l.renderTiled&&l.cfg.analysisMode!=='on-demand'&&l.data?.features?.length?root.turf.bbox(l.data):l.bounds?.flat();if(!box)throw Error('This layer has no known extent.');return value(root.turf.bboxPolygon(box),l.cfg.name+' · extent',{kind:k,layer:l.cfg.name,crs:'EPSG:4326'});}
   const originals=l.data.features;if(!originals.length||originals.length>100)throw Error('Choose a mask with up to 100 polygons.');const mask=originals.length===1?originals[0]:root.turf.union(root.turf.featureCollection(originals));return value(G.validateMask(mask),l.cfg.name,{kind:k,layer:l.cfg.name,crs:'EPSG:4326',licenses:[l.cfg.license,...(l.data.provenance?.licenses||[])].filter(Boolean),limited:!!l.viewLimited||!!l.data.provenance?.limited});
  }
  return {resolve,update,reset,setKind:k=>{kind.value=k;kind.onchange();},element:container};
 }
 root.PortalGISRange={envelope,mount,list,administrative,value,view:async()=>{const b=root.portal.map.getBounds();return value(root.turf.bboxPolygon([b.getWest(),b.getSouth(),b.getEast(),b.getNorth()]),'Current map view',{kind:'view',crs:'EPSG:4326'});}};
})(globalThis);
