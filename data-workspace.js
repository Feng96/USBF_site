/* One input contract for loading, statistics, charts, processing and data export.
   Camera extent is never an implicit analytical input. */
(function(root){
 'use strict';
 const $=s=>document.querySelector(s),esc=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c])),clone=x=>JSON.parse(JSON.stringify(x));
 const ui=(s,values)=>root.PortalI18n?.t(s,values)||s.replace(/\{(\w+)\}/g,(token,key)=>values?.[key]??token);
 const layers=()=>Array.from(root.PortalLayers?.layers.values()||[]),isArea=l=>!!l?.data?.provenance?.workspaceArea;
 const ready=l=>!!l&&!l.cfg.nativeSource&&l.cfg.type==='geojson'&&!isArea(l)&&root.PortalAnalysisData.capabilities(l).geometryAnalysis;
 const worksets=()=>layers().filter(ready),areas=()=>layers().filter(isArea);
 let panel,widget,areaId=null,worksetId=null,sourceId=null,loading=false,controller=null,intent=null,mode='all',draft=null,countsRevision=0,execution='browser',estimateKey=null,estimateController=null,areaEdit=null;
 let preparation=null,flow={},activeTab='load',panelProject=null;
 let resolving=null,drawingArea=false,temporaryArea=null;
 const pendingNative=new Map();
 // A request boundary is a snapshot. Only explicitly kept areas belong to the Project.
 const requestArea=()=>temporaryArea||area();
 function loadingRange(l){
  const info=l?.data?.provenance?.workspaceWorkset?.area||l?.data?.provenance?.scope;
  const geom=info?.geometry;
  if(!geom||!['Polygon','MultiPolygon'].includes(geom.type))return null;
  return root.PortalGISRange.value(root.turf.feature(clone(geom)),info.label||l.cfg.name,clone(info));
 }
 async function keepLoadingArea(l){
  const r=loadingRange(l);
  if(!r)throw Error('Choose a layer with a loading boundary.');
  const existing=areas().find(item=>JSON.stringify(item.data.provenance.workspaceArea.range.mask.geometry)===JSON.stringify(r.mask.geometry));
  if(existing){chooseArea(existing.id);return existing;}
  return saveArea(r,defaultAreaName(r));
 }
 let localAlternative=null,estimatedRelease=null,emptyAreaResult=null;
 const browserSizeErrors=new Set([
  'This area needs more original data than the browser can read. Use the local engine for this area.',
  'This pinned release needs a full checksum-verified shard read. Use the local engine for this area.',
  'Zoom into a neighborhood or choose a smaller study area before loading original buildings.',
  'Choose a smaller area to load original buildings.',
  'Choose a smaller original-data loading area.',
  'This view exceeds the download limit. Zoom in and retry.',
  'This GBA view exceeds the download limit. Zoom in and retry.',
  'Zoom in to load a smaller GBA view.',
  'This operation exceeds 20,000 records. Choose a smaller input.',
  'This operation exceeds the geometry budget. Choose a smaller input.'
 ]);
 function sameLocalInput(){
  const a=requestArea(),s=source(),saved=localAlternative;
  return !!saved&&s===saved.source&&a===saved.area&&a?.data===saved.areaData&&
   (root.PortalProjects?.current?.id||null)===saved.project&&JSON.stringify(s.cfg.releaseRef||null)===saved.policy;
 }
 function rememberLocalAlternative(s,a,areaData,release){
  const service=root.PortalDataSources?.runtime(s),engine=root.PortalNativeEngine?.status?.();
  if(!service?.nativeLoad||!engine||engine.supported===false||engine.connected&&!service.nativeAdapter||s!==source()||a!==requestArea()||a.data!==areaData)return;
  const sameEstimate=estimatedRelease?.source?.cfg?.id===s.cfg.id&&estimatedRelease.area===a&&estimatedRelease.areaData===areaData;
  const ref=s.cfg.releaseRef?.policy==='pinned'?s.cfg.releaseRef:release||s.analysisState?.attemptedReleaseRef||(sameEstimate?estimatedRelease.ref:null);
  localAlternative={source:s,area:a,areaData,project:root.PortalProjects?.current?.id||null,policy:JSON.stringify(s.cfg.releaseRef||null),expectedManifestSha256:ref?.manifestSha256||null};
 }
 function nativeFileOnline(layer){
  const engine=root.PortalNativeEngine?.status?.();
  return !!engine?.connected&&(engine.information?.workspace?.id||engine.information?.workspaceId)===layer.cfg.nativeSource.workspaceId;
 }
 function area(){const choices=areas();return choices.find(l=>l.id===areaId)||choices.find(l=>l.data.provenance.workspaceArea.active)||choices.at(-1)||null;}
 function range(){const a=area();if(!a)throw Error('Choose an area to filter these records.');const v=a.data.provenance.workspaceArea.range;return clone(v);}
 function current(){const choices=layers().filter(l=>(ready(l)||l.cfg.nativeSource)&&root.PortalAtlas?.contains(l.id)!==false),active=root.PortalLayers?.active;return choices.find(l=>l.id===worksetId)||choices.find(l=>l.data?.provenance?.workspaceActiveWorkset)||(choices.includes(active)?active:null)||choices.at(-1)||null;}
 function defaultMode(l){return root.PortalGISSelection?.count(l)>0?'selection':'all';}
 function setMode(value,{notify=true}={}){const next=normalize(value);if(!['all','selection','area'].includes(next))throw Error('Choose all, selected or saved-area records.');mode=next;if(notify)changed();else render();return mode;}
 function normalize(value){return value==='layer'||value==='all'?'all':value==='selection'?'selection':['area','range','study-area'].includes(value)?'area':value==='view'?'view':value;}
 function recordLabel(value){return ({all:'All workset records',selection:'Selected workset records',area:'Workset records in saved study area'})[normalize(value)]||'Choose input records';}
 function coverage(l){if(l?.cfg.nativeSource)return l.data?.provenance?.nativeJobStatus==='partial'?'Partial native result; resume failed parts in Task center':root.PortalNativeResults?.live(l)?'Complete local result; map tiles follow the view, analysis uses full records':'Full native result stays in Results; the map contains a bounded preview';const p=l?.data?.provenance||l?.cfg?.provenance||{};if(p.limited||l?.viewLimited)return 'Partial source coverage';if(p.workspaceWorkset?.coverage==='request-complete')return 'Loading request complete; provider coverage applies';return 'Loaded records; geographic completeness is not asserted';}
 function describe(l){if(l?.cfg.nativeSource)return {name:l.cfg.name,format:'GeoParquet · native',sourceFormat:l.cfg.nativeSource.format||'GeoParquet',count:l.cfg.nativeSource.recordCount||0,previewCount:l.data?.features?.length||0,coverage:coverage(l),area:l.data?.provenance?.scope?.label||'Native result file',ready:false,native:true};if(!l)return {name:'No dataset',format:'—',count:0,coverage:'No analysis workset'};const p=l.data?.provenance||{};return {name:l.cfg.name,format:ready(l)?'GeoJSON':root.PortalLayerPurpose.format(l),sourceFormat:p.workspaceWorkset?.sourceFormat||root.PortalLayerPurpose.format(l),count:l.data?.features?.length||0,coverage:coverage(l),area:p.workspaceWorkset?.area?.label||p.range?.label||'Imported or derived records',ready:ready(l)};}
 async function records(l,value='all',{signal,areaRange=null}={}){
  if(l?.cfg.nativeSource)throw Error('This is a bounded native preview. Process its full result with the local engine.');if(!ready(l))throw Error('Create a fixed analysis workset before using analytical tools.');
  if(root.PortalLayers.layers.get(l.id)!==l)throw Error('The input layer changed. Choose it again.');
  const kind=normalize(value),data=l.data;let features=data.features;
  if(kind==='selection'){features=root.PortalGISSelection.features(l);if(!features.length)throw Error('No selected records. Select buildings or choose all workset records.');}
  else if(kind==='area'){const r=areaRange||range();features=await root.PortalGISCore.filterAsync(features,r.mask,'intersects',signal);}
  else if(kind!=='all')throw Error('The map view is a display extent. Choose an area and load its records for analysis.');
  if(signal?.aborted)throw new DOMException('Cancelled.','AbortError');if(l.data!==data)throw Error('The input data changed. Choose it again.');return features;
 }
 function inputContract(l,kind,items,r){
  const data=l.data,d=describe(l),rows=kind==='selection'?new Map(data.features.map((f,i)=>[f,i])):null;
  return {version:1,worksetId:l.id,worksetName:l.cfg.name,storageFormat:d.format,sourceFormat:d.sourceFormat,sourceRelease:clone(data.provenance?.release||l.release||null),recordMode:kind,recordCount:items.length,recordRule:kind==='area'?'Whole original records intersecting the saved boundary':'Exact original source records',loadingArea:clone(data.provenance?.workspaceWorkset?.area||data.provenance?.range||null),processingArea:r?clone(r.meta):null,coverage:d.coverage,partial:!!data.provenance?.limited||!!l.viewLimited||!!r?.meta?.limited,createdAt:new Date().toISOString(),...(rows?{selectedSourceRows:items.map(f=>rows.get(f))}:{} )};
 }
 async function capture(l,{mode:chosen='all',signal,areaRange=null}={}){
  const data=l?.data,kind=normalize(chosen),r=kind==='area'?(areaRange||range()):null,items=await records(l,kind,{signal,areaRange:r});
  if(items.length>root.PortalGISCore.limits.records)throw Error('This input exceeds 20,000 records. Choose a smaller saved area or selection.');if(!items.length)throw Error('No workset records match this input scope.');
  const snapshot=await root.PortalGISCore.capture(l,{selected:items,signal});
  if(l.data!==data)throw Error('The input data changed. Choose it again.');
  const contract=inputContract(l,kind,items,r);
  snapshot.provenance={...snapshot.provenance,capturedAt:contract.createdAt,limited:!!snapshot.provenance.limited||!!r?.meta?.limited,licenses:Array.from(new Set([...(snapshot.provenance.licenses||[]),...(r?.meta?.licenses||[])])),name:l.cfg.name,scope:kind==='all'?'workset-all':kind==='selection'?'selected-original-records':'workset-area-intersection',scopeLabel:recordLabel(kind)+' · '+items.length.toLocaleString('en-US')+' records',featureCount:items.length,vertexCount:items.reduce((n,f)=>n+root.PortalAnalysisData.vertices(f.geometry),0),inputContract:contract,...(r?{processingArea:clone(r.meta)}:{})};
  return snapshot;
 }
 function layerFacts(l){if(!l)return '';if(l.cfg.nativeSource){const d=describe(l);return '<div class="layer-scope-facts"><b>'+d.count.toLocaleString('en-US')+'</b> '+esc(ui('full result records'))+' · '+d.previewCount+' '+esc(ui('preview records'))+'<br>'+esc(d.format)+'<br>'+esc(ui(nativeFileOnline(l)?'Native engine processing':'Connect the workspace containing the full native result.'))+'</div>';} if(isArea(l))return '<div class="layer-scope-facts" data-i18n>Saved boundary · not building records</div>';if(ready(l)){const d=describe(l),origin=l.data?.provenance?.workspaceWorkset?.sourceName;return '<div class="layer-scope-facts"><b>'+d.count.toLocaleString('en-US')+'</b> <span data-i18n>fixed records</span><br>'+esc(d.sourceFormat)+' → '+esc(d.format)+'<br>'+(origin?'<span data-i18n>Original source</span>: <span data-i18n-ignore>'+esc(origin)+'</span><br>':'')+'<span data-i18n>Loading area</span>: '+esc(d.area)+'<br><span data-i18n-system>'+esc(d.coverage)+'</span></div>';}return '<div class="layer-scope-facts" data-i18n>Display scope follows the map; no fixed analytical input.</div>';}
 function tag(data,source,requested){
  const p=data.provenance||(data.provenance={}),done=p.loadingCoverage,sourceFormat=source.cfg.type==='viewport'&&['usbf','gba'].includes(source.cfg.driver)?'GeoParquet':root.PortalLayerPurpose.format(source);
  p.workspaceWorkset={version:1,sourceName:source.cfg.name,sourceId:source.cfg.id||source.id,sourceFormat,storageFormat:'GeoJSON',sourceUrl:source.cfg.url||source.cfg.page||null,area:clone(requested.meta),recordRule:'Full original geometries intersecting the request boundary',coverage:p.limited?'partial':done?.completePlan&&done.completedCells===done.plannedCells?'request-complete':source.cfg.driver==='usbf'?'request-complete':'loaded-records',createdAt:new Date().toISOString()};if(source.cfg.driver==='usbf')p.coverageContract={version:1,spatialRule:'whole-geometry-intersects-v1',candidateIndex:source.usbfConnection?.manifest?.geometryIndexSha256?'verified-full-geometry-bbox':'published-file-bbox',geometryBoundsGuaranteed:source.usbfConnection?.manifest?.geometryBoundsGuaranteed===true?true:null,providerCompleteness:null,requestComplete:!p.limited};return data;
 }
 function newAreaId(){
  // randomUUID is available on HTTPS. Keep self-hosted HTTP workspaces usable too.
  if(root.crypto.randomUUID)return root.crypto.randomUUID();
  return Array.from(root.crypto.getRandomValues(new Uint8Array(16)),b=>b.toString(16).padStart(2,'0')).join('');
 }
 async function saveArea(requested,name){
  const r=clone(requested);if(!r?.mask||!r.meta)throw Error('Preview a boundary first.');r.mask=root.PortalGISCore.validateMask(r.mask);r.bounds=root.turf.bbox(r.mask);r.label=String(name||r.label||'Study area').slice(0,100);r.meta={...r.meta,label:r.label,geometry:clone(r.mask.geometry)};
  r.meta.areaId ||= newAreaId();
  if(areas().some(a=>a.data.provenance.workspaceArea.range.meta.areaId===r.meta.areaId)){r.meta.areaId=newAreaId();r.meta.revision=1;}
  if(!Number.isSafeInteger(r.meta.revision)||r.meta.revision<1)r.meta.revision=1;
  const a=await root.PortalLayers.addGeoJSON(r.label,{type:'FeatureCollection',features:[r.mask],provenance:{role:'user-drawing',featureRole:'features',spatialEligible:true,autoHeight:false,geometryQuality:'full-source',workspaceArea:{version:1,active:true,range:r}}},{allowHeight:false,dataRole:'features',color:'#cc8a32',sourceNote:'Saved study area; moving the map does not change it.'},{restore:true,opacity:.12});
  for(const other of areas())other.data.provenance.workspaceArea.active=other===a;areaId=a.id;draft=null;root.PortalLayers.refresh();changed();return a;
 }
 function chooseWorkset(id){if(root.PortalAtlas?.contains(id)===false)root.PortalAtlas.addLayer(id);const all=layers().filter(l=>ready(l)||l.cfg.nativeSource),l=all.find(l=>l.id===id);if(!l)return;worksetId=id;for(const other of all){other.data.provenance||={};other.data.provenance.workspaceActiveWorkset=other===l;}return l;}
 function chooseArea(id){const a=areas().find(l=>l.id===id);if(!a)return;if(loading&&area()?.id!==id)controller?.abort();if(preparation)preparation.error='';areaId=id;for(const other of areas())other.data.provenance.workspaceArea.active=other===a;root.PortalLayers.refresh();changed();}
 function canUseAsArea(l){return !!l&&root.PortalLayers.layers.get(l.id)===l&&!l.cfg.nativeSource&&l.cfg.type==='geojson'&&root.PortalAnalysisData.capabilities(l).wholeLayer&&root.PortalAnalysisData.capabilities(l).geometryAnalysis&&l.data?.features?.length>0&&l.data.features.length<=100&&l.data.features.every(f=>['Polygon','MultiPolygon'].includes(f.geometry?.type));}
 async function useAsArea(l){
  if(root.PortalReadOnlyMode)throw Error('This shared map is read-only.');if(!canUseAsArea(l))throw Error('Choose a fixed original polygon layer with up to 100 polygons.');if(isArea(l)){chooseArea(l.id);root.portal?.toast?.(ui('Current study area selected.'));return l;}
  const originals=l.data.features,mask=originals.length===1?clone(originals[0]):root.turf.union(root.turf.featureCollection(clone(originals)));
  const value=root.PortalGISRange.value(root.PortalGISCore.validateMask(mask),l.cfg.name+' · study area',{kind:'mask',layer:l.cfg.name,crs:'EPSG:4326',licenses:[l.cfg.license,...(l.data.provenance?.licenses||[])].filter(Boolean),limited:!!l.viewLimited||!!l.data.provenance?.limited});
  const saved=await saveArea(value,value.label);root.portal?.toast?.(ui('Study area created from original polygons.'));return saved;
 }
 const areaKind=()=>widget.element.querySelector('[data-range-kind]').value;
 const projectKey=()=>root.PortalProjects?.current?.id||null;
 function invalidateBoundary(){
  resolving?.abort();resolving=null;
  temporaryArea=null;draft=null;clearBoundaryPreview();
  emptyAreaResult=null;localAlternative=null;estimatedRelease=null;estimateKey=null;
  if(preparation)preparation.error='';
  status('');
 }
 function selectedBoundary(){
  if(areaKind()==='saved'){
   const r=area()?.data.provenance.workspaceArea.range;
   return r&&!flow.areaOnly&&$('[data-dw-extent]').value==='box'?root.PortalGISRange.envelope(r):r;
  }
  return draft;
 }
 function chooseMethod(kind){
  invalidateBoundary();
  widget.setKind(kind);
  $('[data-dw-area-name]').value='';
 }
 function useTab(name){
  if(loading)return;
  activeTab=name;
  panel.querySelector('.dw-body').scrollTop=0;
  if(name==='use')clearBoundaryPreview();
  else if(draft)showBoundary(draft);
  render();
 }
 function mapOptions(compact){
  panel.classList.toggle('dw-map-pick',compact);
  $('[data-dw-back-map]').hidden=!compact;
  if(compact){
   if(areaKind()==='view')invalidateBoundary();
   else if(selectedBoundary())showBoundary(selectedBoundary());
  }
  render();
  if(!compact)focusControl('area');
 }
 function areaEditorState(){
  if(!panel||!widget)return;
  const kind=areaKind(),saved=kind==='saved',editing=!!areaEdit;
  const selected=selectedBoundary();
  $('[data-dw-area]').hidden=!saved;
  $('[data-dw-name-field]').hidden=saved;
  $('[data-dw-keep-row]').hidden=saved||flow.areaOnly||editing||!!flow.requireArea;
  $('[data-dw-box-mode]').hidden=!saved||editing||flow.areaOnly;
  $('[data-dw-save-area]').hidden=saved||flow.areaOnly||editing;
  $('[data-dw-save-area]').textContent=ui('Keep area only');
  $('[data-dw-cancel-area-edit]').hidden=!editing;
  $('[data-dw-area-edit-note]').hidden=!editing;
  $('[data-dw-preview]').hidden=kind==='view'&&!draft;
  $('[data-dw-adjust]').hidden=kind!=='view';
  const rangeSelector=widget.element.querySelector('[data-range-kind]');
  rangeSelector.querySelector('[value=saved]').disabled=!area()||editing;
  rangeSelector.querySelector('[value=drawn]').hidden=kind!=='drawn';
  const extent=selected?.bounds|| (kind==='view'?root.portal.map.getBounds().toArray().flat():null);
  const info=$('[data-dw-area-info]');
  info.textContent=extent?extent.map(n=>Number(n).toFixed(4)).join(', ')+' · EPSG:4326':'';
 }
 function clearBoundaryPreview(){root.portal?.map?.getSource('workspace-area-preview')?.setData({type:'FeatureCollection',features:[]});}
 function cancelAreaEdit(){areaEdit=null;chooseMethod(area()?'saved':'view');areaEditorState();}
 function areaHint(){
  if(areaKind()==='saved')return selectedBoundary()?.label||ui('Choose an area');
  const value=$('[data-dw-area-name]').value.trim();
  if(value)return value;
  if(draft)return defaultAreaName(draft);
  const field=widget.element.querySelector('[data-range-kind]');
  const admin=areaKind()==='county'?'county':areaKind()==='state'?'state':null;
  const select=admin?widget.element.querySelector('[data-range-'+admin+']'):['extent','mask'].includes(areaKind())?widget.element.querySelector('[data-range-layer]'):null;
  return select?.value?select.selectedOptions[0].textContent:ui(field.selectedOptions[0]?.textContent||'Choose an area');
 }
 function defaultAreaName(r){
  // Keep geographic and imported names verbatim. Only translate built-in defaults.
  const label=['drawn-polygon','drawn-box','boundary','box'].includes(r.meta.kind)?ui(r.label):r.label;
  const used=new Set(areas().map(layer=>layer.cfg.name));
  if(r.meta.kind==='view'){
   const name=number=>ui('Map extent {number}',{number});
   let number=1;
   while(used.has(name(number)))number++;
   return name(number);
  }
  if(!used.has(label))return label;
  let n=2;
  while(used.has(label+' ('+n+')'))n++;
  return label+' ('+n+')';
 }
 async function resolveBoundary(){
  if(areaKind()==='saved'){
   const saved=range();
   return $('[data-dw-extent]').value==='box'&&!flow.areaOnly?root.PortalGISRange.envelope(saved):saved;
  }
  if(draft)return clone(draft);
  if(areaKind()==='drawn')throw Error('Draw the area again.');
  const value=await widget.resolve(resolving.signal);
  value.mask=root.PortalGISCore.validateMask(value.mask);
  return value;
 }
 async function confirmArea({preview=false,loadRecords=false}={}){
  if(resolving||loading)return;
  const request=new AbortController(),owner=projectKey(),edit=areaEdit;
  resolving=request;render();
  try{
   const r=await resolveBoundary();
   if(request.signal.aborted||resolving!==request||owner!==projectKey())return;
   if(preview){
    if(areaKind()!=='saved')draft=clone(r);
    mapOptions(true);
    root.PortalLayers.fitFeatureBounds(r.bounds||root.turf.bbox(r.mask));
    return;
   }
   const saved=areaKind()==='saved';
   const boundsOnly=saved&&$('[data-dw-extent]').value==='box';
   if(loadRecords&&!flow.areaOnly&&!edit&&(boundsOnly||!saved&&!flow.requireArea&&!$('[data-dw-keep]').checked)){
    const name=!saved&&$('[data-dw-area-name]').value.trim()|| (saved?r.label:defaultAreaName(r));
    const frozen=clone(r);frozen.label=name;
    frozen.meta={...frozen.meta,label:name,geometry:clone(frozen.mask.geometry)};
    const previous=temporaryArea?.data.provenance.workspaceArea.range;
    if(!previous||previous.label!==name||JSON.stringify(previous.meta)!==JSON.stringify(frozen.meta)){
     temporaryArea={data:{provenance:{workspaceArea:{range:frozen}}},cfg:{name}};
    }
    panel.classList.remove('dw-map-pick');clearBoundaryPreview();
    resolving=null;status('');
    await load();
    return;
   }
   temporaryArea=null;
   let selected=area();
   if(areaKind()!=='saved'){
    const name=$('[data-dw-area-name]').value.trim();
    const duplicate=!edit&&areas().find(l=>(!name||l.cfg.name===name)&&JSON.stringify(l.data.provenance.workspaceArea.range.mask.geometry)===JSON.stringify(r.mask.geometry)&&l.data.provenance.workspaceArea.range.meta.kind===r.meta.kind);
    if(duplicate){chooseArea(duplicate.id);selected=duplicate;}
    else if(edit)selected=updateArea(r,name,edit);
    else selected=await saveArea(r,name||defaultAreaName(r));
   }
   if(owner!==projectKey()||area()!==selected||panel.hidden||(!edit&&request.signal.aborted))return;
   widget.setKind('saved');temporaryArea=null;draft=null;clearBoundaryPreview();
   panel.classList.remove('dw-map-pick');$('[data-dw-back-map]').hidden=true;
   if(edit){hide();root.portal.toast?.(ui('Study area updated. Existing worksets retain their loading boundary; saved-area operations use the updated boundary.'));return;}
   if(flow.areaOnly){const onArea=flow.onArea;hide();onArea?.(selected);return;}
   resolving=null;status('');render();
   if(loadRecords)await load();
   else focusPreparation();
  }catch(error){
   if(error.name!=='AbortError'&&owner===projectKey()&&!panel.hidden)status(error.message,true);
  }finally{
   if(resolving===request)resolving=null;
   render();
  }
 }
 function editArea(l){
  if(root.PortalReadOnlyMode)throw Error('This shared map is read-only.');if(!isArea(l)||root.PortalLayers.layers.get(l.id)!==l)throw Error('Choose a saved study area.');
  open({areaOnly:true,focus:'area'});areaEdit={layer:l,data:l.data,projectId:root.PortalProjects?.current?.id||null};draft=clone(l.data.provenance.workspaceArea.range);widget.setKind('boundary');
  const input=widget.element.querySelector('[data-range-text]');input.value=JSON.stringify(root.PortalCRS.transformGeoJSON(draft.mask,'EPSG:4326',root.PortalCRS.get()));$('[data-dw-area-name]').value=l.cfg.name;render();showBoundary(draft);status('Edit the boundary, then update this study area. Loaded worksets keep their original loading boundary.');
  const body=panel.querySelector('.dw-body'),editor=$('[data-dw-area-editor]');body.scrollTop=Math.max(0,editor.offsetTop-body.offsetTop);input.focus({preventScroll:true});return l;
 }
 function updateArea(requested,name,edit){
  const l=edit?.layer;if(!edit||areaEdit!==edit||root.PortalLayers.layers.get(l.id)!==l||l.data!==edit.data||(root.PortalProjects?.current?.id||null)!==edit.projectId)throw Error('The study area changed. Reopen its editor before updating it.');
  const r=clone(requested);r.mask=root.PortalGISCore.validateMask(r.mask);r.bounds=root.turf.bbox(r.mask);r.label=String(name||l.cfg.name).slice(0,100);r.mask.properties={...clone(l.data.features[0].properties||{}),...(r.mask.properties||{})};r.meta={...r.meta,label:r.label,geometry:clone(r.mask.geometry)};
  const oldMeta=l.data.provenance.workspaceArea.range.meta;
  r.meta.areaId=oldMeta.areaId||newAreaId();r.meta.revision=(Number(oldMeta.revision)||1)+1;
  const data={...clone(l.data),features:[r.mask],provenance:{...clone(l.data.provenance),workspaceArea:{version:1,active:true,range:r}}};
  if(loading&&area()===l)controller?.abort();
  l.setData(data);l.cfg.data=data;l.cfg.name=r.label;l.fields=Object.keys(r.mask.properties||{});l.bounds=[[r.bounds[0],r.bounds[1]],[r.bounds[2],r.bounds[3]]];if(root.PortalLayers.focus?.layerId===l.id)root.PortalLayers.clearExternalSelection();cancelAreaEdit();chooseArea(l.id);return l;
 }
 function changed(){render();document.dispatchEvent(new CustomEvent('portal-data-context-changed'));}
 function source(){if(!sourceId)return null;return sourceId.startsWith('catalog:')?layers().find(l=>l.cfg.id===sourceId.slice(8))||{cfg:root.PortalLayers.catalog.find(c=>c.id===sourceId.slice(8))}:root.PortalLayers.layers.get(sourceId);}
 function sourceOptions(){const all=layers().filter(l=>!isArea(l)&&root.PortalDataSources?.describe(l).originalAvailable),catalog=root.PortalLayers.catalog.filter(c=>(root.PortalDataSources?PortalDataSources.describe({cfg:c}).originalAvailable:['usbf','gba','arcgis','nyc'].includes(c.driver))&&!all.some(l=>l.cfg.id===c.id));return [...all.map(l=>[l.id,l.cfg.name]),...catalog.map(c=>['catalog:'+c.id,c.name])];}
 function fill(el,choices,value){el.innerHTML=choices.map(([id,name])=>'<option value="'+esc(id)+'">'+esc(id?name:ui(name))+'</option>').join('');if(choices.some(([id])=>id===value))el.value=value;}
 function status(text,error=false){if(panel){$('[data-dw-status]').textContent=text;$('[data-dw-status]').classList.toggle('dw-error',error);}}
 function loadingIssue(s,a,canLoad){
  if(loading)return {reason:'Loading original records…',repair:null};
  if(!s?.cfg)return {reason:'Choose a data connection before loading records.',repair:'source',label:'Choose data source'};
  if(areaKind()==='saved'&&!a)return {reason:'Choose an area',repair:'area',label:'Choose another area'};
  if(!canLoad)return {reason:'This connection has no original-data loader. Choose another source or import an original file.',repair:'source',label:'Choose original data'};
  if(execution==='native'){
   const engine=root.PortalNativeEngine?.status(),workspace=engine?.information?.workspace?.id||engine?.information?.workspaceId;
   if(engine?.supported===false){
    if(root.PortalDataSources?.describe(s).browserLoad)return {reason:'Switch to the browser to load records on this device.',repair:'browser',label:'Use this browser'};
    return {reason:'Open this Project on a desktop computer to load records from this source.',repair:'source',label:'Choose another data source'};
   }
   if(engine?.connected&&root.PortalDataSources?.runtime(s).nativeAdapter===false)return {reason:'Update the local engine to load original records from this provider.',repair:'engine',label:'Local engine settings'};
   if(!engine?.connected)return {reason:'Connect the local engine before preparing this loading task.',repair:'engine',label:'Connect local engine'};
   if(s.cfg.nativeSource&&workspace!==s.cfg.nativeSource.workspaceId)return {reason:'Connect the workspace containing the full native result.',repair:'engine',label:'Connect local engine'};
  }
  return null;
 }
 function renderRepair(issue){
  const box=$('[data-dw-load-repair]');if(!box)return;
  if(emptyAreaResult&&(emptyAreaResult.source!==source()||emptyAreaResult.area!==requestArea()||emptyAreaResult.areaData!==requestArea()?.data||execution!=='browser'))emptyAreaResult=null;
  if(localAlternative&&!sameLocalInput())localAlternative=null;
  if(!issue&&execution==='browser'&&localAlternative)issue={reason:'This area exceeds the browser limit.',repair:'local-size',label:'Use the local engine for this area'};
  if(!issue&&emptyAreaResult)issue={reason:null,repair:'area',label:'Choose another area'};
  box.hidden=!issue;if(issue)box.innerHTML=(issue.reason?'<p>'+esc(ui(issue.reason))+'</p>':'')+(issue.repair?'<button type="button" data-dw-repair="'+issue.repair+'">'+esc(ui(issue.label))+'</button>':'');
 }
 function renderHandoff(s,issue){
  const selecting=!!flow.areaOnly||!!areaEdit;
  const showRecords=activeTab==='use'&&!!current()&&!selecting;
  const onMap=panel.classList.contains('dw-map-pick');
  const locked=loading||!!resolving;
  panel.classList.toggle('dw-area-only',selecting);
  $('[data-dw-goal]').textContent=ui(flow.goalLabel||'');
  $('[data-dw-goal]').hidden=!flow.goalLabel;
  $('#dw-panel-title').textContent=ui(areaEdit?'Edit saved study area':selecting?'Choose your study area':showRecords?'Use analysis data':'Load analysis data');
  $('[data-dw-tabs]').hidden=selecting||!!flow.guided||!!preparation||!current();
  for(const tab of panel.querySelectorAll('[data-dw-tab]')){
   tab.setAttribute('aria-pressed',String((tab.dataset.dwTab==='use')===showRecords));
   tab.disabled=locked;
  }
  $('[data-dw-loader]').hidden=showRecords;
  $('[data-dw-existing-records]').hidden=!showRecords;
  $('[data-dw-submit]').hidden=showRecords;
  $('[data-dw-source-step]').hidden=selecting;
  $('[data-dw-run-step]').hidden=selecting;
  $('[data-dw-handoff-source]').textContent=selecting?'':s?.cfg.name||ui('Choose a data source');
  $('[data-dw-handoff-area]').textContent=areaHint();
  const destination=$('[data-dw-map]').value==='new'?(flow.mapName||ui('New analysis map')):ui('Current map');
  $('[data-dw-handoff-map]').textContent=selecting||flow.guided?'':' → '+destination;
  $('[data-dw-records-handoff]').hidden=showRecords;
  const next=loading?'Loading original records…':resolving?'Checking the boundary…':
   selecting?'Use this boundary to continue.':
   execution==='native'?'Review the local task before it starts.':
   'Load complete records that intersect this area. Moving the map keeps them fixed.';
  const note=$('[data-dw-handoff-next]');
  const message=ui(preparation?.error||emptyAreaResult?.text||next);
  if(note.textContent!==message)note.textContent=message;
  note.classList.toggle('dw-error',!!preparation?.error);
  const button=$('[data-dw-load]');
  button.disabled=locked||(!selecting&&!!issue);
  const action=areaEdit?'Update study area':selecting?(flow.goalLabel==='Create study area'?flow.goalLabel:'Use this area'):execution==='native'?'Review local loading task':
   areaKind()==='view'&&!draft?'Load records in this view':'Load records for this area';
  button.textContent=ui(loading?'Loading original records…':resolving?'Checking the boundary…':action);
  $('[data-dw-cancel]').hidden=!locked;
  $('[data-dw-load-repair]').hidden=selecting||locked||$('[data-dw-load-repair]').hidden;
  $('[data-dw-back-map]').hidden=!onMap;
  $('[data-dw-loader]').inert=locked;
  $('[data-dw-filter-area]').hidden=mode!=='area';
  $('[data-dw-filter-area]').textContent=area()?ui('Change area')+' · '+area().cfg.name:ui('Choose your study area');
 }
 function render(){
  if(!panel||!widget)return;
  if(preparation&&root.PortalLayers.layers.get(preparation.layer.id)!==preparation.layer){
   controller?.abort();preparation=null;
   if(!panel.hidden){hide();root.portal?.toast?.(ui('The source was removed. Choose another layer to load records.'));}
  }
  const sourceChoices=sourceOptions();
  if(sourceId?.startsWith('catalog:')){
   const linked=layers().find(l=>l.cfg.id===sourceId.slice(8));
   if(linked)sourceId=linked.id;
  }
  if(!sourceChoices.some(([id])=>id===sourceId))sourceId=sourceChoices[0]?.[0]||null;
  fill($('[data-dw-source]'),sourceChoices,sourceId);
  const a=area(),l=current(),d=describe(l),s=source();if(s?.cfg.nativeSource)execution='native';const connection=s?.cfg&&root.PortalDataSources?PortalDataSources.describe(s):null;if(connection?.nativeLoad&&!connection.browserLoad)execution='native';else if(connection?.browserLoad&&!connection.nativeLoad)execution='browser';const state=s?.cfg?root.PortalLayerPurpose.describe(s,{catalog:!s.id}):null;
  fill($('[data-dw-area]'),areas().map(l=>[l.id,l.cfg.name]),a?.id||'');fill($('[data-dw-workset]'),layers().filter(l=>ready(l)||l.cfg.nativeSource).map(l=>[l.id,l.cfg.name+(l.cfg.nativeSource?' · native':'')]),l?.id||'');
  areaEditorState();
  const format=connection?.format||state?.format;
  const preview=state?.format&&state.format!==format?state.format+' '+ui('map preview')+' → ':'';
  $('[data-dw-source-info]').textContent=format?preview+format+' · '+ui('Geometry and attributes'):'';
  $('[data-dw-workset-info]').innerHTML=l?.cfg.nativeSource?'<strong>'+d.count.toLocaleString('en-US')+'</strong> '+esc(ui('records in the native result file'))+' · '+d.previewCount+' '+esc(ui('preview records in the browser'))+'<p>'+esc(l.cfg.nativeSource.path)+'</p><p>'+esc(ui(d.coverage))+'</p>'+(!nativeFileOnline(l)?'<p>'+esc(ui('Connect the workspace containing the full native result.'))+'</p>':''):l?'<strong>'+d.count.toLocaleString('en-US')+'</strong> <span data-i18n>fixed records</span> · '+(d.sourceFormat===d.format?esc(d.format):esc(d.sourceFormat)+' → '+esc(d.format))+'<p>'+esc(d.area)+'</p><p data-i18n-system>'+esc(d.coverage)+'</p>':'<span data-i18n>Load originals for a saved area, or import a vector file.</span>';
  const remote=s?.cfg?.type==='viewport'&&['usbf','gba','arcgis','nyc'].includes(s.cfg.driver),canLoad=connection?(execution==='native'?connection.nativeLoad:connection.browserLoad):remote||ready(s)||execution==='native'&&!!s?.cfg?.nativeSource,issue=loadingIssue(s,a,canLoad);
  renderRepair(issue);renderHandoff(s,issue);
  $('[data-dw-native-handoff]').hidden=execution!=='native';
  $('[data-dw-run-step] [data-task-center]').hidden=execution!=='native';
  $('[data-dw-execution]').value=execution;
  $('[data-dw-execution] option[value=browser]').disabled=connection?!connection.browserLoad:!!s?.cfg.nativeSource;
  $('[data-dw-execution] option[value=native]').disabled=root.PortalNativeEngine?.status().supported===false||!!connection&&!connection.nativeLoad;
  $('[data-dw-engine-state]').textContent=execution==='native'?ui(connection&&root.PortalDataSources?.runtime(s).reason||'Local engine connected · plan before execution'):ui('Best for small areas. For large areas, use the local engine.');
  if(!panel.hidden&&activeTab==='load'&&!flow.areaOnly)updateEstimate(s,temporaryArea||(areaKind()==='saved'?a:null));
  $('[data-dw-no-original]').hidden=!s||canLoad;$('[data-dw-mode]').value=mode;
  const bar=$('#data-scope-bar');bar.querySelector('.dw-entry').textContent=ui(l?'Use analysis data':'Load analysis data');bar.querySelector('[data-dw-bar-area]').textContent=a?.cfg.name||ui('No saved study area');bar.querySelector('[data-dw-bar-workset]').textContent=l?d.count.toLocaleString('en-US')+' · '+l.cfg.name+(l.cfg.nativeSource?' · '+ui('Native result')+' / '+d.previewCount+' '+ui('preview records'):''):ui('No analysis workset');bar.querySelector('[data-dw-bar-mode]').textContent=l?.cfg.nativeSource?ui('Native engine processing')+' · '+ui(recordLabel(mode)):recordLabel(mode);
  for(const button of panel.querySelectorAll('[data-dw-go]')){const actionId=({stats:'statistics',download:'export'})[button.dataset.dwGo]||button.dataset.dwGo;button.dataset.layerAction=actionId;button.dataset.layerId=l?.id||'';button.dataset.layerActionOwned='workspace';const action=l&&root.PortalLayerActions?.get(l,actionId);const scopeIssue=mode==='area'&&!a?'Choose an area to filter these records.':mode==='selection'&&(!l||!root.PortalGISSelection.count(l))?'Select records or choose all records.':'';button.disabled=!!scopeIssue||(action?!action.enabled:!l);button.title=ui(scopeIssue||action?.reason||'');let explanation=button.nextElementSibling;if(!explanation?.matches('[data-dw-action-reason]')){explanation=document.createElement('small');explanation.dataset.dwActionReason='';explanation.className='dw-action-reason';button.after(explanation);}explanation.textContent=button.disabled?ui(scopeIssue||action?.reason||'Choose an analysis workset.'):'';explanation.hidden=!button.disabled;}const selectionOption=$('[data-dw-mode] option[value=selection]');selectionOption.disabled=!!l?.cfg.nativeSource&&!root.PortalNativeResults?.supported(l);
  root.PortalTaskGuides?.renderCoverage?.(l,$('[data-dw-coverage]'));root.PortalOperationContext?.refresh();if(panel.hidden)return;previewCount();
 }
 async function updateEstimate(s,a){
  if(!panel)return;if(!s?.cfg||!a){estimateController?.abort();estimateKey=null;$('[data-dw-estimate]').textContent='An estimate is available once the area is fixed.';return;}const r=a.data.provenance.workspaceArea.range,key=JSON.stringify([execution,s.cfg.id||s.id,s.cfg.releaseRef||s.release||null,s.displayRelease?.updated,s.analysisRelease?.updated,r.mask.geometry]);if(key===estimateKey)return;estimateKey=key;estimateController?.abort();estimateController=new AbortController();const own=estimateKey,signal=estimateController.signal,el=$('[data-dw-estimate]');el.textContent=execution==='native'&&root.PortalDataSources?.describe(s).kind==='provider'&&s.cfg.driver!=='usbf'?'Local task planning reads source metadata before execution.':'Source estimate unavailable; actual counts are recorded by the task.';
  if(s.cfg.driver==='usbf'&&root.PortalReleases?.sourcesForBounds){
   el.textContent=ui('Reading source metadata…');
   try{
    const value=await PortalReleases.sourcesForBounds(s,r.bounds,{signal});
    if(signal.aborted||own!==estimateKey)return;
    const e=value.estimate,original=value.source?.updated,preview=s.displayRelease?.updated;
    estimatedRelease={source:s,area:a,areaData:a.data,ref:value.ref};
    const dates=original?'<p><span data-i18n>Analysis records published</span> '+esc(original.slice(0,10))+(preview&&preview!==original?' · <span data-i18n>Map preview published</span> '+esc(preview.slice(0,10)):'')+'</p>':'';
    if(e.files===0){el.innerHTML='<span data-i18n>No published USBF files overlap this study area.</span>'+dates;return;}
    el.innerHTML=e.files+' <span data-i18n>source parts</span> · '+(e.sourceRows==null?'—':Number(e.sourceRows).toLocaleString('en-US'))+' <span data-i18n>source records</span> · '+(e.sourceBytes==null?'—':Math.ceil(e.sourceBytes/1048576))+' MiB. <span data-i18n>Upper bounds before spatial filtering.</span>'+dates;
   }catch(e){
    if(signal.aborted||e.name==='AbortError'||own!==estimateKey)return;
    el.textContent=ui(e.message)+' ';
    const retry=document.createElement('button');retry.type='button';retry.setAttribute('data-i18n','');retry.textContent='Retry';
    retry.addEventListener('click',()=>{if(own===estimateKey){estimateKey=null;updateEstimate(s,a);}});
    el.append(retry);
   }
  }
 }
 function detailedNativeCount(l){if(mode==='selection')return root.PortalNativeResults.count(l).toLocaleString('en-US')+' '+ui('selected records')+' / '+Number(l.cfg.nativeSource.recordCount||0).toLocaleString('en-US')+' '+ui('full result records');return Number(l.cfg.nativeSource.recordCount||0).toLocaleString('en-US')+' '+ui('full result records')+' / '+(l.data?.features?.length||0)+' '+ui('preview records');}
 async function previewCount(){const own=++countsRevision,l=current(),el=$('[data-dw-count]');if(!l){el.textContent=ui('No analysis workset');return;}try{if(root.PortalOperationContext){el.textContent=ui('Counting input records…');const value=await root.PortalOperationContext.describe({layerId:l.id,mode});if(own===countsRevision)el.textContent=(value.recordCount===null?ui('Not counted yet'):value.recordCount.toLocaleString('en-US'))+' '+ui('input records')+' · '+ui(value.reason||value.coverage);return;}if(l.cfg.nativeSource){el.textContent=ui('Native engine processing')+' · '+detailedNativeCount(l);return;}const items=await records(l,mode);if(own===countsRevision)el.textContent=items.length.toLocaleString('en-US')+' '+ui('input records')+' · '+ui(coverage(l));}catch(e){if(own===countsRevision)el.textContent=ui(e.message);}}
 async function load(){
  if(loading)return;
  const requestedArea=requestArea(),a=clone(requestedArea.data.provenance.workspaceArea.range),areaData=requestedArea.data,handoff=preparation,runIn=execution;
  const session=flow,project=projectKey();
  session.newMap=$('[data-dw-map]').value==='new';
  session.originMap=root.PortalAtlas?.current()?.id;
  session.savedArea=temporaryArea?null:requestedArea.id;
  const handoffChanged=()=>session!==flow||panel.hidden||project!==projectKey()||requestedArea!==requestArea()||requestedArea.data!==areaData;
  let s=source();
  if(!s?.cfg)throw Error('Choose a source connection.');
  if(handoff&&handoff.layer!==s)throw Error('The source was removed. Choose another layer to load records.');
  if(handoff)handoff.error='';
  if(runIn==='browser'){localAlternative=null;emptyAreaResult=null;}
  loading=true;controller=new AbortController();render();
  try{
   if(!s.id)s=await root.PortalLayers.add(s.cfg,{restore:true,throwOnError:true});
   if(!s)throw Error('The data source could not be opened.');
   if(controller.signal.aborted||handoffChanged())return;
   sourceId=s.id;
   if(runIn==='browser'&&s.analysisState)delete s.analysisState.attemptedReleaseRef;
   if(runIn==='native'){
    const expectedManifestSha256=sameLocalInput()?localAlternative.expectedManifestSha256:null;
    await root.PortalTasks.planNativeLoad(s,a,{signal:controller.signal,expectedManifestSha256,onStarted:row=>{
     if(project===projectKey()&&session===flow){
      pendingNative.set(row.nativeId,{flow:session,destination:{newMap:session.newMap,mapName:session.mapName,savedArea:session.savedArea,originMap:session.originMap},workspace:row.workspaceId,project});
     }
    }});
    localAlternative=null;
    status('Native plan ready. Start the task in Task center, then choose Add to analysis layers when it finishes.');
    return;
   }
   status('Loading original records for this area…');
   const result=await root.PortalAnalysisLayers.load(s,{range:a,signal:controller.signal,openTable:false,onRead:bytes=>{
    if(!handoffChanged()&&!controller?.signal.aborted)status(ui('Reading original records… {amount} MiB received',{amount:Math.floor(bytes/1048576)}));
   }});
   if(!result){
    if(handoffChanged())return;
    const message=root.PortalAnalysisLayers.message(s);
    if(!message?.empty)throw Error(message?.text||'The loading request did not create a workset.');
    if(s===source()&&requestedArea===requestArea()&&requestedArea.data===areaData){
     emptyAreaResult={source:s,area:requestedArea,areaData,text:message.text};
     if(message.empty.coverage?.browserLimitReached)rememberLocalAlternative(s,requestedArea,areaData,message.empty.release?.releaseRef);
     status('');
    }
    return;
   }
   if(handoffChanged())return;
   const coverage=result.data?.provenance?.loadingCoverage;
   if(coverage&&(coverage.browserLimitReached||coverage.completePlan===false||coverage.completedCells<coverage.plannedCells))rememberLocalAlternative(s,requestedArea,areaData,result.data.provenance.release?.releaseRef);
   if(session.newMap)await root.PortalAtlas?.acceptResult(result,session);
   chooseWorkset(result.id);mode='all';
   if(session.onLoaded?.(result)){preparation=null;hide();return;}
   if(['stats','download','chart'].includes(intent)){
    preparation=null;
    await launch(intent);return;
   }
   if(handoff){
    preparation=null;hide();
    root.PortalInventory?.openTable(result.id,{scope:'loaded'});
    root.PortalLayers.revealLayer?.(result.id);
    const count=result.data.features.length.toLocaleString();
    const message=result.data.provenance?.limited||result.viewLimited?'Table opened with {count} records. Coverage is partial.':'Table opened with {count} records from the chosen area.';
    root.portal?.toast?.(ui(message,{count}));
   }else{
    activeTab='use';panel.querySelector('.dw-body').scrollTop=0;
    root.PortalLayers.revealLayer?.(result.id);
    if(localAlternative)root.portal.toast?.(ui('Partial source coverage'));
    status('');
   }
  }catch(error){
   if(handoffChanged())return;
   if(runIn==='browser'&&browserSizeErrors.has(error.message))rememberLocalAlternative(s,requestedArea,areaData);
   if(error.code==='ORIGINAL_RELEASE_CHANGED'){localAlternative=null;estimateKey=null;}
   if(handoff)handoff.error=error.message;
   else throw error;
  }finally{loading=false;controller=null;changed();}
 }
 function setDraft(r){
  ensure();drawingArea=false;invalidateBoundary();
  draft=clone(r);widget.setKind('drawn');activeTab='load';
  if(!areaEdit)$('[data-dw-area-name]').value='';
  panel.hidden=false;panel.classList.remove('dw-map-pick');
  document.dispatchEvent(new CustomEvent('portal-data-workspace-open'));
  showBoundary(draft);render();focusPreparation();
 }
 function showBoundary(r){const m=root.portal.map,id='workspace-area-preview';if(!m.getSource(id)){m.addSource(id,{type:'geojson',data:r.mask});m.addLayer({id:id+'-line',type:'line',source:id,paint:{'line-color':'#cc8a32','line-width':3,'line-dasharray':[3,2]}});}else m.getSource(id).setData(r.mask);}
 function hide(){if(!panel||panel.hidden)return;panel.hidden=true;resolving?.abort();controller?.abort();clearBoundaryPreview();document.dispatchEvent(new CustomEvent('portal-data-workspace-close'));}
 async function nativeScope(l,value='all',{signal}={}){
  if(signal?.aborted)throw new DOMException('Cancelled.','AbortError');
  const ref=l.cfg.nativeSource,engine=root.PortalNativeEngine.status().information,workspace=engine?.workspace?.id||engine?.workspaceId;if(!workspace||ref.workspaceId!==workspace)throw Error('Connect the workspace containing the full native result.');const checked=await root.PortalNativeEngine.fileInfo(ref);if(signal?.aborted)throw new DOMException('Cancelled.','AbortError');if(!checked.available)throw Error(checked.reason);const kind=normalize(value);if(kind==='all')return {selectionId:null,count:ref.recordCount,label:ui(recordLabel(kind))};
  if(!root.PortalNativeResults?.supported(l))throw Error('Update and pair the local engine to select complete result records.');
  if(kind==='selection'){const selected=root.PortalNativeResults.selection(l);if(!selected?.count)throw Error('Select records in the complete native result first.');return {...selected,label:ui(recordLabel(kind))};}
  if(kind==='area'){const saved=range(),selected=await root.PortalNativeEngine.selectResult(l.cfg.nativeSource.jobId,{mode:'replace',scope:{geometry:clone(saved.mask.geometry),crs:'EPSG:4326'}},{signal});return {...selected,label:saved.label};}
  throw Error('The map view is a display extent. Choose an area and load its records for analysis.');
 }
 async function launch(action){const l=current();if(!l)return;root.PortalLayers.selectLayer(l.id);hide();if(root.PortalLayerActions&&['table','stats','chart','processing','download','compare'].includes(action))return root.PortalLayerActions.run(({stats:'statistics',download:'export'})[action]||action,l.id,{mode,operation:'extract-mask'});if(action==='compare')return root.PortalSourceComparison.open({layer:l,mode});if(l.cfg.nativeSource){if(action==='table'){const scope=await nativeScope(l,mode);return root.PortalTasks.openNativeTable(l,{selectedOnly:false,fixedSelectionId:scope.selectionId,fixedScopeLabel:scope.label});}if(action==='stats')return root.PortalTaskGuides.open('count',{layerId:l.id,mode});if(action==='processing')return root.PortalGIS.open('extract-mask');if(action==='download'){const scope=await nativeScope(l,mode);return root.PortalNativeEngine.download(l.cfg.nativeSource.jobId,'parquet',scope.selectionId?{selectionId:scope.selectionId}:{});}if(action==='map')return root.PortalComposer.open('map');if(action==='chart')return root.PortalAnalysis.open('chart',{layerId:l.id,scope:mode});throw Error('Choose a supported operation for this workset.');}if(action==='stats'||action==='chart')root.PortalAnalysis.open(action,{layerId:l.id,scope:mode==='all'?'layer':mode,auto:false});else if(action==='processing'){root.PortalGIS.open('extract-mask');root.PortalGIS.setInputMode?.(mode);}else if(action==='table'){try{const snapshot=await capture(l,{mode}),items=await records(l,mode);root.PortalInventory.openTable(l.id,{scope:'loaded',records:items,contract:snapshot.provenance.inputContract});}catch(e){open();status(e.message,true);}}else if(action==='download'){root.PortalComposer.open('download');const select=$('#composer-data-scope');if(select){select.value=mode==='all'?'layer':mode;select.dispatchEvent(new Event('change'));}}else if(action==='map')root.PortalComposer.open('map');}
 function ensure(){
  if(panel||!root.portal?.ready)return;panel=document.createElement('aside');panel.id='data-workspace-panel';panel.className='data-workspace-panel';panel.hidden=true;panel.setAttribute('aria-label','Data and scope');panel.setAttribute('data-i18n-aria-label','');panel.innerHTML=`<header>
  <div><small data-dw-goal hidden></small><h2 id="dw-panel-title" data-i18n-system></h2></div>
  <button type="button" data-dw-close aria-label="Close" data-i18n-aria-label>×</button>
</header>
<div class="dw-tabs" data-dw-tabs hidden>
  <button data-dw-tab="load" data-i18n>Load records</button>
  <button data-dw-tab="use" data-i18n>Use loaded data</button>
</div>
<div class="dw-body">
 <div data-dw-loader>
  <section data-dw-source-step>
   <h3><span class="dw-step">1</span><label for="dw-source" data-i18n>Choose a data source</label></h3>
   <select data-dw-source id="dw-source"></select>
   <div data-dw-source-info class="dw-facts"></div>
   <p data-dw-no-original hidden data-i18n>No original-data adapter is available for this connection. Import a regional original file or choose another source.</p>
  </section>
  <section data-dw-area-step>
   <h3><span class="dw-step">2</span><span data-i18n>Choose your study area</span></h3>
   <div data-dw-area-editor>
    <div data-dw-range></div>
    <select data-dw-area aria-label="Saved study area" data-i18n-aria-label></select>
    <label data-dw-box-mode hidden><span data-i18n>Boundary mode</span><select data-dw-extent><option value="exact" data-i18n>Exact boundary</option><option value="box" data-i18n>Bounding box</option></select></label>
    <p data-dw-area-info class="dw-facts"></p>
    <div class="dw-actions dw-drawing">
     <button type="button" data-dw-adjust data-i18n>Adjust map</button>
     <button type="button" data-dw-draw="box" data-i18n>Draw a rectangle</button>
     <button type="button" data-dw-draw="polygon" data-i18n>Draw a polygon</button>
    </div>
    <label data-dw-keep-row class="dw-keep"><input type="checkbox" data-dw-keep><span data-i18n>Also save this boundary in Study Areas</span></label>
    <label data-dw-name-field><span data-i18n>Area name (optional)</span><input data-dw-area-name maxlength="100"></label>
    <div class="dw-actions dw-secondary">
     <button data-dw-preview data-i18n>Preview boundary</button>
     <button data-dw-save-area data-i18n-system></button>
     <button type="button" data-dw-cancel-area-edit hidden data-i18n>Cancel boundary edit</button>
    </div>
    <p class="dw-hint" data-dw-area-edit-note hidden data-i18n>Updating this boundary does not reload or change existing analysis records.</p>
   </div>
  </section>
  <section data-dw-run-step>
   <h3><span class="dw-step">3</span><label for="dw-execution" data-i18n>Load original records</label></h3>
   <label data-dw-destination><span data-i18n>Show results in</span><select data-dw-map><option value="current" data-i18n>Current map</option><option value="new" data-i18n>New analysis map</option></select></label>
   <select id="dw-execution" data-dw-execution>
    <option value="browser" data-i18n>Browser · this computer</option>
    <option value="native" data-i18n>Local engine · this computer</option>
   </select>
   <p data-dw-engine-state class="dw-facts" data-i18n-system></p>
   <p class="dw-hint" data-dw-native-handoff hidden data-i18n>Review the task, then start it. When it finishes, choose Add to analysis layers.</p>
   <button type="button" data-task-center data-i18n>Task center</button>
   <details class="dw-advanced">
    <summary data-i18n>Source estimate and loading limits</summary>
    <p data-dw-estimate class="dw-estimate" data-i18n-system></p>
    <p class="dw-hint" data-i18n>Browser loading limits: 20,000 records, 64 parts and 96 MiB. Spatial overlays: up to 1,500 input records.</p>
    <p class="dw-hint" data-i18n>USBF can read up to 12,000 records per request. An indexed file can use up to 64 MiB in batches. Other requests allow 32 MiB.</p>
   </details>
  </section>
 </div>
 <div data-dw-existing-records>
  <section>
   <h3><label for="dw-workset" data-i18n>Analysis layer</label></h3>
   <select data-dw-workset id="dw-workset"></select>
   <div data-dw-workset-info class="dw-facts"></div>
   <details class="dw-coverage-details"><summary data-i18n>Coverage details</summary><div data-dw-coverage></div></details>
  </section>
  <section>
   <h3 id="dw-record-mode-title" data-i18n>Records to use</h3>
   <select data-dw-mode aria-labelledby="dw-record-mode-title">
    <option value="all" data-i18n>All loaded records</option>
    <option value="selection" data-i18n>Selected records only</option>
    <option value="area" data-i18n>Intersecting a study area</option>
   </select>
   <button type="button" data-dw-filter-area hidden></button>
   <p data-dw-count class="dw-input-count" data-i18n-system></p>
   <p class="dw-hint" data-i18n>Moving the map keeps these records fixed.</p>
   <div class="dw-actions dw-tools">
    <button data-dw-go="table" data-i18n>Attribute table</button>
    <button data-dw-go="stats" data-i18n>Statistics</button>
    <button data-dw-go="download" data-i18n>Download data</button>
    <button data-dw-go="chart" data-i18n>Charts</button>
    <button data-dw-go="processing" data-i18n>Geoprocessing</button>
    <button data-dw-go="compare" data-i18n>Compare sources</button>
   </div>
  </section>
 </div>
</div>
<footer data-dw-submit>
 <button data-dw-back-map hidden data-i18n>Back to area options</button>
 <div class="dw-records-handoff" data-dw-records-handoff>
  <div class="dw-handoff-context"><span data-dw-handoff-source data-i18n-ignore></span><span aria-hidden="true"> → </span><strong data-dw-handoff-area data-i18n-ignore></strong><span data-dw-handoff-map data-i18n-ignore></span></div>
  <p data-dw-handoff-next aria-live="polite"></p>
 </div>
 <p data-dw-status role="status" data-i18n-system></p>
 <div class="dw-load-repair" data-dw-load-repair hidden role="status"></div>
 <div class="dw-submit-actions">
  <button class="dw-primary" data-dw-load data-i18n-system></button>
  <button data-dw-cancel hidden data-i18n>Cancel</button>
 </div>
</footer>
`;document.body.append(panel);
  const bar=document.createElement('div');bar.id='data-scope-bar';bar.innerHTML='<button data-data-workspace class="dw-entry" data-i18n-system>Load analysis data</button><div data-operation-bar id="scope-brief-summary"></div><button type="button" class="scope-brief-toggle" aria-controls="scope-brief-summary" aria-expanded="false" title="Analysis input details" aria-label="Analysis input details"><span aria-hidden="true">⌄</span></button><span class="dw-legacy-context" hidden><small data-i18n>STUDY AREA</small><b data-dw-bar-area></b></span><span class="dw-legacy-context" hidden><small data-i18n>ANALYSIS WORKSET</small><b data-dw-bar-workset></b></span><span class="dw-legacy-context" hidden><small data-i18n>RECORD SCOPE</small><b data-dw-bar-mode data-i18n-system></b></span>';document.querySelector('.ribbon').after(bar);
  const briefToggle=bar.querySelector('.scope-brief-toggle');
  briefToggle.addEventListener('click',()=>{
   briefToggle.setAttribute('aria-expanded',String(bar.classList.toggle('scope-expanded')));
  });
  const position=()=>{document.documentElement.style.setProperty('--scope-panel-top',Math.round(bar.getBoundingClientRect().bottom)+'px');root.portal.map.resize();};new ResizeObserver(position).observe(bar);window.addEventListener('resize',position);position();
  panelProject=projectKey();
  widget=root.PortalGISRange.mount($('[data-dw-range]'));
  const drawn=widget.element.querySelector('option[value=drawn]');
  drawn.textContent='Drawn boundary';drawn.disabled=true;drawn.hidden=true;
  $('[data-dw-execution]').onchange=e=>{execution=e.target.value;if(preparation)preparation.error='';status('');render();};
  document.addEventListener('portal-native-engine-changed',render);
  $('[data-dw-close]').onclick=hide;
  $('[data-dw-source]').onchange=e=>{
   preparation=null;sourceId=e.target.value;execution='browser';localAlternative=null;emptyAreaResult=null;
   status('');render();
  };
  $('[data-dw-extent]').onchange=()=>{invalidateBoundary();render();};
  $('[data-dw-map]').onchange=render;
  $('[data-dw-keep]').onchange=()=>{invalidateRetry();render();};
  function invalidateRetry(){localAlternative=null;emptyAreaResult=null;temporaryArea=null;}
  $('[data-dw-area]').onchange=e=>{invalidateBoundary();chooseArea(e.target.value);};
  $('[data-dw-workset]').onchange=e=>{
   const l=chooseWorkset(e.target.value);
   if(l){root.PortalLayers.selectLayer(l.id);mode=defaultMode(l);}
   changed();
  };
  $('[data-dw-mode]').onchange=e=>{mode=e.target.value;changed();if(mode==='area'&&!area())chooseFilter();};
  function chooseFilter(){
   const layer=current();
   open({areaOnly:true,focus:'area',onArea:()=>{open({layer,focus:'records'});setMode('area');}});
  }
  $('[data-dw-filter-area]').onclick=chooseFilter;
  panel.querySelectorAll('[data-dw-tab]').forEach(tab=>tab.onclick=()=>useTab(tab.dataset.dwTab));
  $('[data-dw-adjust]').onclick=()=>mapOptions(true);
  $('[data-dw-back-map]').onclick=()=>mapOptions(false);
  $('[data-dw-area-name]').oninput=()=>{$('[data-dw-handoff-area]').textContent=areaHint();};
  $('[data-dw-preview]').onclick=()=>confirmArea({preview:true});
  $('[data-dw-save-area]').onclick=()=>confirmArea();
  $('[data-dw-load]').onclick=()=>confirmArea({loadRecords:true});
  $('[data-dw-cancel-area-edit]').onclick=()=>{cancelAreaEdit();hide();};
  $('[data-dw-cancel]').onclick=()=>{resolving?.abort();controller?.abort();};
  function boundaryChanged(event){
   invalidateBoundary();
   if(event.target.matches('[data-range-kind]')&&!areaEdit)$('[data-dw-area-name]').value='';
   render();
  }
  $('[data-dw-range]').addEventListener('change',boundaryChanged);
  $('[data-dw-range]').addEventListener('input',boundaryChanged);
  root.portal.map.on('moveend',()=>{
   if(!panel.hidden&&areaKind()==='view'&&!draft){
    if(!loading&&temporaryArea&&activeTab==='load'){invalidateRetry();status('');render();}
    areaEditorState();
   }
  });
  panel.querySelectorAll('[data-dw-go]').forEach(b=>b.onclick=async()=>{
   try{await launch(b.dataset.dwGo);}catch(error){root.portal.toast?.(ui(error.message));}
  });
  panel.querySelectorAll('[data-dw-draw]').forEach(b=>b.onclick=()=>{
   drawingArea=true;hide();root.PortalGISSelection.start('area-'+b.dataset.dwDraw);
  });
  panel.addEventListener('click',event=>{const button=event.target.closest('[data-dw-repair]');if(!button)return;const action=button.dataset.dwRepair;if(action==='local-size'){
   if(!sameLocalInput())return;
   if(temporaryArea&&areaKind()!=='saved'){
    const retry=temporaryArea,alternative=localAlternative;
    widget.setKind('drawn');temporaryArea=retry;localAlternative=alternative;
    draft=clone(retry.data.provenance.workspaceArea.range);
   }
   execution='native';if(preparation)preparation.error='';
   status('Review the local loading task for the same study area.');render();
   if(!root.PortalNativeEngine?.status?.().connected)root.PortalDeviceSettings?.open('engine');
   else $('[data-dw-load]')?.focus();
  }else if(action==='area'){chooseMethod('view');render();focusControl('area');}else if(action==='engine')root.PortalDeviceSettings?.open('engine');else if(action==='browser'){execution='browser';render();focusPreparation();}else if(preparation&&action==='source')focusControl('source');else root.PortalLayers.open('catalog');});
  document.addEventListener('portal-layers-changed',render);document.addEventListener('portal-bulk-selection-changed',()=>{if(!panel.hidden)previewCount();});render();
 }
 function focusControl(name){
  const selector={area:'[data-dw-range] [data-range-kind]',source:'[data-dw-source]',execution:'[data-dw-execution]',records:'[data-dw-mode]'}[name];
  if(!selector)return;
  const target=panel.querySelector(selector);
  target?.scrollIntoView({block:'nearest'});target?.focus({preventScroll:true});
 }
 function focusPreparation(){
  const target=$('[data-dw-load]').disabled?$('[data-dw-load-repair] button'):$('[data-dw-load]');
  target?.focus({preventScroll:true});
 }
 function resetProject(){
  if(projectKey()===panelProject)return;
  panelProject=projectKey();controller?.abort();pendingNative.clear();
  drawingArea=false;areaEdit=null;areaId=null;worksetId=null;sourceId=null;mode='all';
  preparation=null;flow={};activeTab='load';
  if(panel){hide();invalidateBoundary();widget.reset();$('[data-dw-area-name]').value='';}
 }
 function open(options={}){
  ensure();if(!panel)return;
  resetProject();
  if(options.prepareRecords&&(!options.layer||root.PortalLayers.layers.get(options.layer.id)!==options.layer))throw Error('The source was removed. Choose another layer to load records.');
  if(loading){
   panel.hidden=false;
   root.PortalInterface?.revealPanel('dataWorkspace');
   return;
  }
  flow={...options};areaEdit=null;drawingArea=false;
  $('[data-dw-map]').value=options.newMap?'new':'current';
  $('[data-dw-destination]').hidden=!root.PortalAtlas||!!options.guided;
  $('[data-dw-keep]').checked=!!options.requireArea;
  $('[data-dw-extent]').value='exact';
  preparation=options.prepareRecords?{layer:options.layer,error:''}:null;
  for(const id of ['analysis-data-options','analysis-workspace','gis-processing-dialog','map-composer-dialog']){
   const d=$('#'+id);if(d?.open)d.close();
  }
  const target=options.layer;
  if(isArea(target))chooseArea(target.id);
  const existing=ready(target)||target?.cfg.nativeSource;
  if(existing)chooseWorkset(target.id);
  const fresh=options.focus==='source'||options.focus==='area'||options.guided||options.range||options.sourceId||options.areaOnly;
  activeTab=!fresh&&((target&&existing)||(!target&&current())||options.focus==='records')?'use':'load';
  const active=root.PortalLayers.active;
  if(options.sourceId)sourceId=options.sourceId;
  else if(target&&!isArea(target))sourceId=target.id;
  else if(active&&!ready(active)&&!active.cfg.nativeSource&&root.PortalDataSources?.describe(active).originalAvailable)sourceId=active.id;
  else if(!sourceId||fresh||!root.PortalDataSources?.describe(source()).originalAvailable)sourceId='catalog:usbf-live';
  intent=options.intent||null;
  execution=options.execution||'browser';
  chooseMethod(options.rangeKind||(area()?'saved':'view'));
  panel.classList.remove('dw-map-pick');
  root.PortalInterface?.revealPanel('dataWorkspace');
  panel.hidden=false;
  document.dispatchEvent(new CustomEvent('portal-data-workspace-open'));
  panel.querySelector('.dw-body').scrollTop=0;
  if(options.range)setDraft(options.range);
  render();
  if(options.focus)focusControl(options.focus);
  else if(preparation&&area())focusPreparation();
 }
 document.addEventListener('portal-native-result-added',async event=>{
  const detail=event.detail,job=pendingNative.get(detail.jobId);
  if(!job||job.project!==projectKey()||detail.workspaceId!==job.workspace)return;
  pendingNative.delete(detail.jobId);
  const result=root.PortalLayers.layers.get(detail.layerId);
  if(!result)return;
  if(job.destination.newMap&&!loading)await root.PortalAtlas?.acceptResult(result,job.destination);
  if(job.flow!==flow)return;
  if(job.flow.onLoaded?.(result)){hide();return;}
  if(!panel.hidden&&['stats','download','chart'].includes(job.flow.intent)){launch(job.flow.intent).catch(error=>root.portal.toast?.(ui(error.message)));return;}
  if(!panel.hidden){preparation=null;useTab('use');}
 });
 document.addEventListener('portal-area-draw-cancel',()=>{
  if(!drawingArea||panelProject!==projectKey())return;
  drawingArea=false;panel.hidden=false;
  document.dispatchEvent(new CustomEvent('portal-data-workspace-open'));
  render();focusControl('area');
 });
 document.addEventListener('portal-project-state-changed',resetProject);
 document.addEventListener('click',e=>{if(e.target.closest('[data-data-workspace]'))open();});
 document.addEventListener('portal-ready',ensure);
 document.addEventListener('portal-language-changed',render);
 document.addEventListener('portal-crs-changed',()=>{
  if(!panel)return;
  if(['box','boundary'].includes(areaKind()))invalidateBoundary();
  widget.update();render();
 });
 document.addEventListener('keydown',e=>{
  if(e.key!=='Escape'||!panel||panel.hidden||document.querySelector('dialog[open]'))return;
  if(panel.classList.contains('dw-map-pick'))mapOptions(false);
  else hide();
 });
 root.PortalDataWorkspace={loadingRange,keepLoadingArea,canUseAsArea,useAsArea,editArea,setMode,nativeScope,ready,isArea,layerFacts,worksets,areas,area,range,current,defaultMode,recordLabel,normalize,coverage,describe,records,inputContract,capture,tag,saveArea,chooseArea,chooseWorkset,setDraft,open,hide,launch,render,get mode(){return mode;},get loading(){return loading;}};
 if(root.portal?.ready)ensure();
})(globalThis);
