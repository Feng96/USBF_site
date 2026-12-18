/* Unified layer/feature processing and grouped toolbar actions. */
(function(root){
 'use strict';
 let dialog,rangeWidget,controller=null,busy=false,lastResult=null,queryDialog;
 const nativeOps=new Set(['extract-box','extract-mask','merge','measure','buffer']);
 const $=s=>document.querySelector(s),esc=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
 const labels={'select-location':'Select by location','extract-box':'Extract by box','extract-mask':'Extract by mask',clip:'Clip outlines',erase:'Erase by mask',merge:'Merge layers',dissolve:'Dissolve polygons',buffer:'Buffer',measure:'Add area and boundary length',centroid:'Create center points',singlepart:'Multipart to singlepart',deduplicate:'Remove exact duplicates'};
 const maskOps=['select-location','extract-box','extract-mask','clip','erase'];
 const active=()=>root.PortalLayers.active,notify=s=>root.portal?.toast(s),candidates=()=>Array.from(root.PortalLayers.layers.values()).filter(l=>root.PortalDataWorkspace.ready(l)||l.cfg.nativeSource);
 function closeMenus(){document.querySelectorAll('.ribbon details[open]').forEach(d=>d.open=false);}
 async function add(data,name){
  if(!data.features?.length)throw Error('No matching records. No output layer was added.');const p=data.provenance||{};
  const l=await root.PortalLayers.addGeoJSON(name,data,{sourceFormat:'geojson',originalCrs:'EPSG:4326',dataRole:p.featureRole,allowHeight:p.autoHeight!==false,heightField:p.heightField||undefined,provenance:p,license:(p.licenses||[]).join('; '),sourceNote:p.scopeLabel},{restore:true});lastResult=l.id;return l;
 }
 function inputIds(){
  if($('[data-gis-operation]').value==='merge')return Array.from(dialog.querySelectorAll('[data-gis-merge-input]:checked'),box=>box.value);
  const id=$('[data-gis-inputs]').value;return id?[id]:[];
 }
 function update(){
  if(!dialog)return;const op=$('[data-gis-operation]').value,scope=$('[data-gis-input-scope]').value;
  const selected=inputIds().map(id=>root.PortalLayers.layers.get(id));
  const native=selected.filter(l=>l?.cfg.nativeSource),execution=$('[data-gis-execution]');
  if(native.length)execution.value='native';
  execution.querySelector('[value=browser]').disabled=native.length>0;
  execution.querySelector('[value=native]').disabled=!nativeOps.has(op)||root.PortalNativeEngine?.status().supported===false;
  const nativeSelectionUnavailable=native.some(l=>!root.PortalNativeResults?.supported(l));
  $('[data-gis-input-scope] option[value=selection]').disabled=nativeSelectionUnavailable;
  const local=execution.value==='native',unsupported=local&&!nativeOps.has(op),merge=op==='merge';
  const missingSelection=merge&&scope==='selection'&&selected.some(l=>!root.PortalGISSelection.count(l));
  const runButton=$('[data-gis-run]');
  runButton.disabled=unsupported||missingSelection||(merge&&selected.length<2)||(scope==='selection'&&nativeSelectionUnavailable);
  runButton.textContent=local?'Review native task plan':op==='select-location'?'Select records':'Run and add layer';
  let note=local?'The full native input is processed outside the browser. Review estimates in Task center before starting.':'This processing task runs in the browser with explicit input budgets.';
  if(unsupported)note='This operation runs in a browser workset. Choose Browser or another native operation.';
  else if(scope==='selection'&&nativeSelectionUnavailable)note='Preview selection cannot filter a full native result. Choose all records or a saved study area.';
  else if(missingSelection)note='Select records in each checked layer, or choose all workset records.';
  $('[data-gis-execution-note]').textContent=note;
  $('[data-gis-native-crs-wrap]').hidden=!local||op!=='buffer';
  $('[data-gis-inputs]').closest('label').hidden=merge;
  $('[data-gis-merge-inputs]').hidden=!merge;
  $('[data-gis-output-name]').closest('label').hidden=op==='select-location';
  $('[data-gis-predicate-wrap]').hidden=op!=='select-location';
  $('[data-gis-predicate]').disabled=busy||op!=='select-location'||local;
  $('[data-gis-range-wrap]').hidden=!maskOps.includes(op);$('[data-gis-distance-wrap]').hidden=op!=='buffer';$('[data-gis-dissolve-wrap]').hidden=op!=='dissolve';
  const l=root.PortalLayers.layers.get($('[data-gis-inputs]').value),old=$('[data-gis-dissolve-field]').value;$('[data-gis-dissolve-field]').innerHTML='<option value="" data-i18n>All polygons</option>'+(l?.fields||[]).map(f=>'<option value="'+esc(f)+'">'+esc(f)+'</option>').join('');$('[data-gis-dissolve-field]').value=old;
  $('[data-gis-operation-note]').textContent=op==='select-location'?root.PortalStudyRelations.note($('[data-gis-predicate]').value,scope)+' '+root.PortalI18n.t('Replaces the selection with matching original records. A layer with several polygons is treated as one combined area.'):op==='merge'?'Layers are appended in the order shown. Each record keeps its original fields and source layer name, including overlapping or duplicate buildings.':op==='extract-box'||op==='extract-mask'?'Whole source features touching the boundary are kept. Outlines and original attributes remain intact.':op==='clip'||op==='erase'?'This changes polygon outlines. Output is a derived layer; original height attributes are not automatically used for 3D.':op==='deduplicate'?'Keep the first record with each exactly matching geometry. Attributes of later duplicates are not combined.':'Results are added as a new layer. Source layers are kept.';reviewInputs();
 }
 let reviewRevision=0;
 async function reviewInputs(){if(!dialog)return;const revision=++reviewRevision,mode=$('[data-gis-input-scope]').value,inputs=inputIds().map(id=>root.PortalLayers.layers.get(id)),messages=[];try{for(const l of inputs){if(l?.cfg.nativeSource){messages.push(l.cfg.name+' · '+Number(l.cfg.nativeSource.recordCount).toLocaleString('en-US')+' '+root.PortalI18n.t('full result records')+' · '+l.cfg.nativeSource.format+'\n'+root.PortalI18n.t('Native engine processing')+' · '+root.PortalI18n.t(root.PortalDataWorkspace.recordLabel(mode)));continue;}const fs=await root.PortalDataWorkspace.records(l,mode);messages.push(l.cfg.name+' · '+fs.length.toLocaleString('en-US')+' '+root.PortalI18n.t('input records')+' · '+root.PortalDataWorkspace.describe(l).format+'\n'+root.PortalI18n.t(root.PortalDataWorkspace.coverage(l)));}if(revision===reviewRevision)$('[data-gis-input-review]').textContent=messages.join('\n');}catch(e){if(revision===reviewRevision)$('[data-gis-input-review]').textContent=e.message;}}
 function open(operation='extract-mask',options={}){
  closeMenus();root.PortalGISSelection?.cancel();if(!root.PortalDataWorkspace.ready(active())&&!active()?.cfg.nativeSource){root.PortalDataWorkspace.open({layer:active(),intent:operation});return;}
  if(!dialog){dialog=document.createElement('dialog');dialog.id='gis-processing-dialog';dialog.className='gis-dialog';dialog.innerHTML='<header><h2 data-i18n>Vector processing</h2><button type="button" data-gis-close aria-label="Close" data-i18n-aria-label>×</button></header><form class="gis-dialog-body"><label><span data-i18n>Operation</span><select data-gis-operation>'+Object.entries(labels).map(([value,label])=>'<option value="'+value+'" data-i18n>'+label+'</option>').join('')+'</select></label><label><span data-i18n>Input layer</span><select data-gis-inputs></select></label><fieldset data-gis-merge-inputs hidden><legend data-i18n>Layers to merge</legend><p class="gis-note" data-i18n>Choose at least two layers to merge.</p><div data-gis-merge-list></div></fieldset><label><span data-i18n>Run processing in</span><select data-gis-execution><option value="browser" data-i18n>Browser · this computer</option><option value="native" data-i18n>Local engine · this computer</option></select></label><p data-gis-execution-note class="gis-note" data-i18n-system></p><label data-gis-native-crs-wrap hidden><span data-i18n>Measurement CRS</span><input data-gis-native-crs></label><label><span data-i18n>Input records</span><select data-gis-input-scope><option value="all" data-i18n>All workset records</option><option value="selection" data-i18n>Selected workset records</option><option value="area" data-i18n>Workset records in saved study area</option></select></label><div data-gis-input-review class="input-scope-review" aria-live="polite"></div><p class="gis-note" data-i18n>Input record scope is separate from the operation boundary. Extract keeps full outlines; Clip changes geometry.</p><label data-gis-predicate-wrap hidden><span data-i18n>Spatial relationship</span><select data-gis-predicate>'+root.PortalStudyRelations.options()+'</select></label><section data-gis-range-wrap><h3 data-i18n>Operation boundary</h3><div data-gis-range></div></section><label data-gis-distance-wrap hidden><span data-i18n>Buffer distance · metres</span><input data-gis-distance type="number" min=".01" max="100000" step="any" value="25"></label><label data-gis-dissolve-wrap hidden><span data-i18n>Dissolve field</span><select data-gis-dissolve-field></select></label><label><span data-i18n>Output layer name</span><input data-gis-output-name maxlength="100"></label><p class="gis-note" data-gis-operation-note data-i18n-system></p><p class="gis-note" data-i18n>Tools never load remote records. Create a fixed analysis workset first.</p><p class="gis-note" data-i18n>Large original-data requests may be partial. Coverage and source lineage are saved with every output.</p><p data-gis-progress role="status" data-i18n-system></p><div class="gis-actions"><button type="submit" data-gis-run data-i18n>Run and add layer</button><button type="button" data-gis-cancel hidden data-i18n>Cancel</button></div></form>';document.body.append(dialog);rangeWidget=root.PortalGISRange.mount($('[data-gis-range]'));
   $('[data-gis-operation]').onchange=()=>{
    const op=$('[data-gis-operation]').value,output=$('[data-gis-output-name]');
    if(op==='merge')$('[data-gis-input-scope]').value='all';
    if(!nativeOps.has(op)&&!root.PortalLayers.layers.get($('[data-gis-inputs]').value)?.cfg.nativeSource)$('[data-gis-execution]').value='browser';
    if(Object.values(labels).includes(output.value))output.value=labels[op];
    update();if(maskOps.includes(op))rangeWidget.setKind(op==='extract-box'?'box':'mask');
   };
   $('[data-gis-merge-list]').onchange=update;$('[data-gis-execution]').onchange=update;
   $('[data-gis-inputs]').onchange=()=>{
    if(!nativeOps.has($('[data-gis-operation]').value)&&!root.PortalLayers.layers.get($('[data-gis-inputs]').value)?.cfg.nativeSource)$('[data-gis-execution]').value='browser';
    update();
   };
   $('[data-gis-input-scope]').onchange=update;$('[data-gis-predicate]').onchange=update;
   dialog.querySelector('[data-gis-close]').onclick=()=>{controller?.abort();dialog.close();};dialog.addEventListener('cancel',()=>controller?.abort());$('[data-gis-cancel]').onclick=()=>controller?.abort();dialog.querySelector('form').onsubmit=e=>{e.preventDefault();run();};
  }
  if(busy)return;const items=candidates(),preferred=active()?.id;$('[data-gis-inputs]').innerHTML=items.map(l=>'<option value="'+l.id+'" '+(l.id===preferred?'selected':'')+'>'+esc(l.cfg.name)+'</option>').join('');$('[data-gis-merge-list]').innerHTML=items.map(l=>'<label><input type="checkbox" data-gis-merge-input value="'+esc(l.id)+'" '+(l.id===preferred?'checked':'')+'><span data-i18n-ignore>'+esc(l.cfg.name)+'</span></label>').join('');$('[data-gis-operation]').value=operation;$('[data-gis-execution]').value=active()?.cfg.nativeSource?'native':'browser';$('[data-gis-native-crs]').value=root.PortalTasks?.defaultMeasurementCRS(root.PortalDataWorkspace.area()?root.PortalDataWorkspace.range():null)||'EPSG:6933';$('[data-gis-input-scope]').value=operation==='merge'?'all':options.mode||root.PortalDataWorkspace.defaultMode(active());$('[data-gis-predicate]').value=root.PortalStudyRelations.check(options.predicate);$('[data-gis-output-name]').value=labels[operation]||'GIS result';$('[data-gis-progress]').textContent='';rangeWidget.update();rangeWidget.setKind(operation==='extract-box'?'box':root.PortalDataWorkspace.area()?'saved':'box');update();if(!dialog.open)dialog.showModal();
 }
 async function run(){
  if(busy)return;controller=new AbortController();busy=true;const signal=controller.signal;let taskId=null;
  dialog.querySelectorAll('input,select,button[type=submit]').forEach(el=>el.disabled=true);$('[data-gis-cancel]').hidden=false;
  try{
   const ids=inputIds(),sources=ids.map(id=>root.PortalLayers.layers.get(id));if(!sources.length||sources.some(l=>!l))throw Error('Choose an input layer.');
   const op=$('[data-gis-operation]').value,scope=$('[data-gis-input-scope]').value,range=maskOps.includes(op)?await rangeWidget.resolve(signal):null;
   if(op==='merge'&&sources.length<2)throw Error('Choose at least two layers to merge.');
   if($('[data-gis-execution]').value==='native'){if(!nativeOps.has(op))throw Error('This operation runs in a browser workset. Choose Browser or another native operation.');await root.PortalTasks.openProcessing(sources[0],op,{mode:scope,layers:sources,range,signal,parameters:op==='buffer'?{distanceMetres:Number($('[data-gis-distance]').value),measurementCRS:$('[data-gis-native-crs]').value.trim()}:{},name:$('[data-gis-output-name]').value.trim()||labels[op]});dialog.close();return;}
   if(sources.some(l=>l.cfg.nativeSource))throw Error('The bounded preview cannot be a browser processing input. Choose the local engine.');
   if(root.PortalTasks&&op!=='select-location')taskId=await root.PortalTasks.startBrowser({operation:op,name:$('[data-gis-output-name]').value.trim()||labels[op],source:sources[0],range:range||(scope==='area'?root.PortalDataWorkspace.range():null),cancel:()=>controller.abort(),estimate:{sourceRows:sources.reduce((n,l)=>n+(l.data?.features?.length||0),0),exact:false}});
   if(op==='select-location'){
    const src=sources[0],ownData=src.data,pool=await root.PortalDataWorkspace.records(src,scope,{signal}),items=await root.PortalGISCore.filterAsync(pool,range.mask,$('[data-gis-predicate]').value,signal);if(src.data!==ownData||root.PortalLayers.layers.get(src.id)!==src)throw Error('The input data changed. Select again.');root.PortalLayers.selectLayer(src.id);root.PortalGISSelection.set(src,items,'replace');root.PortalInventory.openTable(src.id,{scope:'loaded',selectedOnly:true});$('[data-gis-progress]').textContent=items.length+' selected records';return;
   }
   const inputs=[];for(let i=0;i<sources.length;i++){$('[data-gis-progress]').textContent='Reading input '+(i+1)+' / '+sources.length;inputs.push(await root.PortalDataWorkspace.capture(sources[i],{mode:scope,signal}));}
   const data=await root.PortalGISCore.process(inputs,op,{range,field:$('[data-gis-dissolve-field]').value,distance:Number($('[data-gis-distance]').value),signal});
   if(signal.aborted||sources.some(l=>root.PortalLayers.layers.get(l.id)!==l))throw new DOMException('The input changed. Run the operation again.','AbortError');
   const l=await add(data,$('[data-gis-output-name]').value.trim()||labels[op]);$('[data-gis-progress]').textContent=data.features.length.toLocaleString('en-US')+' output records'+(data.provenance.limited?' · partial coverage':'');root.PortalInventory.openTable(l.id,{scope:'loaded'});notify(data.provenance.limited?'Output added with partial source coverage.':'GIS output layer added.');if(taskId)await root.PortalTasks.finishBrowser(taskId,l);
  }catch(error){if(taskId)await root.PortalTasks.failBrowser(taskId,error);$('[data-gis-progress]').textContent=error.message||'The operation failed.';}
  finally{busy=false;dialog.querySelectorAll('input,select,button[type=submit]').forEach(el=>el.disabled=false);$('[data-gis-cancel]').hidden=true;update();}
 }
 function nativeSelectionBounds(l,selection=root.PortalNativeResults?.selection(l)){
  const b=selection?.bounds;
  if(!root.PortalNativeResults?.supported(l)||!selection?.selectionId||!selection.count)return null;
  if(!Array.isArray(b)||b.length!==4||!b.every(Number.isFinite))return null;
  return b[0]>=-180&&b[2]<=180&&b[1]>=-90&&b[3]<=90&&b[0]<=b[2]&&b[1]<=b[3]?b:null;
 }
 function refreshZoomAction(){
  const button=$('[data-gis-action="zoom-selection"]'),l=root.PortalLayers?.active;if(!button)return;
  let reason='';
  if(l?.cfg.nativeSource){
   if(!nativeSelectionBounds(l))reason='The local engine has no verified map extent for this selection.';
  }else if(!l||!root.PortalGISSelection?.count(l))reason='Select original records first.';
  else if(!root.PortalGISSelection.features(l).some(f=>f.geometry))reason='The selected records have no map geometry.';
  button.disabled=!!reason;button.title=reason?(root.PortalI18n?.t(reason)||reason):'';
 }
 function zoomSelection(l,{records,nativeSelection}={}){
  if(!l||root.PortalLayers.layers.get(l.id)!==l)throw Error('Choose a layer first.');
  let bounds;
  if(l.cfg.nativeSource){
   bounds=nativeSelectionBounds(l,nativeSelection);
   if(!bounds)throw Error('The local engine has no verified map extent for this selection.');
  }else{
   const selected=records||root.PortalGISSelection.features(l);
   if(!selected.length)throw Error('Select original records first.');
   bounds=root.PortalGISCore.extent(selected);
   if(!bounds.every(Number.isFinite))throw Error('The selected records have no map geometry.');
  }
  if(!l.visible)root.PortalLayers.setStyle(l.id,{visible:true});
  if(root.PortalLayers.active!==l)root.PortalLayers.selectLayer(l.id);
  return root.PortalLayers.fitFeatureBounds(bounds);
 }
 async function selectedLayer(remaining=false,l=active(),records){
  if(l?.cfg.nativeSource)return root.PortalNativeResults.newLayer(l,{inverse:remaining});
  const selected=records||root.PortalGISSelection.features(l);if(!selected.length)throw Error('Select original records first.');
  let snapshot;
  if(remaining||records){
   const excluded=remaining?new Set(selected):null,items=excluded?l.data.features.filter(f=>!excluded.has(f)):selected;
   if(!items.length)throw Error('No matching records. No output layer was added.');
   if(items.length>root.PortalGISCore.limits.records)throw Error('This operation exceeds 20,000 records. Choose a smaller input.');
   snapshot=await root.PortalGISCore.capture(l,{selected:items});
   const contract=root.PortalDataWorkspace.inputContract(l,remaining?'unselected':'selection',items);
   snapshot.provenance={...snapshot.provenance,capturedAt:contract.createdAt,scope:remaining?'unselected-original-records':'selected-original-records',scopeLabel:remaining?'Unselected original records':'Selected original records',featureCount:items.length,vertexCount:items.reduce((n,f)=>n+root.PortalAnalysisData.vertices(f.geometry),0),inputContract:contract};
  }else snapshot=await root.PortalDataWorkspace.capture(l,{mode:'selection'});
  const result=root.PortalGISCore.result(snapshot.features,[snapshot],remaining?'extract-unselected':'selected-to-layer');const next=await add(result,l.cfg.name+(remaining?' · unselected':' · selected'));root.PortalInventory.openTable(next.id,{scope:'loaded'});return next;
 }
 function attributeQuery(){
  const l=active();if(l?.cfg.nativeSource){root.PortalTasks.openNativeTable(l).catch(e=>notify(e.message));return;}if(!root.PortalDataWorkspace.ready(l)){root.PortalAnalysisLayers?.open(l);return;}
  if(!queryDialog){queryDialog=document.createElement('dialog');queryDialog.id='gis-attribute-selection';queryDialog.className='gis-dialog';queryDialog.innerHTML='<header><h2 data-i18n>Select by attribute</h2><button type="button" data-query-close aria-label="Close" data-i18n-aria-label>×</button></header><form class="gis-dialog-body"><label><span data-i18n>Field</span><select data-query-field></select></label><label><span data-i18n>Comparison</span><select data-query-op><option value="eq">=</option><option value="ne">≠</option><option value="gt">&gt;</option><option value="ge">≥</option><option value="lt">&lt;</option><option value="le">≤</option><option value="contains" data-i18n>Contains text</option><option value="is-null" data-i18n>Is null</option><option value="missing" data-i18n>Field not provided</option><option value="empty" data-i18n>Is empty text</option></select></label><label><span data-i18n>Value</span><input data-query-value></label><label><span data-i18n>Selection mode</span><select data-query-mode><option value="replace" data-i18n>Replace selection</option><option value="add" data-i18n>Add to selection</option><option value="subtract" data-i18n>Remove from selection</option><option value="intersect" data-i18n>Keep common selection</option></select></label><p data-query-message role="status" data-i18n-system></p><button type="submit" data-i18n>Select records</button></form>';document.body.append(queryDialog);queryDialog.querySelector('[data-query-close]').onclick=()=>queryDialog.close();}
  queryDialog.querySelector('[data-query-field]').innerHTML=l.fields.map(f=>'<option>'+esc(f)+'</option>').join('');
  queryDialog.querySelector('form').onsubmit=e=>{e.preventDefault();try{if(root.PortalLayers.layers.get(l.id)!==l)throw Error('The layer changed. Open the tool again.');const field=queryDialog.querySelector('[data-query-field]').value,op=queryDialog.querySelector('[data-query-op]').value,value=queryDialog.querySelector('[data-query-value]').value,items=l.data.features.filter(f=>root.PortalGISCore.compare(Object.hasOwn(f.properties||{},field)?f.properties[field]:undefined,op,value));root.PortalGISSelection.set(l,items,queryDialog.querySelector('[data-query-mode]').value);queryDialog.querySelector('[data-query-message]').textContent=items.length.toLocaleString()+' matching records';}catch(error){queryDialog.querySelector('[data-query-message]').textContent=error.message;}};if(!queryDialog.open)queryDialog.showModal();
 }
 async function layerAction(action){const result=await root.PortalLayerActions.run(action,active());if(action==='duplicate-layer'&&result)lastResult=result.id;return result;}
 async function action(name,{layer=active(),records}={}){closeMenus();try{
  if(name==='zoom-selection')return zoomSelection(layer,{records});
  if(root.PortalLayerActions&&['zoom-layer','rename-layer','duplicate-layer','extent-layer','layer-up','layer-down','remove-layer','table','load-range','processing'].includes(name)){const result=await root.PortalLayerActions.run(name,active());if(name==='duplicate-layer'&&result)lastResult=result.id;return result;}
  const nativeLayer=layer;if(nativeLayer?.cfg.nativeSource){if(name==='select-location'){notify(root.PortalI18n.t('Local engine selection includes every record touching or overlapping the drawn polygon. Other relationships require a browser workset.'));root.PortalGISSelection.start('polygon');return;}if(name==='selection-table')return await root.PortalTasks.openNativeTable(nativeLayer,{selectedOnly:true});if(name==='export-selected-geojson'||name==='export-selected-csv'){const selected=root.PortalNativeResults.selection(nativeLayer);if(!selected?.count)throw Error('Select records in the complete native result first.');return await root.PortalNativeEngine.download(nativeLayer.cfg.nativeSource.jobId,name.endsWith('csv')?'csv':'geojson',{selectionId:selected.selectionId});}if(name==='select-all'||name==='invert-selection')return await root.PortalNativeResults.select(nativeLayer,{mode:name==='select-all'?'replace':'invert',...(name==='select-all'?{query:{}}:{})});}
  if(name==='processing')return open();if(labels[name])return open(name);if(name==='attribute-select')return attributeQuery();if(name==='selected-new')return await selectedLayer(false,layer,records);if(name==='unselected-new')return await selectedLayer(true,layer);
  const l=layer;if(['selection-table','export-selected-geojson','export-selected-csv'].includes(name)){if(!l||!(records||root.PortalGISSelection.features(l)).length)throw Error('Select original records first.');if(name==='selection-table')return root.PortalInventory.openTable(l.id,{scope:'loaded',selectedOnly:true});return root.PortalInventory.exportSelection(l,name==='export-selected-csv'?'csv':'geojson',records);}
  if(name==='clear-selection'){root.PortalGISSelection.clear();return;}if(name==='select-all'||name==='invert-selection'){if(!l||l.cfg.nativeSource||!root.PortalInventory.tableData.supportsLoaded(l))throw Error('Load an original analysis layer first.');root.PortalGISSelection.set(l,name==='select-all'?l.data.features:l.data.features.filter(f=>!root.PortalGISSelection.has(l,f)),'replace');return;}
  if(name==='undo-result'){if(lastResult&&root.PortalLayers.layers.has(lastResult)){root.PortalLayers.remove(lastResult);lastResult=null;}return;}
  if(name==='load-range'){root.PortalDataWorkspace.open({layer:l});return;}if(name==='table'){if(l&&(l.cfg.nativeSource||root.PortalInventory.tableData.supportsLoaded(l)))root.PortalInventory.openTable(l.id,{scope:'loaded'});else root.PortalInventory.toggleTable();return;}
  return await layerAction(name);
 }catch(error){notify(error.message||String(error));}}
 document.addEventListener('click',event=>{const select=event.target.closest('[data-gis-select]'),b=event.target.closest('[data-gis-action]');if(select){closeMenus();root.PortalGISSelection.start(select.dataset.gisSelect);}if(b)action(b.dataset.gisAction);});
 document.addEventListener('portal-bulk-selection-changed',()=>{if(dialog?.open)reviewInputs();});document.addEventListener('portal-data-context-changed',()=>{if(dialog?.open)reviewInputs();});document.addEventListener('portal-language-changed',()=>{if(dialog?.open&&!busy)update();});
 for(const event of ['portal-ready','portal-bulk-selection-changed','portal-native-engine-changed','portal-language-changed'])document.addEventListener(event,refreshZoomAction);
 if(root.portal?.ready)refreshZoomAction();
 root.PortalGIS={add,open,run,action,selectedLayer,zoomSelection,nativeSelectionBounds,labels,setInputMode:mode=>{if(dialog){$('[data-gis-input-scope]').value=mode;update();}},get busy(){return busy;}};
})(globalThis);
