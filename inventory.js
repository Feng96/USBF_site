(function(){
'use strict';const $=s=>document.querySelector(s);const esc=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const places=[['United States',-98.5,39.5,4],['Washington, DC',-77.071,38.912,16],['New York',-73.985,40.748,15],['Los Angeles',-118.244,34.052,15],['Chicago',-87.63,41.88,15],['Knoxville',-83.9207,35.9606,15],['Denver',-104.99,39.74,15],['Boston',-71.06,42.36,15],['Seattle',-122.335,47.608,15],['San Francisco',-122.419,37.775,15],['Austin',-97.743,30.267,15],['Miami',-80.192,25.762,15]];
let api,map,rows=[],filtered=[],page=0,timer,lastLayer=null,shownColumns=[],columnSignature='',boundLayerId=null,revealFocusToken=null,pendingNativeTableToken=null,pendingTableLayerId=null;const size=50,tableLimit=20000,loadedLimit=50000,states=new WeakMap(),areaCache=new WeakMap(),tableLimits=new WeakMap(),tableScopes=new WeakMap(),explicitInputs=new WeakMap();
let renderedRowsLayer=null,renderedRowsData=null,renderedRowsHTML='',fullRefreshPending=false;
const checkModeLayers=new WeakSet();
const number=v=>typeof v==='number'&&Number.isFinite(v)?v:typeof v==='string'&&/^[+-]?(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?$/i.test(v.trim())&&Number.isFinite(Number(v))?Number(v):null;
const tiled=l=>!!l.nativeMap||!!l.renderTiled||['pmtiles','vector'].includes(l.cfg.type);
const fragments=l=>tiled(l)||!!window.PortalAnalysisData?.capabilities(l).attributePreview;
const tr=s=>window.PortalI18n?.t(s)||s;
function previewKind(l){if(!l||l.cfg.nativeSource)return '';if(l.data?.provenance?.geometryQuality==='bounded-native-preview'||l.cfg.provenance?.geometryQuality==='bounded-native-preview')return 'bounded';if(fragments(l))return 'tile';return l.cfg.type==='viewport'?'live':'';}
function tableLabel(l){return window.PortalLayerActions?.get(l,'table')?.label||(previewKind(l)==='tile'?'Tile attribute preview':previewKind(l)?'Preview attributes':'Attribute table');}
const format=v=>v===null?'—':Number(v).toLocaleString('en-US',{maximumFractionDigits:1});
function key(f){const p=f.properties||{};return p.usbf_id?String(p.usbf_id):p.geohash?[p.country_iso,p.geohash,p.bf_source,p.area_in_meters].join('|'):p.doitt_id?String(p.doitt_id):p.OBJECTID?String(p.OBJECTID):p.id&&p.source?[p.source,p.id].join('|'):f.id!==undefined?JSON.stringify([f.id,f.geometry]):JSON.stringify([p,f.geometry]);}
function fixedTableLayer(){const l=boundLayerId&&PortalLayers.layers.get(boundLayerId),explicit=l&&explicitInputs.get(l);return l&&explicit&&explicit.data===l.data?l:null;}
function tableLayer(){return !$('#attribute-table')?.hidden&&(fixedTableLayer()||pendingNativeTableToken!==null&&PortalLayers.layers.get(pendingTableLayerId))||PortalLayers.active;}
function cancelTableFollow(){if(pendingNativeTableToken!==null&&PortalLayers.isFeatureFocusCurrent(pendingNativeTableToken))PortalLayers.beginFeatureFocus();pendingNativeTableToken=null;pendingTableLayerId=null;}
function focusMatches(l,a,b){if(!a||!b)return false;if(!tiled(l))return a===b;return JSON.stringify([a.id??null,a.properties,a.geometry])===JSON.stringify([b.id??null,b.properties,b.geometry]);}
function focusFor(l){const focus=PortalLayers.focus;if(!l||focus?.layerId!==l.id)return null;if(l.cfg.nativeSource)return focus.jobId===l.cfg.nativeSource.jobId?focus:null;if(!tiled(l)&&Array.isArray(l.data?.features)&&!l.data.features.includes(focus.feature))return null;return focus;}
function paintFocus(syncSelected=false){const l=tableLayer(),focus=focusFor(l);for(const tr of document.querySelectorAll('[data-table-record]')){const feature=filtered[Number(tr.dataset.tableRecord)],current=!!focus&&focusMatches(l,feature,focus.feature);if(syncSelected){const selected=!!feature&&selectedRecord(l,feature);tr.classList.toggle('selected',selected);tr.setAttribute('aria-selected',String(selected));const checkbox=tr.querySelector('[data-table-check]');if(checkbox)checkbox.checked=!!feature&&PortalGISSelection.has(l,feature);}tr.classList.toggle('inventory-row-focused',current);if(current)tr.setAttribute('aria-current','true');else tr.removeAttribute('aria-current');}}
function scrollFocused(){const tr=document.querySelector('#attribute-rows [aria-current="true"]'),scroller=$('#attribute-table .table-scroll');if(!tr||!scroller)return;const r=tr.getBoundingClientRect(),b=scroller.getBoundingClientRect(),head=$('#attribute-head')?.getBoundingClientRect().height||0;if(r.top<b.top+head+3)scroller.scrollTop+=r.top-b.top-head-3;else if(r.bottom>b.bottom-3)scroller.scrollTop+=r.bottom-b.bottom+3;}
function renderFocus(l,index){const panel=$('#table-record-focus'),focus=PortalLayers.focus,owner=focus?.layerId&&PortalLayers.layers.get(focus.layerId);if(!panel)return;if(!focus?.feature||!owner||!focusFor(owner)){panel.hidden=true;panel.innerHTML='';return;}const offPage=index>=0&&Math.floor(index/size)!==page,outside=focus.layerId!==l.id||index<0||offPage,t=key=>window.PortalI18n?.t(key)||key,allFields=Object.entries(focus.feature.properties||{}),fields=allFields.slice(0,80);panel.hidden=false;panel.innerHTML='<div><strong>'+esc(t('Focused map record'))+'</strong> <span data-i18n-ignore>'+esc(owner.cfg.name)+'</span><button type="button" data-table-focus-clear>'+esc(t('Clear focus'))+'</button></div>'+(outside?'<p>'+esc(t(offPage?'This record is outside the current table page or filters.':'This record is outside the current table input or filters.'))+'</p><details><summary>'+esc(t('Attributes'))+'</summary><div class="inventory-focus-values"><table data-i18n-ignore><tbody>'+fields.map(([key,value])=>'<tr><th>'+esc(key)+'</th><td>'+esc(textValue(value).length>1200?textValue(value).slice(0,1200)+'…':textValue(value))+'</td></tr>').join('')+'</tbody></table></div>'+(allFields.length>80?'<small>'+esc(t('Showing the first 80 fields.'))+'</small>':'')+'</details>':'')+(focus.layerId!==l.id?'<button type="button" data-table-focus-open>'+esc(t('Open feature table'))+'</button>':'');}
function onFeatureFocused(event){const focus=event.detail,l=focus?.layerId&&PortalLayers.layers.get(focus.layerId),table=$('#attribute-table');if(!table||table.hidden&&pendingNativeTableToken===null)return;if(table.hidden&&document.querySelector('#native-result-table')?.open){pendingNativeTableToken=null;pendingTableLayerId=null;return;}if(!focus?.feature&&pendingNativeTableToken!==null)cancelTableFollow();if(focus?.feature&&focus.origin!=='table'&&focus.origin!=='refresh')revealFocusToken=focus.focusToken;if(l?.cfg.nativeSource&&!window.PortalReadOnlyMode&&!fixedTableLayer()){const token=focus.focusToken;if(pendingNativeTableToken===null)pendingTableLayerId=lastLayer;pendingNativeTableToken=token;void window.PortalTasks.openNativeTable(l,{focusToken:token}).catch(error=>{if(PortalLayers.isFeatureFocusCurrent(token))api.toast(error.message);}).finally(()=>{if(pendingNativeTableToken===token){pendingNativeTableToken=null;pendingTableLayerId=null;}});return;}if(pendingNativeTableToken!==null&&l&&!l.cfg.nativeSource){cancelTableFollow();openTable(l.id,{scope:'view'});return;}if(focus?.origin==='table'||focus?.origin==='clear'){paintFocus();const target=tableLayer();if(target)renderFocus(target,filtered.findIndex(f=>focusFor(target)&&focusMatches(target,f,focusFor(target).feature)));return;}refresh();}
function selectedRecord(l,f,selection=PortalLayers.selection){if(previewKind(l))return false;return window.PortalGISSelection?.engaged(l)?PortalGISSelection.has(l,f):!!(selection&&selection.layer===l.id&&matches(selection.feature,f,l));}
function matches(a,b,l){return tiled(l)?key(a)===key(b):a===b;}
function source(f){return f.properties?.bf_source??f.properties?.source??f.properties?.geom_source??f.properties?.SOURCE??'Not provided';}
function height(f,l){const h=l?.heightField?number(f.properties?.[l.heightField]):null;return h!==null&&h>0?h:null;}
function area(f){return number(f.properties?.area_in_meters??f.properties?.area_m2);}
function building(l){
 const p=l?.data?.provenance||l?.cfg?.provenance;
 if(!l||p?.operation||l.data?.analysis?.operation||p?.role==='user-drawing'||['features','feature','derived'].includes(p?.featureRole))return false;
 if(window.PortalAnalysisData?.isBuildingLayer(l))return true;
 return tiled(l)&&(l.cfg.dataRole==='buildings'||/^vida-/.test(l.cfg.id||'')||['microsoft-usa','overture-buildings'].includes(l.cfg.id));
}
function textValue(value){return value===null||value===undefined?'—':value===''?'""':typeof value==='object'?JSON.stringify(value):String(value);}
function ownValue(feature,key){const p=feature.properties;return p&&Object.prototype.hasOwnProperty.call(p,key)?p[key]:undefined;}
function fieldsFor(l,features){return Array.from(new Set([...(tiled(l)?[]:l.fields||[]),...features.flatMap(f=>Object.keys(f.properties||{}))])).filter(k=>typeof k==='string');}
function columnsFor(l,features){
 const known=building(l),base=known?[{id:'@id',label:'Building / record ID',kind:'id'},{id:'@source',label:'Footprint source',kind:'source'},{id:'@area',label:'Area · m²',kind:'area'},{id:'@height',label:'Height · m',kind:'height'},{id:'@country',label:'Country',kind:'country'}]:[{id:'@row',label:'Record',kind:'row'}];
 const properties=fieldsFor(l,features).map(key=>({id:'field:'+key,key,label:known&&window.PortalExplorer?.fieldLabel?PortalExplorer.fieldLabel(key,l,true):key,date:window.PortalExplorer?.sourceDateField(l,key),kind:'field'})),featureID=(tiled(l)?features:l.data?.features||features).some(f=>f.id!==undefined)?[{id:'@feature-id',label:tiled(l)?'Tile feature ID':'Original feature ID',kind:'feature-id'}]:[];
 return base.map(c=>({...c,label:tr(c.label)})).concat(properties,featureID.map(c=>({...c,label:tr(c.label)})));
}
function defaultColumns(definitions,l){return definitions.slice(0,building(l)?5:7).map(c=>c.id);}
function tableState(l,definitions){
 let state=states.get(l);const known=building(l);
 if(!state||state.building!==known){state={building:known,columns:defaultColumns(definitions,l),sort:known?'@source':'@row',descending:false};states.set(l,state);}
 state.columns=state.columns.filter(id=>definitions.some(c=>c.id===id));if(!state.columns.length)state.columns=defaultColumns(definitions,l);
 if(!definitions.some(c=>c.id===state.sort)){state.sort=definitions[0].id;state.descending=false;}
 return state;
}
function valueFor(f,column,l,index){
 const p=f.properties||{};
 if(column.kind==='field')return ownValue(f,column.key);
 if(column.kind==='row')return index+1;
 if(column.kind==='feature-id')return f.id;
 if(column.kind==='id'){for(const key of ['usbf_id','building_id','id','doitt_id','OBJECTID','bin','geohash','model_id']){const value=ownValue(f,key);if(value!==null&&value!==undefined)return value;}return f.id??('Record '+(index+1));}
 if(column.kind==='source')return p.bf_source??p.source??p.geom_source??p.SOURCE;
 if(column.kind==='height')return height(f,l);
 if(column.kind==='country')return p.country_iso;
 if(column.kind==='area'){
  const supplied=area(f);if(supplied!==null)return supplied;
  if(!areaCache.has(f))areaCache.set(f,!tiled(l)&&window.PortalExplorer?.footprintArea?PortalExplorer.footprintArea(l,f):null);
  return areaCache.get(f);
 }
}
function numeric(value){
 if(typeof value==='number')return Number.isFinite(value)?{n:value,i:Number.isSafeInteger(value)?BigInt(value):null}:null;
 if(typeof value!=='string'||!/^\s*[+-]?(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?\s*$/i.test(value))return null;
 const n=Number(value);return Number.isFinite(n)?{n,i:/^[+-]?\d+$/.test(value.trim())?BigInt(value.trim()):null}:null;
}
function compareValues(a,b,descending=false){
 const missing=v=>v===null||v===undefined||typeof v==='number'&&!Number.isFinite(v),am=missing(a),bm=missing(b);if(am||bm)return am===bm?0:am?1:-1;
 const x=numeric(a),y=numeric(b);let order;
 if(x&&y)order=x.i!==null&&y.i!==null?(x.i>y.i?1:x.i<y.i?-1:0):x.n>y.n?1:x.n<y.n?-1:0;
 else if(typeof a==='boolean'&&typeof b==='boolean')order=a===b?0:a?1:-1;
 else order=textValue(a).localeCompare(textValue(b),'en',{numeric:true,sensitivity:'base'});
 return descending?-order:order;
}
function sortRecords(features,column,l,descending=false,positions=new Map(features.map((f,i)=>[f,i]))){return features.map((feature,index)=>({feature,index})).sort((a,b)=>compareValues(valueFor(a.feature,column,l,positions.get(a.feature)??a.index),valueFor(b.feature,column,l,positions.get(b.feature)??b.index),descending)||a.index-b.index).map(r=>r.feature);}
function supportsLoaded(l){return !!(l&&l.cfg.type==='geojson'&&l.cfg.analysisMode!=='on-demand'&&!fragments(l)&&!previewKind(l)&&Array.isArray(l.data?.features)&&window.PortalAnalysisData?.capabilities(l).geometryAnalysis);}
function tableMode(l){return supportsLoaded(l)&&tableScopes.get(l)==='loaded'?'loaded':'view';}
function loadedRecords(l,onlySelected=false){
 const chosen=explicitInputs.get(l),fixed=chosen&&chosen.data===l.data;
 let items=fixed?chosen.features:l.data?.features||[];
 if(onlySelected&&window.PortalGISSelection?.engaged(l)){
  items=fixed?items.filter(f=>PortalGISSelection.has(l,f)):PortalGISSelection.features(l);
 }
 tableLimits.set(l,items.length>loadedLimit);return items.slice(0,loadedLimit);
}
function selectionInTable(l){
 if(!l||!window.PortalGISSelection||!supportsLoaded(l))return [];
 const explicit=explicitInputs.get(l);
 return explicit?.data===l.data?explicit.features.filter(f=>window.PortalGISSelection.has(l,f)):window.PortalGISSelection.features(l);
}
function tableRows(l,visible){
 if(tableMode(l)!=='loaded')return visible||records(l);
 return loadedRecords(l,l===tableLayer()&&$('#selected-only').checked);
}
function metadataFor(l,selection=null){
 const p=tiled(l)?l.cfg.provenance||{}:l.data?.provenance||l.cfg.provenance||{},bounds=map?.getBounds(),isTile=fragments(l),all=!!selection||tableMode(l)==='loaded';
 const selectedOnly=!!selection||!previewKind(l)&&!!$('#selected-only')?.checked,search=selection?'':$('#table-search')?.value||'',tableFilters={selectedOnly,search,selectedRecords:previewKind(l)?0:window.PortalGISSelection?.count(l)||0};
 const recordLimit=all?loadedLimit:tableLimit,tableLimited=!selection&&!!tableLimits.get(l),sourceLimited=!!(previewKind(l)||isTile||l.viewLimited||p.limited||l.cfg.type==='viewport'&&(l.viewLoading||l.error||!l.loaded));
 const scope=previewKind(l)==='bounded'?'Visible records from a bounded native display preview':isTile?'Visible tile fragments; clipped or simplified, not unique buildings':all?'All original records loaded in this layer':l.cfg.type==='viewport'?'Live preview records from the loaded neighborhood':'Original records visible in the current map view';
 const explicit=explicitInputs.get(l),contract=selection?PortalDataWorkspace.inputContract(l,'selection',selection):explicit&&explicit.data===l.data?explicit.contract:null;return {inputContract:contract,dataset:l.cfg.name,tableMode:all?'loaded':'view',tableFilters,scope:selection?'Selected original records · '+selection.length.toLocaleString('en-US')+' records':(contract?'Explicit input · '+contract.recordMode+' · '+contract.recordCount+' records · ':'')+(selectedOnly?'Selected records · ':'')+(search?'Search-filtered table · ':'')+scope+(tableLimited?'; first '+recordLimit.toLocaleString('en-US')+(all?' loaded':' visible')+' records only; search and sorting apply to this subset':''),viewBounds:!all&&bounds?[bounds.getWest(),bounds.getSouth(),bounds.getEast(),bounds.getNorth()]:null,loadedBounds:tiled(l)?null:l.viewBounds||p.loadedView||p.requestedView||null,sourceUrl:l.cfg.sourceUrl||l.cfg.url||l.cfg.page||null,release:(tiled(l)?l.displayRelease:null)||l.release||p.release||null,dataTime:tiled(l)?null:l.viewLoadedAt||p.capturedAt||null,downloadedAt:new Date().toISOString(),licenses:Array.from(new Set([l.cfg.license,...(p.licenses||[])].filter(Boolean))),filters:{source:l.sourceFilter||'',fixedSource:l.cfg.fixedSource||'',minArea:l.minArea||0,respected:!all},limited:sourceLimited||tableLimited,sourceLimited,tableLimited,tableRecordLimit:selection?null:recordLimit,preview:!!previewKind(l),previewKind:previewKind(l)||null,geometryQuality:isTile?'clipped-or-simplified-tile-fragments':previewKind(l)==='bounded'?'bounded-native-preview':p.geometryQuality||'full-loaded-source-geometry',spatialEligible:!previewKind(l)&&!isTile&&window.PortalAnalysisData?.capabilities(l).geometryAnalysis!==false,inputScope:p.scopeLabel||p.scope||null,studyArea:p.studyArea?.name||null};
}
function tableCSV(l,features,metadata=metadataFor(l)){
 const fields=fieldsFor(l,features),entries=[['__map_table_mode',metadata.tableMode],['__map_table_filters',metadata.tableFilters],['__map_input_contract',metadata.inputContract],['__map_dataset',metadata.dataset],['__map_scope',metadata.scope],['__map_view_bounds',metadata.viewBounds],['__map_loaded_bounds',metadata.loadedBounds],['__map_source_url',metadata.sourceUrl],['__map_release',metadata.release],['__map_data_time',metadata.dataTime],['__map_downloaded_at',metadata.downloadedAt],['__map_licenses',metadata.licenses],['__map_filters',metadata.filters],['__map_partial',metadata.limited],['__map_table_partial',metadata.tableLimited],['__map_table_record_limit',metadata.tableRecordLimit],['__map_preview',metadata.preview],['__map_preview_kind',metadata.previewKind],['__map_geometry_quality',metadata.geometryQuality],['__map_spatial_eligible',metadata.spatialEligible],['__map_input_scope',metadata.inputScope],['__map_study_area',metadata.studyArea]],used=new Set(fields),extra=entries.map(([key,value])=>{while(used.has(key))key+='_';used.add(key);return [key,value];});
 let featureID=null;if(features.some(f=>f.id!==undefined)){featureID='__feature_id';while(used.has(featureID))featureID+='_';used.add(featureID);}
 let sourceRows=null;
 const contract=metadata.inputContract;
 if(Array.isArray(contract?.selectedSourceRows)){
  let key='__map_selected_source_row';while(used.has(key))key+='_';
  const summary={...contract,selectedSourceRowColumn:key};delete summary.selectedSourceRows;
  extra.find(([,value])=>value===contract)[1]=summary;
  sourceRows={key,indices:new Map(l.data.features.map((feature,index)=>[feature,index]))};
 }
 const cell=x=>{let s=x===null||x===undefined?'':typeof x==='object'?JSON.stringify(x):String(x);if(typeof x==='string'&&/^\s*[=+@\-]/.test(s))s="'"+s;return '"'+s.replace(/"/g,'""')+'"';};
 const header=fields.concat(featureID?[featureID]:[],sourceRows?[sourceRows.key]:[],extra.map(([key])=>key)),body=[header.map(cell).join(','),...features.map(f=>fields.map(k=>ownValue(f,k)).concat(featureID?[f.id]:[],sourceRows?[sourceRows.indices.get(f)]:[],extra.map(([,value])=>value)).map(cell).join(','))].join('\r\n');
 return {name:(previewKind(l)?(previewKind(l)==='tile'?'visible-tile-fragments':previewKind(l)+'-preview-attributes'):metadata.inputContract?.recordMode==='selection'?'selected-records':metadata.tableMode==='loaded'?'loaded-records':'visible-records')+'.csv',mime:'text/csv;charset=utf-8',body,fields:header,metadata};
}
function boundedRecords(l,found,resolve){const seen=new Set(),out=[];let limited=false;for(const displayed of found){const f=tiled(l)?displayed:resolve(displayed);if(!f)continue;const k=tiled(l)?JSON.stringify([f.id??null,f.properties,f.geometry]):f;if(seen.has(k))continue;seen.add(k);if(out.length===tableLimit){limited=true;break;}out.push(f);}tableLimits.set(l,limited);return {features:out,limited};}
function records(l){if(!map||!l||!l.visible||PortalLayers.isRaster(l)||l.displayMode==='coverage'){if(l)tableLimits.set(l,false);return [];}const layer=l.id+(api.view3d&&l.heightField?'-fill-extrusion':'-fill');const ids=[layer,l.id+'-circle',l.id+'-line'].filter(x=>map.getLayer(x));return boundedRecords(l,map.queryRenderedFeatures({layers:ids}),f=>PortalLayers.sourceFeature(l,f)).features;}
function createTableControls(){
 if($('#table-columns'))return;
 const modeTitle=document.createElement('strong');modeTitle.id='table-mode-title';modeTitle.setAttribute('data-i18n-system','');$('#table-layer-name').insertAdjacentElement('beforebegin',modeTitle);
 const purpose=document.createElement('p');purpose.id='table-purpose-note';purpose.className='inventory-preview-note';purpose.setAttribute('data-i18n-system','');purpose.hidden=true;$('#attribute-table .table-query').insertAdjacentElement('afterend',purpose);
 const displayNote=document.createElement('p');displayNote.id='inventory-display-filter-note';displayNote.className='inventory-display-filter-note';displayNote.setAttribute('data-i18n','');displayNote.textContent='Display filters change the map only. They do not select records or change the analysis scope.';$('#inventory-controls .filter-heading').insertAdjacentElement('afterend',displayNote);
 const focus=document.createElement('section');focus.id='table-record-focus';focus.className='inventory-record-focus';focus.hidden=true;focus.setAttribute('aria-live','polite');$('#attribute-table .table-scroll').insertAdjacentElement('beforebegin',focus);focus.onclick=event=>{if(event.target.closest('[data-table-focus-clear]'))PortalLayers.clearExternalSelection();if(event.target.closest('[data-table-focus-open]')){const layer=PortalLayers.layers.get(PortalLayers.focus?.layerId);if(layer)openTable(layer.id,{scope:'view'});}};

 const actions=document.createElement('details');actions.id='table-selection-actions';actions.className='inventory-columns';actions.hidden=true;
 actions.innerHTML='<summary><span data-i18n>Selection</span> <b data-table-selection-count></b></summary><div class="table-selection-menu"><section class="table-match-actions" data-table-matches hidden><p id="table-match-scope"></p><button type="button" data-table-match="replace" aria-describedby="table-match-scope table-match-limit"></button><button type="button" data-table-match="add" aria-describedby="table-match-scope table-match-limit"></button><small id="table-match-limit" role="status" hidden></small></section><button type="button" data-table-check-mode aria-pressed="false" data-i18n>Select by checkbox</button><button type="button" data-table-selection-action="zoom-selection" data-i18n>Zoom to selection</button><button type="button" data-table-selection-action="selected-new" data-i18n>Add selected to new layer</button><button type="button" data-table-selection-action="export-selected-geojson" data-i18n>Export selected GeoJSON</button></div>';
 $('#table-scope-note').insertAdjacentElement('beforebegin',actions);
 actions.ontoggle=()=>{if(actions.open&&actions.querySelector('[data-table-matches]').hidden)matchingActions(tableLayer());};
 actions.onclick=event=>{
  if(event.target.closest('summary')){if(!actions.open)matchingActions(tableLayer());return;}
  const match=event.target.closest('[data-table-match]');
  if(match){selectTableMatches(match.dataset.tableMatch);return;}
  if(event.target.closest('[data-table-check-mode]')){
   const layer=tableLayer();if(!supportsLoaded(layer))return;
   const enable=!checkModeLayers.has(layer);
   if(enable)checkModeLayers.add(layer);else checkModeLayers.delete(layer);
   actions.open=false;render();
   const target=enable&&$('#attribute-rows [data-table-check]')||actions.querySelector('summary');
   target.focus({preventScroll:true});return;
  }
  const button=event.target.closest('[data-table-selection-action]');if(!button)return;
  const layer=tableLayer();actions.open=false;actions.querySelector('summary').focus({preventScroll:true});
  void window.PortalGIS.action(button.dataset.tableSelectionAction,{layer,records:selectionInTable(layer)});
 };
 actions.addEventListener('keydown',event=>{if(event.key==='Escape'&&actions.open){event.stopPropagation();actions.open=false;actions.querySelector('summary').focus();}});
 const scope=document.createElement('label');scope.className='inventory-table-scope';scope.innerHTML='<span data-i18n>Records</span><select id="table-scope"><option value="view" data-i18n>Current map view</option><option value="loaded" data-i18n>All loaded records</option></select>';$('#table-search').insertAdjacentElement('afterend',scope);
 $('#table-scope').onchange=()=>{const l=tableLayer();if(l){PortalLayers.selectLayer(l.id);explicitInputs.delete(l);boundLayerId=null;tableScopes.set(l,$('#table-scope').value);page=0;refresh();}};
 const direction=document.createElement('button');direction.id='table-sort-direction';direction.type='button';direction.className='inventory-sort-direction';$('#table-sort').parentElement.insertAdjacentElement('afterend',direction);$('#table-sort').setAttribute('aria-label','Sort table by field');
 const details=document.createElement('details');details.id='table-columns';details.className='inventory-columns';details.innerHTML='<summary data-i18n>Columns <span id="table-columns-count"></span></summary><div class="inventory-column-panel"><input type="search" id="table-column-search" placeholder="Find a field…" aria-label="Find a table field" data-i18n-aria-label data-i18n-placeholder><div id="table-column-options"></div><button type="button" id="table-columns-reset" data-i18n>Reset columns</button></div>';direction.insertAdjacentElement('afterend',details);
 function fitColumns(){if(!details.open)return;const panel=details.querySelector('.inventory-column-panel');panel.style.transform='';const b=panel.getBoundingClientRect(),dx=b.left<12?12-b.left:b.right>innerWidth-12?innerWidth-12-b.right:0;panel.style.transform='translateX('+dx+'px)';}
 details.addEventListener('toggle',fitColumns);window.addEventListener('resize',fitColumns);
 $('#table-column-search').oninput=()=>{const q=$('#table-column-search').value.trim().toLowerCase();for(const label of document.querySelectorAll('#table-column-options label'))label.hidden=!label.textContent.toLowerCase().includes(q);};
 $('#table-columns-reset').onclick=()=>{const l=tableLayer();if(!l)return;const definitions=columnsFor(l,rows),state=tableState(l,definitions);state.columns=defaultColumns(definitions,l);render();};
 $('#table-sort-direction').onclick=()=>{const l=tableLayer();if(!l)return;const state=tableState(l,columnsFor(l,rows));state.descending=!state.descending;page=0;render();};
}
function columnControls(l,definitions,state){
 const signature=JSON.stringify([l.id,definitions.map(c=>[c.id,c.label])]);
 if(columnSignature!==signature){
  columnSignature=signature;$('#table-column-search').value='';
  $('#table-column-options').innerHTML=definitions.map((c,i)=>'<label title="'+esc(c.key??c.label)+'"><input type="checkbox" data-table-column="'+esc(c.id)+'" '+(i===0?'disabled':'')+'><span>'+esc(c.label)+(c.key&&c.key!==c.label?'<small>'+esc(c.key)+'</small>':'')+'</span></label>').join('');
 }
 for(const input of document.querySelectorAll('[data-table-column]'))input.checked=state.columns.includes(input.dataset.tableColumn);
 $('#table-columns-count').textContent=state.columns.length+'/'+definitions.length;
 $('#table-sort').innerHTML=definitions.map(c=>'<option value="'+esc(c.id)+'">'+esc(c.label)+'</option>').join('');$('#table-sort').value=state.sort;
 const direction=$('#table-sort-direction');direction.textContent=state.descending?'↓':'↑';direction.title=state.descending?'Descending · click for ascending':'Ascending · click for descending';direction.setAttribute('aria-label',direction.title);direction.setAttribute('aria-pressed',String(state.descending));
}
function setSort(id,fromHeader=false){
 const l=tableLayer();if(!l)return;const definitions=columnsFor(l,rows),state=tableState(l,definitions);if(!definitions.some(c=>c.id===id))return;
 if(fromHeader&&state.sort===id)state.descending=!state.descending;else{state.sort=id;state.descending=false;}page=0;render();
 if(fromHeader)Array.from(document.querySelectorAll('[data-table-sort-field]')).find(b=>b.dataset.tableSortField===id)?.focus({preventScroll:true});
}
function metricControls(l){
 const color=$('#inventory-color');if(!color||!window.PortalLegend?.metricFields)return;
 let option=color.querySelector('[value=metric]');if(!option){option=document.createElement('option');option.value='metric';option.textContent='Numeric field';option.setAttribute('data-i18n','');color.append(option);}
 let field=$('#inventory-metric');if(!field){const label=document.createElement('label');label.id='inventory-metric-wrap';label.innerHTML='<span data-i18n>Numeric field</span><select id="inventory-metric" data-i18n-ignore></select><small data-i18n>Colors show the selected numeric field. Missing or text values use gray.</small>';color.closest('label').after(label);field=$('#inventory-metric');field.onchange=e=>{const layer=PortalLayers.active;if(layer)PortalLayers.setStyle(layer.id,{colorMode:'metric',colorField:e.target.value,colorStops:null,colorUnit:PortalLegend.metricUnit(layer,e.target.value)});};}
 const fields=PortalLegend.metricFields(l);option.disabled=!fields.length;field.innerHTML=fields.map(key=>'<option value="'+esc(key)+'">'+esc(key)+'</option>').join('');field.value=l.colorField||fields[0]||'';$('#inventory-metric-wrap').hidden=l.colorMode!=='metric';field.disabled=!fields.length;
}
function refresh(mapOnly=false){
 if(!map)return;const l=PortalLayers.active,target=tableLayer();
 if(!$('#attribute-table').hidden&&target&&!tableScopes.has(target))tableScopes.set(target,supportsLoaded(target)?'loaded':'view');
 const reuseLoaded=mapOnly===true&&target&&renderedRowsLayer===target&&renderedRowsData===target.data&&tableMode(target)==='loaded';$('#inventory-controls').hidden=!l||PortalLayers.isRaster(l);
 const choices=Array.from(PortalLayers.layers.values()).filter(x=>!PortalLayers.isRaster(x)&&window.PortalAtlas?.contains(x.id)!==false);$('#inventory-layer').innerHTML=choices.map(x=>'<option value="'+x.id+'" '+(x.id===l?.id?'selected':'')+'>'+esc(x.cfg.name)+'</option>').join('');
 if(!l||PortalLayers.isRaster(l)){if(reuseLoaded)return;rows=target&&!PortalLayers.isRaster(target)?tableRows(target):[];if(!$('#attribute-table').hidden)render();return;}
 if(lastLayer!==(tableLayer()?.id||l.id)){lastLayer=tableLayer()?.id||l.id;page=0;$('#table-search').value='';$('#selected-only').checked=false;$('#table-columns').open=false;}
 // The visible map and the complete loaded table have different row limits.
 const loadedCap=reuseLoaded&&target===l&&tableLimits.get(l);
 const visibleRows=records(l),tableLimited=!!tableLimits.get(l);
 if(!reuseLoaded)rows=tableRows(l,visibleRows);else if(target===l)tableLimits.set(l,loadedCap);
 $('#visible-records').textContent=visibleRows.length.toLocaleString()+(tableLimited?'+':'');$('#height-records').textContent=visibleRows.filter(f=>(height(f,l)??0)>0).length.toLocaleString();
 $('#inventory-scope').textContent=l.cfg.nativeSource?Number(l.cfg.nativeSource.recordCount).toLocaleString('en-US')+' '+(window.PortalI18n?.t('full result records')||'full result records')+' · '+(l.nativeMap?(window.PortalI18n?.t('View tiles of the complete local file')||'View tiles of the complete local file'):(l.data?.features?.length||0)+' '+(window.PortalI18n?.t('preview records')||'preview records')):l.data?.provenance?.geometryQuality==='bounded-native-preview'?'Bounded native preview · display records only':tiled(l)?'Tile preview · '+(tableLimited?'first 20,000 fragments · ':'')+'clipped or simplified, not a building total':l.displayMode==='coverage'?'Publication coverage · load original buildings to inspect records':tableLimited?'First 20,000 visible records · zoom in to see fewer':l.cfg.type==='viewport'?(l.viewNote||'Current API view · not a national count'):'Features visible in this map view';
 const tableButton=$('#inventory-controls .inventory-table-button');if(tableButton)tableButton.textContent=tr(tableLabel(l))+' →';
 const known=building(l),styleFields=l.nativeMap?.displayFields||l.fields;metricControls(l);$('#inventory-color').value=l.colorMode;$('#inventory-change-note').hidden=!known||l.colorMode!=='change';$('#inventory-color').querySelector('[value=change]').disabled=(!known&&!l.nativeMap)||!styleFields?.includes('modified');$('#inventory-color').querySelector('[value=height]').disabled=!l.heightField||!!l.nativeMap&&!styleFields?.includes(l.heightField);$('#inventory-color').querySelector('[value=source]').disabled=!styleFields?.some(f=>['bf_source','source','geom_source','SOURCE'].includes(f));$('#inventory-color').querySelector('[value=source]').textContent=known?'Footprint source':'Source field';
 // Original attributes are already in memory. Avoid walking and deserializing
 // cached render tiles again merely to populate the footprint-source menu.
 const pool=l.nativeMap?[...(l.data?.features||[]),...map.querySourceFeatures(l.id,{sourceLayer:l.nativeMap.sourceLayer||'buildings'})]:!l.renderTiled&&['geojson','viewport'].includes(l.cfg.type)&&l.data?.features?l.data.features:map.getSource(l.id)?map.querySourceFeatures(l.id,tiled(l)?{sourceLayer:l.cfg.sourceLayer}:{}):[];l.sourceValues=Array.from(new Set([...(l.sourceValues||[]),...pool.slice(0,20000).map(source).filter(x=>x!=='Not provided')])).sort();
 $('#inventory-source').innerHTML='<option value="" data-i18n>All sources</option>'+l.sourceValues.map(v=>'<option value="'+esc(v)+'">'+esc(v)+'</option>').join('');$('#inventory-source').value=l.sourceFilter;$('#inventory-source').disabled=!l.sourceValues.length;
 $('#inventory-area').value=l.minArea;$('#inventory-area').disabled=!styleFields?.some(f=>['area_in_meters','area_m2'].includes(f));
 $('#inventory-height-note').textContent=l.nativeMap?(window.PortalI18n?.t('Height styling uses original values; native view tiles show 2D geometry.')||'Height styling uses original values; native view tiles show 2D geometry.'):l.heightField?'3D uses '+l.heightField+' in metres. '+(l.cfg.driver==='nyc'?'Converted from the source’s roof height in feet. ':l.cfg.driver==='usbf'?'Inherited GBA height; nDSM input coverage is separate. ':'')+'Missing heights stay missing.':known?'This source does not supply building height.':'No height field is selected for 3D.';
 if(!$('#attribute-table').hidden&&!reuseLoaded){if(tableLayer()?.cfg.nativeSource&&!window.PortalReadOnlyMode){$('#attribute-table').hidden=true;$('#table-toggle').setAttribute('aria-expanded','false');$('#table-toggle').classList.remove('active');}else{const target=tableLayer();if(target&&target!==l)rows=tableRows(target);render();}}
}
function queueRefresh(full){
 fullRefreshPending=fullRefreshPending||full;clearTimeout(timer);
 timer=setTimeout(()=>{const mapOnly=!fullRefreshPending;fullRefreshPending=false;refresh(mapOnly);},150);
}
function schedule(){queueRefresh(true);}
function refreshMap(){queueRefresh(false);}
function selectionControls(l){
 const actions=$('#table-selection-actions'),available=selectionInTable(l),selectionSize=available.length;
 const selectable=!!(l&&!window.PortalReadOnlyMode&&window.PortalGISSelection&&supportsLoaded(l)),checkMode=selectable&&checkModeLayers.has(l);
 const toggle=actions.querySelector('[data-table-check-mode]');toggle.hidden=!selectable;toggle.setAttribute('aria-pressed',String(checkMode));
 for(const button of actions.querySelectorAll('[data-table-selection-action]'))button.disabled=!selectionSize;
 const zoomAction=actions.querySelector('[data-table-selection-action="zoom-selection"]');
 zoomAction.disabled=!available.some(f=>f.geometry);
 zoomAction.title=zoomAction.disabled&&selectionSize?tr('The selected records have no map geometry.'):'';
 actions.hidden=!selectable&&!selectionSize;if(actions.hidden)actions.open=false;
 actions.querySelector('[data-table-selection-count]').textContent=selectionSize.toLocaleString('en-US');
 return checkMode;
}
function matchOptions(layer){
 const scope=explicitInputs.get(layer),fixed=scope?.data===layer.data;
 const current=PortalGISSelection.features(layer),limit=PortalGISSelection.maxRecords;
 let retained=[];
 if(fixed&&current.length){const input=new Set(scope.features);retained=current.filter(f=>!input.has(f));}
 const replaceCount=filtered.length+retained.length;
 const addTooMany=filtered.length>limit||current.length+filtered.length>limit&&current.length+filtered.reduce((n,f)=>n+Number(!PortalGISSelection.has(layer,f)),0)>limit;
 return {fixed,retained,hasSelection:!!current.length,replaceTooMany:replaceCount>limit,addTooMany};
}
function matchingActions(layer){
 const group=$('[data-table-matches]');if(!group)return;
 const available=!!(layer&&layer===renderedRowsLayer&&layer.data===renderedRowsData&&!window.PortalReadOnlyMode&&supportsLoaded(layer));
 group.hidden=!available;if(!available)return;
 const options=matchOptions(layer),loaded=tableMode(layer)==='loaded',scope=options.fixed?'Fixed table input':loaded?'All loaded records':'Current map view';
 const parts=[filtered.length.toLocaleString()+' '+tr('matching records'),tr(scope)];
 if($('#selected-only').checked)parts.push(tr('Selected only'));
 if(tableLimits.get(layer))parts.push(tr('First {count} table records only').replace('{count}',(loaded?loadedLimit:tableLimit).toLocaleString()));
 $('#table-match-scope').textContent=parts.join(' · ');
 const replace=group.querySelector('[data-table-match=replace]'),add=group.querySelector('[data-table-match=add]');
 replace.textContent=tr(!options.hasSelection?'Select all matching records':options.fixed?'Replace this input’s selection with matches':'Replace layer selection with matches');
 add.textContent=tr('Add matches to selection');add.hidden=!options.hasSelection;
 replace.disabled=!filtered.length||options.replaceTooMany;add.disabled=!filtered.length||options.addTooMany;
 const warning=$('#table-match-limit');warning.hidden=!options.replaceTooMany&&!options.addTooMany;
 warning.textContent=warning.hidden?'':tr('A selection can hold 20,000 records. Narrow the search or use a smaller table input.');
}
function selectTableMatches(mode){
 const layer=tableLayer();
 if(window.PortalReadOnlyMode||!layer||layer!==renderedRowsLayer||layer.data!==renderedRowsData||!supportsLoaded(layer)||!filtered.length){schedule();return;}
 const {retained,addTooMany,replaceTooMany}=matchOptions(layer);
 if(mode==='add'?addTooMany:replaceTooMany){matchingActions(layer);return;}
 const records=mode==='replace'&&retained.length?[...retained,...filtered]:filtered;
 try{
  PortalGISSelection.set(layer,records,mode);
  const menu=$('#table-selection-actions');menu.open=false;menu.querySelector('summary').focus({preventScroll:true});
 }catch(error){api.toast(tr(error.message));}
}
function refreshSelection(){
 if($('#attribute-table').hidden)return;
 const layer=tableLayer();
 if(!layer||renderedRowsLayer!==layer||renderedRowsData!==layer.data){schedule();return;}
 if(!supportsLoaded(layer))return;
 if($('#selected-only').checked){rows=tableRows(layer);render();return;}
 selectionControls(layer);paintFocus(true);if($('#table-selection-actions').open)matchingActions(layer);
}
function render(){
 const l=tableLayer(),checkMode=selectionControls(l);
 if(!l||PortalLayers.isRaster(l)){$('#attribute-table').dataset.tablePurpose='empty';$('#table-mode-title').textContent=tr('Attribute table');$('#table-layer-name').textContent='';$('#table-kind').textContent='';$('#table-purpose-note').hidden=true;$('#table-scope').closest('label').hidden=true;$('#selected-only').closest('label').hidden=true;$('#selected-only').disabled=true;const focus=$('#table-record-focus');if(focus){focus.hidden=true;focus.innerHTML='';}filtered=[];shownColumns=[];renderedRowsLayer=null;renderedRowsData=null;renderedRowsHTML='';$('#attribute-head').innerHTML='';$('#attribute-rows').innerHTML='<tr><td data-i18n>Choose a vector layer to see its records.</td></tr>';$('#table-count').textContent='';$('#table-page').textContent='0 records';$('#table-prev').disabled=true;$('#table-next').disabled=true;const download=$('#attribute-table [data-export-table="csv"]');if(download)download.disabled=true;return;}
 const purpose=previewKind(l),all=tableMode(l)==='loaded';$('#attribute-table').dataset.tablePurpose=purpose||'records';$('#table-mode-title').textContent=tr(tableLabel(l));$('#table-scope').closest('label').hidden=!!purpose;$('#selected-only').closest('label').hidden=!!purpose;$('#selected-only').disabled=!!purpose;$('#table-purpose-note').hidden=!purpose;$('#table-purpose-note').textContent=tr(purpose==='live'?'Live preview attributes follow the map. Prepare a fixed analysis workset to select or analyze records.':purpose==='bounded'?'Bounded display preview only. Full native records are a separate local dependency.':'Tile attributes describe display fragments, not complete buildings. Prepare original records for selection and analysis.');$('#table-search').placeholder=tr(purpose?'Search preview attributes…':'Search table records…');$('#table-search').setAttribute('aria-label',tr(purpose?'Search preview attributes':'Search table records'));$('#table-scope').value=all?'loaded':'view';$('#table-scope option[value=loaded]').textContent=explicitInputs.has(l)&&explicitInputs.get(l).data===l.data?'Explicit input records':'All loaded records';$('#table-scope option[value=loaded]').disabled=!supportsLoaded(l);
 const query=$('#table-search').value.trim().toLowerCase(),selection=PortalLayers.selection;
 const definitions=columnsFor(l,rows),state=tableState(l,definitions),positions=new Map((l.data?.features||rows).map((f,i)=>[f,i]));shownColumns=definitions.filter(c=>state.columns.includes(c.id));columnControls(l,definitions,state);
 const yearSearch=/^\d{4}$/.test(query)?definitions.find(c=>c.date):null;
 filtered=rows.filter(f=>(purpose||!$('#selected-only').checked||selectedRecord(l,f,selection))&&(!query||JSON.stringify([f.id??null,f.properties]).toLowerCase().includes(query)||yearSearch?.date.format(ownValue(f,yearSearch.key))===query));
 filtered=sortRecords(filtered,definitions.find(c=>c.id===state.sort),l,state.descending,positions);
 const focus=focusFor(l),focusIndex=focus?filtered.findIndex(f=>focusMatches(l,f,focus.feature)):-1,follow=focus&&revealFocusToken===focus.focusToken;if(follow&&focusIndex>=0)page=Math.floor(focusIndex/size);page=Math.min(page,Math.max(0,Math.ceil(filtered.length/size)-1));const p=page*size;
 const metadata=metadataFor(l),isPreview=!!purpose;$('#table-layer-name').textContent=l.cfg.name;$('#table-kind').textContent=purpose==='bounded'?'BOUNDED PREVIEW':purpose==='tile'?'TILE PREVIEW':purpose==='live'?'LIVE PREVIEW':all?'LOADED RECORDS':'IN VIEW';$('#table-count').textContent=filtered.length.toLocaleString()+' '+(purpose==='tile'?'tile fragments':purpose?'preview records':$('#selected-only').checked?'selected records':all?'loaded records':building(l)?'visible buildings':'visible records')+(metadata.tableLimited?' in the first '+metadata.tableRecordLimit.toLocaleString('en-US'):'');$('#table-scope-note').textContent=all?(metadata.sourceLimited?'Partial source · only loaded records are available':metadata.tableLimited?'First 50,000 loaded records · search and export use this subset':'All loaded records · map visibility filters are not applied'):isPreview?'Clipped / simplified tile preview · not a building total'+(metadata.tableLimited?' · first 20,000 fragments only':''):metadata.tableLimited?'Search, sort and download cover the first 20,000 visible records. Zoom in to see fewer.':'Map view · '+(metadata.inputScope?'input: '+metadata.inputScope:'source attributes');if(purpose==='live')$('#table-scope-note').textContent='Live map preview · not a fixed analysis workset';if(metadata.inputContract)$('#table-scope-note').textContent='Explicit input · '+metadata.inputContract.recordMode+' · '+metadata.inputContract.recordCount+' records';if(purpose==='bounded'){$('#table-count').textContent=filtered.length.toLocaleString()+' '+(window.PortalI18n?.t('preview records')||'preview records');$('#table-scope-note').textContent='Bounded native preview · display records only';}$('#table-scope-note').title=metadata.scope;
 const checkHeader=checkMode?'<th class="inventory-check-column" scope="col">'+esc(tr('Select'))+'</th>':'';
 $('#attribute-head').innerHTML='<tr>'+checkHeader+'<th scope="col" class="inventory-map-action" data-i18n>Map</th>'+shownColumns.map(c=>'<th scope="col" aria-sort="'+(state.sort===c.id?(state.descending?'descending':'ascending'):'none')+'"><button type="button" data-table-sort-field="'+esc(c.id)+'" title="'+esc((c.key?'Original field: '+c.key+'. ':'')+'Sort by '+c.label)+'">'+esc(c.label)+(state.sort===c.id?'<span aria-hidden="true">'+(state.descending?'↓':'↑')+'</span>':'')+'</button></th>').join('')+'</tr>';
 const rowHTML=filtered.slice(p,p+size).map((f,i)=>{const index=positions.get(f)??(p+i);return '<tr tabindex="0" data-table-record="'+(p+i)+'" data-source-row="'+(index+1)+'" aria-selected="false">'+(checkMode?recordCheckbox(p+i,index):'')+'<td class="inventory-map-action"><button type="button" data-table-locate="'+(p+i)+'" '+(!f.geometry?'disabled ':'')+'title="'+(f.geometry?'Locate this record on the map':'This record has no usable map geometry.')+'" data-i18n-title aria-label="Locate this record on the map" data-i18n-aria-label data-i18n>Locate</button></td>'+shownColumns.map(c=>{const value=valueFor(f,c,l,index),shown=['height','area'].includes(c.kind)?format(value??null):textValue(value),title=value===undefined?'Field not provided':value===null?'Null value':textValue(value),preview=shown.length>1200?shown.slice(0,1200)+'…':shown,tooltip=title.length>1200?title.slice(0,1200)+'… (download data for the full value)':title;return '<td data-column-id="'+esc(c.id)+'"'+(value===null||value===undefined?' class="inventory-missing"':'')+' title="'+esc(tooltip)+'">'+(c.date?.markup(value)||'<span class="inventory-cell-value">'+esc(preview)+'</span>')+'</td>';}).join('')+'</tr>';}).join('')||'<tr><td colspan="'+(shownColumns.length+1+Number(checkMode))+'">No matching records. Change the table scope, search or filters.</td></tr>';
 // Keep native disclosures and keyboard focus on the page when only the map repaints.
 const sameRows=renderedRowsLayer===l&&renderedRowsData===l.data&&rowHTML===renderedRowsHTML;
 if(!sameRows){$('#attribute-rows').innerHTML=rowHTML;renderedRowsLayer=l;renderedRowsData=l.data;renderedRowsHTML=rowHTML;}
 if($('#table-selection-actions').open)matchingActions(l);
 const download=$('#attribute-table [data-export-table="csv"]');if(download){download.disabled=!filtered.length;download.setAttribute('aria-label',tr(isPreview?'Download preview CSV':'Download table CSV'));download.title=(isPreview?tr('Download preview CSV'):metadata.tableLimited?'Download this table subset with all original attributes':'Download all original attributes, including hidden fields')+', with source and map scope';}
 $('#table-page').textContent=(filtered.length?p+1:0)+'–'+Math.min(p+size,filtered.length)+' of '+filtered.length.toLocaleString();$('#table-prev').disabled=page===0;$('#table-next').disabled=p+size>=filtered.length;paintFocus(true);renderFocus(l,focusIndex);if(follow){scrollFocused();revealFocusToken=null;}document.dispatchEvent(new CustomEvent('portal-table-context'));
}
function openTable(id,options={}){
 cancelTableFollow();const l=PortalLayers.layers.get(id);if(l?.cfg.nativeSource&&!window.PortalReadOnlyMode){void window.PortalTasks.openNativeTable(l).catch(e=>window.portal?.toast(e.message));return true;}if(!l||PortalLayers.isRaster(l)||!supportsLoaded(l)&&options.scope!=='view')return false;
 if(options.records&&!supportsLoaded(l))return false;
 if(options.records){const pool=new Set(l.data.features);if(options.records.some(f=>!pool.has(f)))return false;explicitInputs.set(l,{data:l.data,features:options.records.slice(),contract:options.contract});boundLayerId=l.id;}else{explicitInputs.delete(l);boundLayerId=null;}document.querySelector('#native-result-table')?.close();
 PortalLayers.selectLayer(id);tableScopes.set(l,options.scope==='view'?'view':'loaded');
 const definitions=columnsFor(l,supportsLoaded(l)?l.data.features.slice(0,loadedLimit):records(l)),fresh=!states.has(l),state=tableState(l,definitions);
 if(fresh)state.columns=supportsLoaded(l)?[definitions[0].id,...definitions.filter(c=>c.kind==='field').slice(0,6).map(c=>c.id)]:defaultColumns(definitions,l);
 window.PortalInterface?.revealPanel('attributes');$('#attribute-table').hidden=false;$('#table-toggle').setAttribute('aria-expanded','true');$('#table-toggle').classList.add('active');page=0;revealFocusToken=focusFor(l)?.focusToken??null;refresh();if(options.selectedOnly){$('#table-search').value='';$('#selected-only').checked=true;refresh();}setTimeout(()=>map.resize(),10);return true;
}
function toggleTable(){cancelTableFollow();if(window.PortalInterface?.isHidden('attributes')){$('#attribute-table').hidden=true;window.PortalInterface.revealPanel('attributes');}if(!$('#attribute-table').hidden){$('#attribute-table').hidden=true;$('#table-toggle').setAttribute('aria-expanded','false');$('#table-toggle').classList.remove('active');setTimeout(()=>map.resize(),10);return;}if(PortalLayers.active?.cfg.nativeSource&&!window.PortalReadOnlyMode){const native=document.querySelector('#native-result-table');if(native?.open)native.close();else void window.PortalTasks.openNativeTable(PortalLayers.active).catch(e=>window.portal?.toast(e.message));return;}const t=$('#attribute-table');if(t.hidden)window.PortalInterface?.revealPanel('attributes');t.hidden=!t.hidden;if(!t.hidden){boundLayerId=null;const l=PortalLayers.active;if(l&&!tableScopes.has(l))tableScopes.set(l,supportsLoaded(l)?'loaded':'view');revealFocusToken=PortalLayers.focus?.focusToken??null;}$('#table-toggle').setAttribute('aria-expanded',String(!t.hidden));$('#table-toggle').classList.toggle('active',!t.hidden);refresh();setTimeout(()=>map.resize(),10);}
function saveFile(name,data,type){const url=URL.createObjectURL(new Blob([data],{type})),a=document.createElement('a');a.href=url;a.download=name;a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);}
function exportDialog(){const l=PortalLayers.active;if(l?.cfg.nativeSource){void window.PortalTasks.openNativeTable(l).catch(e=>window.portal?.toast(e.message));return;}if(!l){PortalLayers.open();return;}if(!previewKind(l)&&window.PortalComposer){PortalComposer.open('download');return;}if(previewKind(l))openTable(l.id,{scope:'view'});refresh();render();const preview=!!previewKind(l);$('#inventory-export-title').textContent=tr(preview?'Export preview attributes':'Export active data');$('#export-scope-note').textContent=tr(preview?'Preview CSV contains attributes from the current preview, including hidden fields, with its source and display scope. Prepare original records for analytical data exports.':'Exports contain visible, filtered original records.');const csv=$('#inventory-export-dialog [data-export-table="csv"]'),geo=$('#inventory-export-dialog [data-export-table="geojson"]');csv.textContent=tr(preview?'Download preview CSV':'Attribute table · CSV');geo.hidden=preview;const a=$('#export-source-link');a.href=l.cfg.page||l.cfg.url||'#';a.hidden=!l.cfg.page&&!l.cfg.url;$('#inventory-export-dialog').showModal();}
function exportTable(type){const l=tableLayer();if(!l||PortalLayers.isRaster(l))return;if(previewKind(l)&&type==='geojson'){api?.toast(tr('Prepare original records before exporting analytical geometry. Preview tables provide attribute CSV only.'));return false;}if(l.cfg.nativeSource){if(type==='geojson')void window.PortalNativeEngine.download(l.cfg.nativeSource.jobId,'geojson').catch(e=>window.portal?.toast(e.message));else{void window.PortalTasks.openNativeTable(l).catch(e=>window.portal?.toast(e.message));window.portal?.toast('The native table is paged. Save the complete GeoParquet result from the native table or Task center.');}return;}refresh();render();writeTable(type,l,filtered,metadataFor(l));
}
function exportSelection(l,type,selected=window.PortalGISSelection?.features(l)){
 if(!selected?.length)throw Error('Select original records first.');
 const name=String(l.cfg.name||'Layer').replace(/[<>:"/\\|?*\u0000-\u001f]/g,'-').replace(/\.(?:geojson|json|csv)$/i,'').trim().slice(0,100)||'Layer';
 writeTable(type,l,selected,metadataFor(l,selected),name+'-selected-'+selected.length);
}
function writeTable(type,l,features,metadata,filename){
 const scope=tiled(l)?'visible-tile-fragments':metadata.inputContract?.recordMode==='selection'?'selected-records':metadata.tableMode==='loaded'?'loaded-records':'visible-features';
 if(type==='geojson'){const base=l.data?.provenance||l.cfg.provenance,cap=window.PortalAnalysisData?.capabilities(l),fragments=tiled(l)||cap?.attributePreview;saveFile((filename||scope)+'.geojson',JSON.stringify({type:'FeatureCollection',name:l.cfg.name,scope:metadata.scope,features,provenance:{...(base||{}),...(metadata.inputContract?{inputContract:metadata.inputContract}:{}),scope:metadata.tableFilters?.selectedOnly?'selected-original-records':metadata.tableMode==='loaded'?'loaded-layer-records':'visible-map-records',scopeLabel:metadata.scope,limited:metadata.limited,featureCount:fragments?null:features.length,fragmentCount:fragments?features.length:null,geometryQuality:fragments?'clipped-or-simplified-tile-fragments':base?.geometryQuality||'full-loaded-source-geometry',spatialEligible:!fragments&&cap?.geometryAnalysis!==false,featureRole:building(l)?'buildings':'features',tableView:metadata,...(base?{lineage:[base]}:{})}}),'application/geo+json');}
 else{const file=tableCSV(l,features,metadata);saveFile(filename?filename+'.csv':file.name,file.body,file.mime);}
}
function search(query){if(!query)return [];let result=places.map((p,i)=>({label:p[0],note:'Indexed place · jump to map',action:'place-'+i})).filter(x=>x.label.toLowerCase().includes(query));
 const coords=query.split(/[,\s]+/).map(Number);if(coords.length===2&&coords.every(Number.isFinite)&&Math.abs(coords[0])<=180&&Math.abs(coords[1])<=85)result.unshift({label:coords.join(', '),note:'Longitude, latitude',action:'coords:'+coords.join(',')});
 if(window.PortalModels?.manifest)for(const m of PortalModels.manifest.models)if((m.id+' '+m.label+' '+m.city).toLowerCase().includes(query))result.push({label:m.label+' · '+m.city,note:m.kind,action:'model:'+m.id});
 result=result.slice(0,8);if(result.length){$('#search-results').innerHTML=result.map(x=>'<button type="button" data-search-result="'+esc(x.action)+'">'+esc(x.label)+'<small>'+esc(x.note)+'</small></button>').join('');$('#search-results').hidden=false;}return result;}
function navigate(action){if(action.startsWith('model:')){PortalModels.open(action.slice(6));return true;}if(action.startsWith('coords:')){window.PortalModels?.hide();const c=action.slice(7).split(',').map(Number);map.jumpTo({center:c,zoom:16,pitch:0});$('#map-place-name').textContent='Custom location';return true;}if(!action.startsWith('place-'))return false;const p=places[Number(action.slice(6))];if(!p)return false;window.PortalModels?.hide();api.setViewMode(false,false);map.jumpTo({center:p.slice(1,3),zoom:p[3],pitch:0,bearing:0});$('#map-place-name').textContent=p[0];$('#welcome-card').hidden=true;return true;}
function recordCheckbox(position,index){
 const label=tr('Select record')+' '+(index+1).toLocaleString();
 return '<td class="inventory-check-column"><label class="inventory-check-target"><input type="checkbox" data-table-check="'+position+'" aria-label="'+esc(label)+'"></label></td>';
}
function changeRecordCheckbox(input){
 const layer=tableLayer(),position=Number(input.dataset.tableCheck),feature=filtered[position];if(!feature||!supportsLoaded(layer))return;
 const sourceRow=Number(input.closest('tr').dataset.sourceRow),hadFocus=document.activeElement===input;
 try{PortalGISSelection.set(layer,[feature],input.checked?'add':'subtract');}
 catch(error){input.checked=PortalGISSelection.has(layer,feature);api.toast(tr(error.message));return;}
 if(hadFocus){
  const restored=$('#attribute-rows [data-source-row="'+sourceRow+'"] [data-table-check]')||$('#attribute-rows [data-table-check="'+position+'"]')||$('#attribute-rows [data-table-check]')||$('#table-selection-actions summary');
  restored.focus({preventScroll:true});
 }
}
function selectRow(i,event){
 const f=filtered[i],l=tableLayer();if(!f||!l)return;
 if(!previewKind(l)){
  const toggle=checkModeLayers.has(l)&&!event?.shiftKey&&!event?.metaKey&&!event?.ctrlKey;
  try{window.PortalGISSelection?.row(l,f,toggle?{ctrlKey:true}:event,filtered);}
  catch(error){api.toast(tr(error.message));return;}
 }
 if(window.PortalGISSelection?.engaged(l)&&!PortalGISSelection.has(l,f))PortalLayers.clearExternalSelection();
 else PortalLayers.inspect(l,f,{origin:'table'});
 if(!previewKind(l)&&$('#selected-only').checked)render();else paintFocus(true);
}
function locateRow(i){try{const f=filtered[i],l=tableLayer();if(!f||!l)throw Error('Data changed. Select the feature again.');PortalLayers.locateFeature(l,f);}catch(error){api.toast(window.PortalI18n?.t(error.message)||error.message);}}
function openFilters(id){const l=PortalLayers.layers.get(id);if(!l||PortalLayers.isRaster(l))return false;PortalLayers.selectLayer(id);refresh();window.PortalInterface?.revealPanel('sidebar');window.PortalSidebar?.open('layers');window.PortalProjectContents?.expand('map');const section=$('#inventory-controls');section.hidden=false;section.querySelector('.style-panel').open=true;section.scrollIntoView({block:'nearest'});const input=!$('#inventory-source').disabled?$('#inventory-source'):$('#inventory-color');input?.focus({preventScroll:true});return true;}
function init(portal){api=portal;map=api.map;createTableControls();map.on('moveend',refreshMap);map.on('idle',refreshMap);['portal-layers-changed','portal-style-changed'].forEach(e=>document.addEventListener(e,schedule));['portal-selection-changed','portal-bulk-selection-changed'].forEach(e=>document.addEventListener(e,refreshSelection));
 $('#inventory-layer').onchange=e=>PortalLayers.selectLayer(e.target.value);$('#inventory-color').onchange=e=>PortalLayers.setStyle(PortalLayers.active.id,{colorMode:e.target.value});$('#inventory-source').onchange=e=>PortalLayers.setStyle(PortalLayers.active.id,{sourceFilter:e.target.value});$('#inventory-area').onchange=e=>{const n=Number(e.target.value);PortalLayers.setStyle(PortalLayers.active.id,{minArea:Number.isFinite(n)?Math.max(0,n):0});};$('#reset-filters').onclick=()=>{if(PortalLayers.active)PortalLayers.setStyle(PortalLayers.active.id,{colorMode:'uniform',sourceFilter:'',minArea:0});};
 $('#table-search').oninput=()=>{page=0;render();};$('#table-sort').onchange=()=>setSort($('#table-sort').value);$('#table-prev').onclick=()=>{page--;render();};$('#table-next').onclick=()=>{page++;render();};$('#selected-only').addEventListener('change',()=>{page=0;refresh();});$('#close-inventory-export').onclick=()=>$('#inventory-export-dialog').close();
 document.addEventListener('change',e=>{if(e.target.matches('[data-table-check]')){changeRecordCheckbox(e.target);return;}const id=e.target.dataset.tableColumn,l=tableLayer();if(id===undefined||!l)return;const definitions=columnsFor(l,rows),state=tableState(l,definitions);if(e.target.checked){if(!state.columns.includes(id))state.columns.push(id);}else state.columns=state.columns.filter(k=>k!==id);render();});
 document.addEventListener('click',e=>{if(!e.target.closest('#table-columns'))$('#table-columns').open=false;if(!e.target.closest('#table-selection-actions'))$('#table-selection-actions').open=false;const b=e.target.closest('[data-table-locate],[data-table-record],[data-export-table],[data-place],[data-table-sort-field]');if(!b||e.target.closest('.source-year-value,.inventory-check-target'))return;if(b.dataset.tableLocate!==undefined){locateRow(Number(b.dataset.tableLocate));return;}if(b.dataset.tableSortField!==undefined){setSort(b.dataset.tableSortField,true);return;}if(b.dataset.tableRecord!==undefined)selectRow(Number(b.dataset.tableRecord),e);if(b.dataset.exportTable)exportTable(b.dataset.exportTable);if(b.dataset.place){const i=places.findIndex(p=>p[0]===b.dataset.place);if(i>=0)navigate('place-'+i);}});
 document.addEventListener('dblclick',e=>{if(e.target.closest('button,input,select,a,.source-year-value,.inventory-check-target'))return;const tr=e.target.closest('[data-table-record]');if(tr){e.preventDefault();locateRow(Number(tr.dataset.tableRecord));}});
 document.addEventListener('keydown',e=>{if((e.key==='Enter'||e.key===' ')&&e.target.matches('[data-table-record]')){e.preventDefault();selectRow(Number(e.target.dataset.tableRecord),e);}});document.addEventListener('portal-feature-focused',onFeatureFocused);document.addEventListener('portal-language-changed',()=>{refresh();const l=tableLayer();if(l&&!$('#attribute-table').hidden){const focus=focusFor(l);renderFocus(l,focus?filtered.findIndex(f=>focusMatches(l,f,focus.feature)):-1);}});refresh();
}
window.PortalInventory={get tableContext(){const l=tableLayer();return {layerId:l?.id||null,visible:!!l&&!$('#attribute-table')?.hidden&&!window.PortalInterface?.isHidden('attributes'),shown:filtered.length,loaded:rows.length,search:$('#table-search')?.value||'',selectedOnly:!!$('#selected-only')?.checked,scope:l?tableMode(l):null};},clearTableFilters(){if($('#table-search'))$('#table-search').value='';if($('#selected-only'))$('#selected-only').checked=false;page=0;refresh();},init,refresh:schedule,toggleTable,openTable,exportDialog,exportTable,exportSelection,openFilters,search,navigate,tableData:{columns:columnsFor,defaults:defaultColumns,value:valueFor,text:textValue,compare:compareValues,sort:sortRecords,csv:tableCSV,metadata:metadataFor,isBuilding:building,collect:boundedRecords,loadedRecords,supportsLoaded,previewKind},get rows(){return rows;},get filtered(){return filtered;},get columns(){return shownColumns.map(c=>({...c}));}};
})();
