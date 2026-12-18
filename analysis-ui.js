/* User-facing statistics and charts; each action binds an independent source input. */
(function(root){
  'use strict';
  const A=()=>root.PortalAnalysisData,$=id=>document.getElementById('analysis-'+id),nativeSchemas=new WeakMap(),inputOrigins=new WeakMap(),chartOrigins=new WeakMap();
  const native=l=>!!l?.cfg?.nativeSource;
  const esc=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  const fmt=(v,d=1)=>v===null||v===undefined?'—':Number(v).toLocaleString('en-US',{maximumFractionDigits:d});
  const storage='usbf-analysis-options-v2',objects=new WeakMap(),jobs=new WeakMap();
  let dialog,tab='stats',snapshot=null,summary=null,lastStats=null,lastChart=null,lastResult=null,binding=null;
  let controller=null,busy=false,initialized=false,objectSequence=0,activeJob=Promise.resolve(),autoPending=false,lastError='',fieldChartKind=null,generation=0;
  const operationLabels={buffer:'Surrounding area',filter:'Select by spatial relationship',clip:'Trim outlines to an area',intersect:'Compare overlapping areas',aggregate:'Summarize by area',measure:'Add area and boundary length',centroid:'Create center points'};
  let preferences={};
  try{const stored=JSON.parse(localStorage.getItem(storage)||'{}');if(stored&&typeof stored==='object'&&!Array.isArray(stored))preferences=stored;}catch(e){}
  function remember(){try{preferences={...preferences,chartOptions:{...preferences.chartOptions,[$('chart-kind').value]:{field:$('chart-field').value,y:$('chart-y').value,group:$('chart-group').value}},scope:$('scope').value,numeric:$('numeric-field').value,category:$('group-field').value,chartKind:$('chart-kind').value,chartField:$('chart-field').value,chartY:$('chart-y').value,chartGroup:$('chart-group').value,operation:$('operation').value,distance:$('distance').value};localStorage.setItem(storage,JSON.stringify(preferences));}catch(e){}}
  function identity(object){if(!object||typeof object!=='object')return null;if(!objects.has(object))objects.set(object,++objectSequence);return objects.get(object);}
  function selectedKey(selection){const id=selection?.feature?.properties?.usbf_id;return [selection?.layer,id!==null&&id!==undefined&&String(id).trim()!==''?String(id):identity(selection?.feature)];}
  function layer(){return root.PortalLayers?.layers.get($('layer')?.value);}
  function studyLayer(){return root.PortalLayers?.layers.get($('study-area')?.value);}
  function available(){const l=layer(),engine=root.PortalNativeEngine?.status(),nativeReady=native(l)&&tab==='chart'&&engine?.connected&&engine.information?.capabilities?.resultCharts&&(engine.information.workspace?.id||engine.information.workspaceId)===l.cfg.nativeSource.workspaceId;return !!(nativeReady||root.PortalDataWorkspace?.ready(l))&&($('scope').value!=='selection'||root.PortalGISSelection.count(l)>0)&&($('scope').value!=='area'||!!root.PortalDataWorkspace.area());}
  function bounds(){const b=root.portal?.map.getBounds();return b?[b.getWest(),b.getSouth(),b.getEast(),b.getNorth()]:null;}
  function inputBinding(){
    const l=layer();if(!l)return '';const mode=$('scope').value,area=mode==='area'?root.PortalDataWorkspace.area():null;
    return JSON.stringify([l.id,identity(l.data),l.cfg.nativeSource||null,native(l)?Boolean(root.PortalNativeEngine?.status().connected):null,l.data?.features.length,mode,mode==='selection'?(native(l)?root.PortalNativeResults.selection(l):root.PortalGISSelection.features(l).map(identity)):null,area?[area.id,identity(area.data)]:null]);
  }
  function fieldLabel(key){
    if(native(layer())&&!['$area_m2','$length_m'].includes(key))return String(key);
    if(key==='$area_m2')return snapshot?.provenance.featureRole==='buildings'?'Footprint area · m²':'Area · m²';
    if(key==='$length_m')return 'Boundary length · m';
    if(snapshot?.provenance.featureRole!=='buildings'&&key==='height_m')return 'Height · m';
    if(root.PortalExplorer?.fieldLabel)return root.PortalExplorer.fieldLabel(key);
    const names={height_m:'Building height · m',height:'Original height value',render_height:'Building height · m',source:'Footprint source',bf_source:'Footprint source',state:'State',usbf_id:'Building ID',modified:'Footprint change'};
    return names[key]||String(key).replace(/_/g,' ').replace(/^./,c=>c.toUpperCase());
  }
  function sourceNote(l){if(native(l))return 'Charts scan the complete local result or its exact selected records. Only chart summaries enter the browser.';return root.PortalDataWorkspace?.ready(l)?'Fixed workset. Map movement, visibility and style filters do not change analysis records.':'Create a fixed analysis workset in Data & scope first.';}
  function scopeLabel(p){return p.inputContract?p.scopeLabel:p.scopeLabel||'Explicit input records';}
  function featureWord(s=snapshot){return s?.provenance.featureRole==='buildings'?'buildings':'features';}
  function save(name,data,type){const u=URL.createObjectURL(data instanceof Blob?data:new Blob([data],{type})),a=document.createElement('a');a.href=u;a.download=name;a.click();setTimeout(()=>URL.revokeObjectURL(u),30000);}
  function csv(rows){return rows.map(row=>row.map(v=>{let s=v===null||v===undefined?'':typeof v==='object'?JSON.stringify(v):String(v);if(typeof v==='string'&&/^\s*[=+@-]/.test(s))s="'"+s;return '"'+s.replace(/"/g,'""')+'"';}).join(',')).join('\r\n');}
  const overBudget=s=>/1,500|50,000 feature pairs|20,000 records|too many (?:separate polygons|buildings)|vertices|geometry budget|analysis limits|exceeds.*records|more.*records/i.test(s);
  const noRecords=s=>/no (?:workset |selected )?records|no features|no data in/i.test(s);
  const ui=s=>root.PortalI18n?.t(s)||s;
  let scopeHandoff=null;
  function friendlyError(error){
    const s=error?.message||'The tool could not finish. Try again.';
    if(error?.name==='AbortError')return 'Cancelled.';
    if(overBudget(s))return 'This input exceeds the browser calculation limit. Choose fewer records in this dataset or use the original file in a local task.';
    if(/finish loading|fresh snapshot/i.test(s))return 'Buildings are still loading. Wait a moment, then try again.';
    if(noRecords(s))return 'This dataset has no records in the chosen scope. Choose a different saved area or select records from this dataset.';
    if(/Original vector geometry|display fragments|PMTiles\/MVT/i.test(s))return 'This layer shows display tiles. Add the original outlines to count buildings, measure areas or use spatial tools.';
    if(/invalid geometry|invalid.*coordinates|unsupported.*geometry/i.test(s))return 'Some outlines cannot be used by this tool. Try another area or check the original file.';
    if(/EPSG:4326/i.test(s))return 'The coordinates do not match the map. Check the source coordinate system when adding this file.';
    if(/complete loaded GeoJSON|reference.*polygon|zone.*polygon/i.test(s))return 'Choose a study-area polygon, or use the current map area.';
    return s;
  }
  function message(text,error=false){$('message').textContent=text;$('message').classList.toggle('analysis-error',error);$('message').hidden=!text;$('return-map').hidden=!error;}
  function updateRepairs(){
    const box=$('scope-repairs'),l=layer(),D=root.PortalDataWorkspace,scope=$('scope').value;
    const usable=!!l&&(D.ready(l)||native(l)),area=D.area(),count=l?root.PortalGISSelection.count(l):0;
    const needsArea=scope==='area'&&!area,needsSelection=scope==='selection'&&!count;
    box.hidden=busy||!usable||!(overBudget(lastError)||noRecords(lastError)||needsArea||needsSelection);
    if(box.hidden)return;
    $('repair-hint').textContent=ui(needsArea?'Choose or save a boundary, then return here to review the input.':needsSelection?'Select records from this dataset, then return here to review them.':'Review the input count before running the calculation again.');
    const existing=$('repair-area');existing.hidden=!area||scope==='area';
    if(!existing.hidden)existing.textContent=ui('Use saved area')+' · '+area.cfg.name;
    const selected=$('repair-selection');selected.hidden=!count||scope==='selection';
    if(!selected.hidden)selected.textContent=ui('Use selected records')+' ('+count.toLocaleString()+')';
    $('repair-box').hidden=native(l)&&!root.PortalNativeResults?.supported(l);
    const engine=root.PortalNativeEngine?.status();
    const local=$('repair-native');local.hidden=!overBudget(lastError)||native(l)||scope==='selection'||!engine||engine.supported===false;
    if(!local.hidden)local.textContent=ui(engine.connected?'Choose an original file for a local task':'Connect local engine');
  }
  function chooseScope(value){
    $('scope').value=value;$('scope').dispatchEvent(new Event('change',{bubbles:true}));
    $('input-review').setAttribute('tabindex','-1');$('input-review').focus();
  }
  function clearHandoff(){scopeHandoff?.button.remove();scopeHandoff=null;}
  function refreshHandoff(){
    if(!scopeHandoff)return;
    const h=scopeHandoff,l=root.PortalLayers.layers.get(h.layer.id);
    if(root.PortalProjects?.current?.id!==h.projectId||l!==h.layer||l.data!==h.data){clearHandoff();return;}
    const a=root.PortalDataWorkspace.area(),n=root.PortalGISSelection.count(l),byArea=h.mode==='area';
    const valid=byArea?!!a:root.PortalLayers.active===l&&n>0;
    h.button.disabled=!valid;
    h.button.textContent=ui(byArea?'Return to analysis with this area':'Return to analysis with selected records')+(valid?' · '+(byArea?a.cfg.name:n.toLocaleString()):'');
  }
  function startHandoff(mode){
    const l=layer();if(!l)return;
    clearHandoff();dialog.close();
    if(mode==='area'){
      const data=l.data,project=root.PortalProjects.current.id,returnTab=tab;
      root.PortalDataWorkspace.open({layer:l,focus:'area',areaOnly:true,onArea:()=>{
        if(root.PortalProjects.current.id!==project||root.PortalLayers.layers.get(l.id)!==l||l.data!==data)return;
        open(returnTab,{layerId:l.id,scope:'area',auto:false});
        $('input-review').setAttribute('tabindex','-1');$('input-review').focus();
      }});
      return;
    }
    root.PortalLayers.selectLayer(l.id);root.PortalGISSelection.start('box');
    const mount=document.querySelector('.gis-selection-strip');
    const button=document.createElement('button');button.type='button';button.className='analysis-repair-return';button.dataset.analysisScopeReturn=mode;
    scopeHandoff={mode,button,layer:l,data:l.data,projectId:root.PortalProjects?.current?.id,tab};
    button.onclick=()=>{
      refreshHandoff();const h=scopeHandoff;if(!h||h.button.disabled)return;
      clearHandoff();if(mode==='selection')root.PortalGISSelection.cancel();else root.PortalDataWorkspace.hide();
      open(h.tab,{layerId:l.id,scope:mode,auto:false});$('input-review').setAttribute('tabindex','-1');$('input-review').focus();
    };
    mount.append(button);refreshHandoff();
  }
  function updateFreshness(){
    if(!dialog)return;
    const changed=!!(snapshot||summary?.kind==='count')&&binding!==inputBinding();$('changed').hidden=!changed;
    if(changed)$('changed').textContent=summary?.kind==='count'?'The input changed. Count the records again.':'The input records or saved study area changed. Prepare a fresh snapshot before using the result.';
  }
  function setBusy(on){
    busy=on;dialog.setAttribute('aria-busy',String(on));
    dialog.querySelectorAll('button:not([data-analysis-close]):not([data-analysis-cancel]),select,input').forEach(el=>el.disabled=on);
    $('cancel').hidden=!on;if(on)$('scope-repairs').hidden=true;
    if(!on){updateScope();updateOperation();updateButtons();updateFreshness();}
  }
  function aborted(){const error=Error('Cancelled.');error.name='AbortError';return error;}
  function currentJob(signal){const own=jobs.get(signal);if(!own||own.generation!==generation||signal.aborted)throw aborted();return own;}
  function inputFor(signal){const own=currentJob(signal);if(!own.snapshot)throw Error('Choose a dataset first.');return own.snapshot;}
  function invalidate(){generation++;controller?.abort();}
  function cancel(options={}){autoPending=false;invalidate();if(options.clear)clearSnapshot();return activeJob;}
  function job(task){
    if(busy)return activeJob;
    controller=new AbortController();const own=controller,token=++generation;
    jobs.set(own.signal,{generation:token,snapshot,binding});setBusy(true);lastError='';message('Calculating…');
    activeJob=(async()=>{try{await task(own.signal);if(token===generation&&!own.signal.aborted)message('');}catch(e){own.abort();if(token===generation){lastError=e.message||String(e);message(friendlyError(e),e.name!=='AbortError');}}finally{if(controller===own){controller=null;setBusy(false);maybeAuto();}}})();
    return activeJob;
  }
  function progress(done,total){if(Number.isFinite(done)&&Number.isFinite(total)&&total>0)message('Calculating… '+Math.round(done/total*100)+'%');}
  function clearProducts(){summary=null;lastStats=null;lastChart=null;lastResult=null;$('overview').innerHTML='';$('stats-result').innerHTML='';$('geometry-result').innerHTML='';$('chart-result').innerHTML='';$('spatial-result').innerHTML='';}
  function clearSnapshot(){invalidate();lastError='';message('');snapshot=null;binding=null;clearProducts();$('snapshot').hidden=true;$('changed').hidden=true;updateButtons();}
  function fieldsForSource(){
    const l=layer();if(!l)return [];if(native(l))return (nativeSchemas.get(l)?.columns||[]).filter(c=>c.scalar).map(c=>c.name);
    return Array.from(new Set([...(l.fields||[]),...l.data?.features.slice(0,200).flatMap(f=>Object.keys(f.properties||{}))||[]]));
  }
  function fillSelect(id,options,preferred){
    const el=$(id),old=el.value,wanted=preferred??old;
    el.innerHTML=options.map(([v,text])=>'<option value="'+esc(v)+'"'+(v===wanted?' selected':'')+'>'+esc(id==='scope'||v==='__area__'||v==='__zones__'||String(v).startsWith('$')?root.PortalI18n.t(text):text)+'</option>').join('')||'<option value="">'+(id==='layer'?'No data added':id==='numeric-field'?'No numeric values':'No suitable field')+'</option>';
    if(options.some(o=>o[0]===wanted))el.value=wanted;
  }
  function fieldOptions(keys){
    const source=layer(),building=source&&!native(source)&&(snapshot?snapshot.provenance.featureRole==='buildings':A().isBuildingLayer(source));
    return keys.map(key=>{
      // Numeric analysis reads source values, including raw date epochs.
      const alias=building?root.PortalExplorer?.fieldLabel(key,null,true):null;
      return [key,alias&&alias!==key?alias+' ('+key+')':key];
    });
  }
  function valueFields(){
    const c=A().capabilities(layer()),names=snapshot?snapshot.fields:fieldsForSource();
    const numeric=native(layer())?names.filter(name=>{const c=nativeSchemas.get(layer())?.columns.find(c=>c.name===name);return c?.numeric||['height_m','height','height_roof','height_meters','height_metres'].includes(name);}):snapshot?A().numericFields(snapshot):names.filter(k=>['height_m','height','render_height'].includes(k)||layer()?.data?.features.some(f=>A().number(f.properties?.[k])!==null));
    const options=fieldOptions(numeric);
    if(c.geometryAnalysis||native(layer()))options.push(['$area_m2',fieldLabel('$area_m2')],['$length_m',fieldLabel('$length_m')]);
    if(!options.length&&c.attributePreview)return fieldOptions(names);
    return options;
  }
  function populateFields(){
    const choices=valueFields(),names=fieldOptions(snapshot?snapshot.fields:fieldsForSource()),l=layer();
    const bestHeight=l?.heightField&&choices.some(o=>o[0]===l.heightField)?l.heightField:choices.find(o=>o[0]==='height_m')?.[0];
    const preferredNumeric=$('numeric-field').value||preferences.numeric||bestHeight||(choices.some(o=>o[0]==='$area_m2')?'$area_m2':choices[0]?.[0]);
    fillSelect('numeric-field',choices,preferredNumeric);
    const source=names.find(o=>['source','bf_source','geom_source','state'].includes(o[0]))?.[0];
    fillSelect('group-field',names,$('group-field').value||preferences.category||source);
    fillSelect('chart-group',names,$('chart-group').value||preferences.chartGroup||source);
    fillSelect('chart-y',choices,$('chart-y').value||preferences.chartY||bestHeight||choices[1]?.[0]||choices[0]?.[0]);
    updateChartFields();
  }
  function refreshLayers(){
    if(!dialog)return;const layers=root.PortalLayers?.layers;if(!layers)return;
    const old=$('layer').value,selected=old&&layers.has(old)?old:root.PortalLayers.active?.id;
    fillSelect('layer',Array.from(layers.values()).filter(l=>root.PortalDataWorkspace.ready(l)||native(l)).map(l=>[l.id,l.cfg.name]),selected);
    const reference=$('reference').value;
    const areas=Array.from(layers.values()).filter(l=>{const c=A().capabilities(l);return c.wholeLayer&&c.geometryAnalysis&&l.data?.features.length&&l.data.features.every(f=>['Polygon','MultiPolygon'].includes(f.geometry?.type));}),oldArea=$('study-area').value;
    fillSelect('reference',[['__area__','Saved study area'],...(root.PortalDataWorkspace.areas().length?[['__zones__','All saved study areas']]:[]),...areas.map(l=>[l.id,l.cfg.name])],reference||'__area__');
    fillSelect('study-area',areas.map(l=>[l.id,l.cfg.name]),oldArea||areas.find(l=>l.data?.provenance?.role==='user-drawing')?.id);
    if((old&&old!==$('layer').value)||($('scope').value==='study-area'&&oldArea&&!layers.has(oldArea))){clearSnapshot();autoPending=tab==='stats'&&dialog.open;}
    updateScope();if(!snapshot)populateFields();updateFreshness();maybeAuto();
  }
  let scopeReview=0,scopeReviewController;
  function updateScope(){
    if(!dialog||busy)return;
    const l=layer(),D=root.PortalDataWorkspace,previous=$('scope').value;
    $('purpose').innerHTML=root.PortalLayerPurpose?.analysisMarkup(l)||'';$('source-note').textContent=sourceNote(l);$('tile-preview').hidden=true;$('original-data').hidden=false;$('original-data').textContent='Manage data & scope';$('return-map').hidden=!lastError;
    fillSelect('scope',[['layer','All workset records'],['selection','Selected workset records'],['area','Workset records in saved study area']],['layer','selection','area'].includes(previous)?previous:(D.defaultMode(l)==='selection'?'selection':'layer'));
    updateOperation();$('study-wrap').hidden=true;$('study-note').hidden=true;$('capture').disabled=!available();$('scope').disabled=!D.ready(l)&&!native(l);updateButtons();
    scopeReviewController?.abort();
    const revision=++scopeReview,review=$('input-review');if(native(l)){const state=root.PortalNativeEngine.status(),count=$('scope').value==='selection'?root.PortalNativeResults.count(l):nativeSchemas.get(l)?.records??l.cfg.nativeSource.recordCount;review.textContent=l.cfg.name+' · '+(l.cfg.nativeSource.format||'GeoParquet')+'\n'+root.PortalI18n.t(D.recordLabel($('scope').value))+' · '+($('scope').value==='area'?root.PortalI18n.t('The saved area count is calculated when preparing input.'):Number(count||0).toLocaleString('en-US')+' '+root.PortalI18n.t('input records'))+'\n'+root.PortalI18n.t(state.connected?'Complete local data · original values are retained':'Connect the workspace containing the full native result.');return;}if(!D.ready(l)){review.textContent='Create a fixed analysis workset in Data & scope first.';return;}
    scopeReviewController=new AbortController();review.textContent=ui('Counting input records…');
    A().countRecords(l,$('scope').value,{signal:scopeReviewController.signal}).then(count=>{if(revision===scopeReview)review.textContent=l.cfg.name+' · '+D.describe(l).format+'\n'+root.PortalI18n.t(D.recordLabel($('scope').value))+' · '+count.toLocaleString('en-US')+' '+root.PortalI18n.t('input records')+'\n'+root.PortalI18n.t(D.coverage(l));}).catch(e=>{if(revision===scopeReview)review.textContent=e.message;});
  }
  function updateButtons(){
    if(!dialog||busy)return;
    updateRepairs();
    const can=available(),c=A().capabilities(layer());
    $('count').disabled=!can;
    $('run-stats').disabled=!can||native(layer())||!$('numeric-field').value;$('run-groups').disabled=!can||native(layer())||!$('group-field').value;
    $('run-geometry').disabled=!can||native(layer())||!c.geometryAnalysis;$('run-chart').disabled=!can||!$('chart-field').value;
    $('run-spatial').disabled=!can||native(layer())||!c.geometryAnalysis;$('snapshot-download').disabled=!snapshot;
    $('stats-download').disabled=!lastStats&&!summary;$('chart-svg').disabled=!lastChart;$('chart-csv').disabled=!lastChart;$('chart-png').disabled=!lastChart;
    $('data-download').hidden=!snapshot?.provenance.studyArea;$('data-download').disabled=!snapshot?.provenance.studyArea||!snapshot.capabilities.geometryAnalysis;
    $('spatial-add').disabled=!lastResult?.features.length;$('spatial-download').disabled=!lastResult;
    const addButton=dialog.querySelector('[data-analysis-add-result]');if(addButton)addButton.disabled=!lastResult?.features.length;
  }
  function switchTab(name){
    tab=['analysis','spatial'].includes(name)?'spatial':['chart','charts'].includes(name)?'chart':'stats';
    dialog.querySelectorAll('[data-analysis-tab]').forEach(b=>{b.setAttribute('aria-selected',String(b.dataset.analysisTab===tab));b.tabIndex=b.dataset.analysisTab===tab?0:-1;});
    ['stats','chart','spatial'].forEach(t=>$('panel-'+t).hidden=t!==tab);
    $('count').hidden=tab!=='stats';
    $('count').disabled=busy||!available();
    $('capture').textContent=tab==='stats'?'Calculate detailed statistics':'Prepare input snapshot';
    root.PortalI18n?.refresh($('capture'));
  }
  function renderSnapshot(){
    const p=snapshot.provenance,word=featureWord(),count=p.fragmentCount!==undefined?fmt(p.fragmentCount,0)+' display '+(p.fragmentCount===1?'sample':'samples'):fmt(p.featureCount,0)+' '+(p.featureCount===1?word.replace(/s$/,''):word);
    $('snapshot').hidden=false;$('snapshot-name').textContent=p.name;$('snapshot-scope').textContent=p.inputContract?.recordMode&&root.PortalI18n.locale==='zh-CN'?ui(root.PortalDataWorkspace.recordLabel(p.inputContract.recordMode))+' · '+fmt(p.featureCount,0)+' '+ui('input records'):count+' · '+scopeLabel(p);
    if(p.processingArea?.label)$('snapshot-scope').append(' · '+p.processingArea.label);
    $('snapshot-time').textContent=root.PortalI18n.t('Data used')+': '+new Date(p.capturedAt).toLocaleString();$('snapshot-limit').hidden=!p.limited;
    $('snapshot-provenance').innerHTML=sourceFacts(p);populateFields();
  }
  function sourceFacts(p){
    const rows=[['Dataset',p.name],['Area',scopeLabel(p)],['Data used',new Date(p.capturedAt).toLocaleString()]];
    if(p.release?.updated)rows.push(['Published',new Date(p.release.updated).toLocaleString()]);
    if(p.sourceUrl)rows.push(['Source',p.sourceUrl]);
    if(p.selectionRule)rows.push(['Source coverage',typeof p.selectionRule==='string'?p.selectionRule:JSON.stringify(p.selectionRule)]);
    if(p.heightBasis)rows.push(['Height source',p.sourceDriver==='usbf'||p.sourceDriver==='gba'?'GlobalBuildingAtlas estimates':p.heightBasis]);
    if(p.studyArea){rows.push(['Study area',p.studyArea.name],['Included',p.studyArea.geometryRule]);if(p.studyArea.withinLoadedBounds===false)rows.push(['Area coverage','Part of this area is outside the loaded neighborhood']);}
    if(p.licenses?.length)rows.push(['Terms',p.licenses.join(' · ')]);
    if(p.lineage?.length)rows.push(['Based on',p.lineage.map(l=>l.name||l.scopeLabel||'Source data').join(' · ')]);
    return rows.map(([key,value])=>'<div><dt data-i18n>'+esc(key)+'</dt><dd data-i18n-ignore>'+esc(value)+'</dd></div>').join('');
  }
  async function loadNativeSchema(l,signal){
    const ref=l.cfg.nativeSource,key=JSON.stringify(ref),existing=nativeSchemas.get(l);if(existing?.key===key)return existing;
    if(!root.PortalNativeEngine.status().information?.capabilities?.resultCharts)throw Error('Update the local engine to chart complete native results.');
    const check=await root.PortalNativeEngine.fileInfo(ref);if(!check.available)throw Error(check.reason);
    const schema=await root.PortalNativeEngine.chart(ref.jobId,{kind:'schema'},{signal});
    if(signal?.aborted||root.PortalLayers.layers.get(l.id)!==l||JSON.stringify(l.cfg.nativeSource)!==key)throw aborted();
    if(ref.sha256&&schema.sourceSha256!==ref.sha256)throw Error('The native source changed. Reopen the complete result before charting.');
    nativeSchemas.set(l,{...schema,key});return schema;
  }
  async function prepare(signal){
    const l=layer();if(!l)throw Error('Create a fixed analysis workset in Data & scope first.');
    const start=inputBinding(),sourceData=l.data,nativeSource=l.cfg.nativeSource?JSON.parse(JSON.stringify(l.cfg.nativeSource)):null,areaData=$('scope').value==='area'?root.PortalDataWorkspace.area()?.data:null,projectId=root.PortalProjects?.current?.id||null;let captured;
    if(native(l)){
      await loadNativeSchema(l,signal);const kind=root.PortalDataWorkspace.normalize($('scope').value),selected=await root.PortalDataWorkspace.nativeScope(l,kind),schema=nativeSchemas.get(l),area=kind==='area'?root.PortalDataWorkspace.range():null;
      if(signal.aborted||inputBinding()!==start)throw aborted();
      captured={features:[],fields:schema.columns.filter(c=>c.scalar).map(c=>c.name),nativeInput:{jobId:l.cfg.nativeSource.jobId,selectionId:selected.selectionId,sourceSha256:schema.sourceSha256},capabilities:{supported:true,nativeFull:true,geometryAnalysis:false,attributePreview:false},provenance:{name:l.cfg.name,capturedAt:new Date().toISOString(),scope:'native-full-result-aggregate',scopeLabel:root.PortalI18n.t(root.PortalDataWorkspace.recordLabel(kind)),featureCount:kind==='all'?schema.records:selected.count,spatialEligible:false,featureRole:l.cfg.dataRole==='buildings'?'buildings':'features',heightField:l.heightField||null,sourceSha256:schema.sourceSha256,execution:'native',limited:l.data?.provenance?.nativeJobStatus==='partial'||l.data?.provenance?.coverage?.requestComplete===false,licenses:Array.from(new Set([l.cfg.license,...(l.data?.provenance?.licenses||[])].filter(Boolean))),release:l.cfg.nativeSource.release||null,inputContract:{version:1,recordMode:kind,recordCount:kind==='all'?schema.records:selected.count,sourceRecordCount:schema.records,sourceSha256:schema.sourceSha256,...(area?{processingArea:area.meta}:{})}}};
    }else captured=await root.PortalDataWorkspace.capture(l,{mode:$('scope').value,signal});
    inputOrigins.set(captured,{projectId,layerId:l.id,sourceData,nativeSource,areaData,mode:root.PortalDataWorkspace.normalize($('scope').value),selectionId:captured.nativeInput?.selectionId||null});const own=currentJob(signal);if(binding!==start)clearProducts();own.snapshot=captured;own.binding=start;snapshot=captured;binding=start;renderSnapshot();return captured;
  }
  function metric(value,label,detail=''){return '<div class="analysis-metric"><strong>'+esc(value)+'</strong><span>'+esc(label)+'</span>'+(detail?'<small>'+esc(detail)+'</small>':'')+'</div>';}
  async function countRecords(signal){
    const l=layer(),mode=root.PortalDataWorkspace.normalize($('scope').value),start=inputBinding();
    const count=await A().countRecords(l,mode,{signal});
    currentJob(signal);
    if(start!==inputBinding())throw aborted();
    // A count carries no geometry snapshot. Keep previous geometry only for the same input.
    if(snapshot&&binding!==start){
      snapshot=null;clearProducts();$('snapshot').hidden=true;
    }
    const area=mode==='area'?root.PortalDataWorkspace.area():null;
    const scope=ui(root.PortalDataWorkspace.recordLabel(mode))+(area?' · '+area.cfg.name:'');
    const coverage=root.PortalDataWorkspace.coverage(l);
    const licenses=l.data?.provenance?.licenses||l.cfg.license||'';
    const provenance={name:l.cfg.name,scopeLabel:scope,capturedAt:new Date().toISOString(),licenses,coverage};
    binding=start;lastStats=null;summary={kind:'count',records:count,provenance};
    $('stats-result').textContent='';$('geometry-result').textContent='';
    $('overview').innerHTML=metric(fmt(count,0),ui('Input records'),scope);
    $('overview-note').textContent=ui(coverage);
    root.PortalWorkspaceActivity?.recordSummary({layerId:l.id,mode,summary:{records:count},coverage});
  }
  async function renderOverview(signal){
    const data=inputFor(signal),result=await A().overview(data,{signal,onProgress:progress});currentJob(signal);summary=result;
    if(summary.kind==='display-preview'){$('overview').innerHTML='<p class="analysis-note" data-i18n>These samples can describe displayed fields. They cannot give a building count or footprint area.</p>';return;}
    const word=summary.kind==='buildings'?'Buildings':'Features',h=summary.height;
    let html=metric(fmt(summary.records,0),word,scopeLabel(summary.provenance));
    if(h){const fraction=summary.records?h.valid/summary.records:0;html+=metric((fraction*100).toFixed(0)+'%','Have a height',fmt(h.valid,0)+' of '+fmt(summary.records,0));html+=metric(h.mean===null?'—':fmt(h.mean)+' m','Average height',h.median===null?'No supplied heights':'Median '+fmt(h.median)+' m');}
    if(summary.area)html+=metric(fmt(summary.area.sum/1000000,3)+' km²',summary.kind==='buildings'?'Total footprint area':'Total polygon area',fmt(summary.polygonRecords,0)+' polygons');
    $('overview').innerHTML='<div class="analysis-metrics">'+html+'</div>';
    const heightNote=summary.provenance.sourceDriver==='usbf'||summary.provenance.sourceDriver==='gba'?'Heights are estimates from GlobalBuildingAtlas.':h?'Missing height values are left out of height averages.':'No height field was supplied for this dataset.';
    $('overview-note').textContent=(summary.provenance.studyArea?'Counts and footprint areas use whole buildings touching or overlapping the study area. ':'')+heightNote;
  }
  function validateField(field,data=snapshot){if(!data||!field||!data.fields.includes(field)&&!['$area_m2','$length_m'].includes(field))throw Error('That field is no longer available. Choose another field.');}
  function table(headers,rows){return '<div class="analysis-table-wrap"><table><thead><tr>'+headers.map(h=>'<th>'+esc(h)+'</th>').join('')+'</tr></thead><tbody>'+rows.map(r=>'<tr>'+r.map(v=>'<td>'+esc(v)+'</td>').join('')+'</tr>').join('')+'</tbody></table></div>';}
  async function statistics(signal,requested){
    const data=inputFor(signal),field=requested||$('numeric-field').value;validateField(field,data);
    const stats=A().summarize(await A().valuesAsync(data,field,{signal,onProgress:progress}));currentJob(signal);
    lastStats={kind:'numeric',field,summary:stats,provenance:data.provenance};
    const names={observations:data.capabilities.attributePreview?'Display samples':'Features',valid:'With a value',missing:'No usable value',sum:'Total',mean:'Average',median:'Middle value (median)',min:'Lowest',max:'Highest',stddev:'Spread (standard deviation)'};
    $('stats-result').innerHTML='<h3>'+esc(fieldLabel(field))+'</h3>'+table(['Measure','Value'],Object.entries(stats).map(([k,v])=>[names[k],fmt(v)]))+'<p class="analysis-note" data-i18n>Missing and nonnumeric values are left out of calculations.</p>';
    updateButtons();
  }
  function groups(requested,signal){
    const data=inputFor(signal),field=requested||$('group-field').value;validateField(field,data);const rows=A().frequencies(data,field);currentJob(signal);
    lastStats={kind:'groups',field,rows,provenance:data.provenance};
    $('stats-result').innerHTML='<h3>'+esc(fieldLabel(field))+'</h3>'+table(['Category',data.capabilities.attributePreview?'Display samples':featureWord(data)],rows.map(r=>[r.label,fmt(r.count,0)]));updateButtons();
  }
  async function geometry(signal){
    const data=inputFor(signal),result=await A().measure(data,{signal,onProgress:progress});currentJob(signal);
    $('geometry-result').innerHTML='<h3>'+(data.provenance.featureRole==='buildings'?'Footprint area and boundary length':'Area and boundary length')+'</h3>'+table(['Measure','Value'],[['Polygons',fmt(result.area_m2.valid,0)],['Total area · m²',fmt(result.area_m2.sum)],['Average area · m²',fmt(result.area_m2.mean)],['Total boundary / line length · m',fmt(result.length_m.sum)]])+'<p class="analysis-note" data-i18n>Whole outlines are measured, including holes. Overlapping polygons can contribute to the area more than once.</p>';
    lastStats={kind:'geometry',result,provenance:data.provenance};updateButtons();
  }
  async function refreshStatistics(signal){await prepare(signal);currentJob(signal);await renderOverview(signal);if($('numeric-field').value){await statistics(signal);currentJob(signal);lastStats.automatic=true;}}
  function maybeAuto(){
    if(!autoPending||busy||!dialog?.open||tab!=='stats'||!available())return;
    autoPending=false;job(refreshStatistics);
  }
  function updateChartFields(){
    if(!dialog)return;const scatter=$('chart-kind').querySelector('[value=scatter]');scatter.disabled=native(layer());scatter.title=native(layer())?root.PortalI18n.t('Point plots need a bounded browser workset. Complete native results support distributions, category counts and grouped means.'):'';if(native(layer())&&$('chart-kind').value==='scatter')$('chart-kind').value='histogram';const kind=$('chart-kind').value,choices=valueFields(),categories=fieldOptions(snapshot?snapshot.fields:fieldsForSource()),changed=fieldChartKind!==kind,saved=preferences.chartOptions?.[kind]||{};
    const height=choices.find(o=>o[0]===snapshot?.provenance.heightField)?.[0]||choices.find(o=>o[0]==='height_m')?.[0]||choices[0]?.[0],source=categories.find(o=>['source','bf_source','geom_source','state'].includes(o[0]))?.[0]||categories[0]?.[0];
    const preferred=changed?saved.field||(kind==='category'?source:kind==='scatter'&&choices.some(o=>o[0]==='$area_m2')?'$area_m2':height):$('chart-field').value;
    fillSelect('chart-field',kind==='category'?categories:choices,preferred);
    fillSelect('chart-group',categories,changed?saved.group||source:$('chart-group').value);
    fillSelect('chart-y',choices,changed?saved.y||height:$('chart-y').value);
    if(kind==='scatter'&&$('chart-y').value===$('chart-field').value){const other=choices.find(o=>o[0]!==$('chart-field').value);if(other)$('chart-y').value=other[0];}
    fieldChartKind=kind;$('bins-wrap').hidden=kind!=='histogram';$('chart-y-wrap').hidden=kind!=='scatter';$('chart-group-wrap').hidden=kind!=='grouped';
    $('chart-field-label').textContent=kind==='scatter'?'Horizontal axis':kind==='grouped'?'Value to compare':'Field';$('chart-positive-wrap').hidden=!['histogram','grouped'].includes(kind);updateButtons();
  }
  function compact(v){if(v===null)return '—';if(Math.abs(v)>=1000000)return fmt(v/1000000,1)+'m';if(Math.abs(v)>=1000)return fmt(v/1000,1)+'k';return fmt(v,2);}
  function chartSVG(chart,data=snapshot){
    const p=chart.provenance,w=900,h=560,kind=chart.kind,category=['category','grouped'].includes(kind),left=category?245:85,right=category?100:50,top=110,bottom=120,width=w-left-right,height=h-top-bottom;
    const name=kind==='scatter'?fieldLabel(chart.xField)+' and '+fieldLabel(chart.yField):kind==='grouped'?'Average '+fieldLabel(chart.valueField)+' by '+fieldLabel(chart.groupField):fieldLabel(chart.field);
    let body='',axis='',rows=(chart.rows||[]).map(r=>({...r,label:r.other?root.PortalI18n.t('Other categories'):r.missing===true||Object.hasOwn(r,'value')&&r.value===null?root.PortalI18n.t('Not provided'):r.empty===true||Object.hasOwn(r,'value')&&r.value===''?root.PortalI18n.t('Empty string'):r.label}));
    if(kind==='scatter'){
      let {xmin,xmax,ymin,ymax}=chart.range;if(xmin===xmax){const d=Math.max(1,Math.abs(xmin)*.05);xmin-=d;xmax+=d;}if(ymin===ymax){const d=Math.max(1,Math.abs(ymin)*.05);ymin-=d;ymax+=d;}
      for(let i=0;i<=4;i++){const f=i/4,x=left+width*f,y=top+height-height*f;body+='<line x1="'+x+'" y1="'+top+'" x2="'+x+'" y2="'+(top+height)+'" stroke="#e5ebe7"/><line x1="'+left+'" y1="'+y+'" x2="'+(left+width)+'" y2="'+y+'" stroke="#e5ebe7"/><text x="'+x+'" y="'+(top+height+23)+'" text-anchor="middle">'+esc(compact(xmin+(xmax-xmin)*f))+'</text><text x="'+(left-12)+'" y="'+(y+4)+'" text-anchor="end">'+esc(compact(ymin+(ymax-ymin)*f))+'</text>';}
      for(const point of chart.points){const x=left+(point.x-xmin)/(xmax-xmin)*width,y=top+height-(point.y-ymin)/(ymax-ymin)*height;body+='<circle cx="'+x+'" cy="'+y+'" r="3.1" fill="#287f76" fill-opacity=".55"><title>'+esc(compact(point.x)+', '+compact(point.y))+'</title></circle>';}
      body+='<text x="'+(left+width/2)+'" y="'+(top+height+49)+'" text-anchor="middle">'+esc(fieldLabel(chart.xField))+'</text><text transform="translate(23 '+(top+height/2)+') rotate(-90)" text-anchor="middle">'+esc(fieldLabel(chart.yField))+'</text>';
      axis=fmt(chart.valid,0)+' paired values'+(chart.sampled?' · showing '+fmt(chart.drawn,0)+' evenly spaced points':'');
    }else{
      const values=rows.map(r=>kind==='grouped'?r.mean:r.count).filter(v=>v!==null),low=kind==='grouped'?Math.min(0,...values):0,high=Math.max(1,...values),range=high-low;
      for(let i=0;i<=4;i++){const f=i/4;if(category){const x=left+width*f;body+='<line x1="'+x+'" y1="'+top+'" x2="'+x+'" y2="'+(top+height)+'" stroke="#e5ebe7"/><text x="'+x+'" y="'+(top+height+22)+'" text-anchor="middle">'+esc(compact(low+range*f))+'</text>';}else{const y=top+height-height*f;body+='<line x1="'+left+'" y1="'+y+'" x2="'+(left+width)+'" y2="'+y+'" stroke="#e5ebe7"/><text x="'+(left-12)+'" y="'+(y+4)+'" text-anchor="end">'+esc(compact(high*f))+'</text>';}}
      rows.forEach((r,i)=>{const value=kind==='grouped'?r.mean:r.count;if(category){const slot=height/rows.length,y=top+slot*i+slot*.14,zero=left+(0-low)/range*width,end=value===null?zero:left+(value-low)/range*width,bar=Math.abs(end-zero);body+='<rect x="'+Math.min(zero,end)+'" y="'+y+'" width="'+bar+'" height="'+slot*.68+'" rx="2" fill="#287f76"><title>'+esc(r.label+': '+(value===null?'No value':compact(value)))+'</title></rect><text x="'+(left-10)+'" y="'+(y+slot*.47)+'" text-anchor="end">'+esc(r.label.length>31?r.label.slice(0,28)+'…':r.label)+'</text><text x="'+Math.min(w-20,Math.max(zero,end)+8)+'" y="'+(y+slot*.47)+'">'+esc(value===null?'No value':compact(value))+'</text>';}else{const slot=width/rows.length,x=left+slot*i,y=top+height-height*r.count/high;body+='<rect x="'+(x+1)+'" y="'+y+'" width="'+Math.max(1,slot-2)+'" height="'+(top+height-y)+'" fill="#287f76"><title>'+esc(compact(r.low)+' – '+compact(r.high)+': '+r.count)+'</title></rect>';if(i===0||i===rows.length-1||i%Math.max(1,Math.floor(rows.length/5))===0)body+='<text x="'+x+'" y="'+(top+height+25)+'">'+esc(compact(r.low))+'</text>';}});axis=kind==='grouped'?'Average values; groups with no value are marked.':data.capabilities.attributePreview?'Map display samples':featureWord(data);
    }
    const scope=scopeLabel(p)+(p.limited?' · partial coverage':''),foot=axis+' · '+new Date(p.capturedAt).toISOString().slice(0,16).replace('T',' ')+' UTC';
    return '<svg xmlns="http://www.w3.org/2000/svg" width="'+w+'" height="'+h+'" viewBox="0 0 '+w+' '+h+'" role="img" aria-label="'+esc(name)+'"><metadata>'+esc(JSON.stringify({chart:{...chart,svg:undefined,pairs:undefined},provenance:p}))+'</metadata><rect width="'+w+'" height="'+h+'" fill="#fff"/><g font-family="Arial,sans-serif" fill="#203f34" font-size="12"><text x="28" y="34" font-size="21" font-weight="600">'+esc(name.slice(0,110))+'</text><text x="28" y="60" fill="#607267">'+esc(p.name.slice(0,110))+'</text><text x="28" y="81" fill="#607267">'+esc(scope)+'</text>'+body+'<text x="28" y="492" fill="#607267">'+esc(foot)+'</text><text x="28" y="518" font-size="11" fill="#607267">'+esc((p.licenses||[]).join(' · ').slice(0,145))+'</text><text x="28" y="541" font-size="10" fill="#718277"></text></g></svg>';
  }
  async function chart(signal,definition){
    const data=inputFor(signal),def=definition||chartDefinition();validateField(def.field,data);let result;
    if(data.nativeInput){
      const requestId=crypto.randomUUID(),stop=()=>{void root.PortalNativeEngine.cancelChart(data.nativeInput.jobId,requestId).catch(()=>{});};signal.addEventListener('abort',stop,{once:true});
      try{result=await root.PortalNativeEngine.chart(data.nativeInput.jobId,{kind:def.kind,field:def.field,...(def.kind==='grouped'?{group:def.group}:{}),bins:def.bins,maxGroups:10,positiveOnly:!!def.positiveOnly,requestId,...(data.nativeInput.selectionId?{selectionId:data.nativeInput.selectionId}:{})},{signal});}
      finally{signal.removeEventListener('abort',stop);}
      if(result.sourceSha256!==data.nativeInput.sourceSha256)throw Error('The native source changed. Prepare the chart input again.');
      result.provenance={...data.provenance,featureCount:result.records,numericEncoding:result.numericEncoding,chartInput:{field:def.field,group:def.group||null,positiveOnly:!!def.positiveOnly,valid:result.valid,missing:result.missing,invalid:result.invalid,excludedNonpositive:result.excludedNonpositive}};
      if(!result.rows.length&&result.records>0)throw Error('No numeric values are available. Choose another field.');
    }else if(def.kind==='scatter'){validateField(def.y,data);result=await A().scatter(data,def.field,def.y,{signal,onProgress:progress});}
    else if(def.kind==='grouped'){validateField(def.group,data);let groupData=data,valueField=def.field;if(def.positiveOnly){const vals=await A().valuesAsync(data,def.field,{signal,onProgress:progress});valueField='_usbf_chart_value';while(data.fields.includes(valueField))valueField+='_';groupData={...data,fields:[...data.fields,valueField],features:data.features.map((f,i)=>({...f,properties:{...f.properties,[valueField]:vals[i]>0?vals[i]:null}}))};}result=await A().groupedStatistics(groupData,def.group,valueField,{signal,onProgress:progress,maxGroups:10});result.valueField=def.field;result.provenance=data.provenance;if(!result.rows.some(r=>r.valid))throw Error('No numeric values are available in these groups. Choose another field.');}
    else{const rows=def.kind==='category'?A().frequencies(data,def.field,10):A().histogram((await A().valuesAsync(data,def.field,{signal,onProgress:progress})).map(v=>def.positiveOnly&&!(v>0)?null:v),def.bins);if(!rows.length)throw Error('No numeric values are available. Choose another field.');result={kind:def.kind,field:def.field,rows,provenance:data.provenance};}
    currentJob(signal);lastChart=result;chartOrigins.set(result,inputOrigins.get(data));lastChart.svg=chartSVG(lastChart,data);$('chart-result').innerHTML=lastChart.svg+(data.nativeInput?nativeChartFacts(result):'');updateButtons();chartOutput('generated');
  }
  function nativeChartFacts(result){
    const t=root.PortalI18n.t,category=result.kind==='category';
    const values=[['Full input records',result.records],[category?'Provided values':'Included values',result.valid],[category?'Null values':'Excluded or unavailable values',category?result.missing:result.missing+result.invalid+result.excludedNonpositive]];
    return '<p class="analysis-note">'+values.map(([label,value])=>esc(t(label))+': '+Number(value).toLocaleString('en-US')).join(' · ')+'</p>'+(category?'':'<details class="analysis-note"><summary>'+esc(t('Input quality'))+'</summary><p>'+[['Null values',result.missing],['Non-numeric or non-finite values',result.invalid],['Excluded non-positive values',result.excludedNonpositive]].map(([label,value])=>esc(t(label))+': '+Number(value).toLocaleString('en-US')).join(' · ')+'</p></details>');
  }
  function chartDefinition(){return {kind:$('chart-kind').value,field:$('chart-field').value,y:$('chart-y').value,group:$('chart-group').value,bins:Number($('bins').value),positiveOnly:['histogram','grouped'].includes($('chart-kind').value)&&$('chart-positive').checked};}
  function updateOperation(){
    if(!dialog)return;const op=$('operation').value;
    $('distance-wrap').hidden=op!=='buffer';$('reference-wrap').hidden=!['filter','clip','intersect','aggregate'].includes(op);$('predicate-wrap').hidden=!['filter','aggregate'].includes(op);
    const notes={buffer:'Create an area around each outline. For example, 50 m around every building.',filter:'Keep whole features that touch or lie within your study area.',clip:'Cut the outlines at the study-area boundary. Buildings crossing the edge are trimmed.',intersect:'Split outlines where they overlap the selected areas. A building can appear in more than one overlapping area.',aggregate:'Count features and add their footprint areas inside each study area. Overlapping areas can share the same building.',measure:'Add footprint area and boundary length to each record.',centroid:'Create a center point for each feature. For irregular shapes the center can be outside the outline.'};
    const relational=['filter','aggregate'].includes(op);
    $('operation-note').textContent=relational?root.PortalStudyRelations.note($('predicate').value,$('scope').value)+' '+ui(op==='filter'?'Each original record is tested once against the combined area.':'Each zone is tested separately. A building can match more than one zone.'):notes[op];$('run-spatial').textContent=op==='aggregate'?'Summarize areas':op==='buffer'?'Create surrounding areas':'Run';
  }
  async function referenceSnapshot(def,signal){
    if(['clip','intersect','filter','aggregate'].includes(def.operation)){
      let reference;
      if(def.reference==='__area__'){const r=root.PortalDataWorkspace.range();reference={id:'saved-area-reference',cfg:{type:'geojson',name:r.label},data:{type:'FeatureCollection',features:[{...r.mask,properties:{...r.mask.properties,name:r.label,area_id:r.meta?.areaId||root.PortalDataWorkspace.area()?.id}}],provenance:{range:r.meta,spatialEligible:true,autoHeight:false,limited:!!r.meta?.limited,licenses:r.meta?.licenses||[]}},fields:[]};}
      else if(def.reference==='__zones__')reference=root.PortalStudyRelations.savedZones();
      else reference=root.PortalLayers.layers.get(def.reference);
      if(!reference)throw Error('Choose a study area first.');
      return A().capture(reference,{scope:'layer',respectFilters:false,signal,onProgress:progress});
    }
    return null;
  }
  function relationResults(output){
    const rows=output.analysis.summaries;
    if(!rows)return '';
    const relation=root.PortalStudyRelations.labels[output.analysis.parameters.predicate];
    const totals=table(['Zone','Matching records','Whole footprint area · m²','Area inside · m²'].map(ui),rows.map(row=>[row.name,fmt(row.matched,0),fmt(row.wholeAreaM2,2),fmt(row.intersectionAreaM2,2)]));
    const breakdown=table(['Zone','Within','Partly inside','Touches only','Outside','Intersects','Positive area inside','No geometry'].map(ui),rows.map(row=>[row.name,...['within','partial','touches','outside','intersects','positiveArea','excluded'].map(key=>fmt(row[key],0))]));
    return '<section class="analysis-relations" data-analysis-relations><h4>'+esc(ui(relation))+'</h4>'+totals+
      '<p class="analysis-note">'+esc(ui('Both areas sum the matching footprints. Only the part inside the zone contributes to the second area. Overlapping footprints can count the same ground twice.'))+'</p>'+
      '<h4>'+esc(ui('Spatial relationships for all input records'))+'</h4>'+breakdown+
      '<p class="analysis-note">'+esc(ui('Intersects includes within, partly inside and touches. Empty geometry is excluded from every relationship.'))+'</p>'+
      '<button type="button" data-analysis-zone-csv data-i18n>Download relationship counts and areas · CSV</button></section>';
  }
  function downloadRelations(){
    const report=lastResult?.analysis,rows=report?.summaries;if(!rows?.length)return;
    const fields=Object.keys(rows[0]);
    save('study-area-statistics.csv',csv([['inputRecords','inputScope',...fields],...rows.map(row=>[report.inputRecords,report.parameters.inputScope,...fields.map(f=>row[f])])]),'text/csv;charset=utf-8');
  }
  function clearSpatial(){
    lastResult=null;$('spatial-result').textContent='';updateOperation();updateButtons();
  }
  async function spatial(signal,definition){
    const data=inputFor(signal),def=definition||{operation:$('operation').value,distance:Number($('distance').value),reference:$('reference').value,predicate:$('predicate').value,mapBounds:bounds()},options={signal,onProgress:progress,distance:def.distance,predicate:def.predicate};
    if(['clip','intersect','filter','aggregate'].includes(def.operation)){options.reference=def.referenceSnapshot||await referenceSnapshot(def,signal);currentJob(signal);}
    const output=await A().run(data,def.operation,options);currentJob(signal);lastResult=output;
    $('spatial-result').innerHTML='<h3>'+esc(ui(operationLabels[def.operation]))+'</h3><p>'+esc(root.PortalI18n.t('{output} result features from {input} input records.',{output:fmt(lastResult.features.length,0),input:fmt(data.features.length,0)}))+'</p>'+relationResults(output)+(lastResult.provenance.limited?'<p class="analysis-warning" data-i18n>Some source data was unavailable. This result covers the available features only.</p>':'')+'<div class="analysis-actions"><button type="button" data-analysis-add-result data-i18n>Add to map</button><button type="button" data-analysis-download-result data-i18n>Download result</button></div><details><summary data-i18n>Data sources and area</summary><dl class="analysis-source-facts">'+sourceFacts(lastResult.provenance)+'</dl></details>';updateButtons();
    if(output.analysis.summaries)$('spatial-result').scrollIntoView({block:'nearest'});
  }
  function statsDownload(){
    const s=lastStats,p=s?.provenance||summary?.provenance;if(!p)return;let rows;
    if(!s&&summary?.kind==='count')rows=[['measure','value'],['records',summary.records],['source_coverage',p.coverage]];
    else if(!s||s.automatic&&summary&&summary.kind!=='display-preview')rows=[['measure','value'],[summary.kind==='buildings'?'buildings':'features',summary.records],['with_height',summary.height?.valid],['without_usable_height',summary.height?.missing],['average_height_m',summary.height?.mean],['median_height_m',summary.height?.median],['polygon_area_m2',summary.area?.sum]];
    else rows=s.kind==='numeric'?[['measure','value'],...Object.entries(s.summary)]:s.kind==='groups'?[['category','count'],...s.rows.map(r=>[r.label,r.count])]:[['measure','value'],...Object.entries(s.result.area_m2).map(([k,v])=>['area_m2_'+k,v]),...Object.entries(s.result.length_m).map(([k,v])=>['length_m_'+k,v])];
    rows=rows.map((r,i)=>r.concat(i===0?['source','area','data_time','licenses']:[p.name,p.scopeLabel,p.capturedAt,p.licenses]));save('building-statistics.csv',csv(rows),'text/csv;charset=utf-8');
  }
  function dataDownload(){
    if(!snapshot?.provenance.studyArea)return;
    const name=snapshot.provenance.studyArea.name.replace(/[^\p{L}\p{N}_.-]+/gu,'-').replace(/^[.-]+/,'').slice(0,80)||'study-area';
    save(name+'-buildings.geojson',JSON.stringify(A().sourceGeoJSON(snapshot)),'application/geo+json');
  }
  function chartOutput(phase,format){if(!lastChart)return;document.dispatchEvent(new CustomEvent('portal-workflow-output',{detail:{kind:'chart',phase,format,...chartOrigins.get(lastChart),inputContract:lastChart.provenance?.inputContract,result:lastChart}}));}
  function chartDownload(){
    if(!lastChart)return;const c=lastChart,p=c.provenance;let rows;
    if(c.kind==='scatter')rows=[['x','y'],...(c.pairs||c.points).map(point=>[point.x,point.y])];
    else if(c.kind==='grouped')rows=[['category','records','with_value','average','median','total','lowest','highest'],...c.rows.map(r=>[r.label,r.observations,r.valid,r.mean,r.median,r.sum,r.min,r.max])];
    else rows=c.kind==='category'?[['category','count'],...c.rows.map(r=>[r.label,r.count])]:[['bin_low','bin_high','count'],...c.rows.map(r=>[r.low,r.high,r.count])];
    rows=rows.map((r,i)=>r.concat(i===0?['field','source','area','data_time','licenses','sampling']:[c.kind==='scatter'?[c.xField,c.yField].join(' / '):c.field||c.valueField,p.name,p.scopeLabel,p.capturedAt,p.licenses,c.kind==='scatter'?'All '+c.valid+' paired values; the plot shows '+c.drawn+'.':'']));save('chart-data.csv',csv(rows),'text/csv;charset=utf-8');chartOutput('downloaded','csv');
  }
  function crc32(data){let crc=0xffffffff;for(const value of data){crc^=value;for(let i=0;i<8;i++)crc=(crc>>>1)^((crc&1)?0xedb88320:0);}return (crc^0xffffffff)>>>0;}
  function pngWithMetadata(bytes,metadata){
    if(bytes.length<20||bytes[0]!==137||bytes[1]!==80||bytes[2]!==78||bytes[3]!==71)throw Error('The chart image could not be encoded.');
    const encoder=new TextEncoder(),keyword=encoder.encode('US Buildings source'),json=encoder.encode(JSON.stringify(metadata)),data=new Uint8Array(keyword.length+5+json.length);data.set(keyword);data.set(json,keyword.length+5);
    const type=encoder.encode('iTXt'),chunk=new Uint8Array(data.length+12),view=new DataView(chunk.buffer);view.setUint32(0,data.length);chunk.set(type,4);chunk.set(data,8);view.setUint32(chunk.length-4,crc32(chunk.slice(4,-4)));
    const result=new Uint8Array(bytes.length+chunk.length);result.set(bytes.slice(0,-12));result.set(chunk,bytes.length-12);result.set(bytes.slice(-12),result.length-12);return result;
  }
  async function chartImage(){
    if(!lastChart?.svg)throw Error('Make a chart first.');const chart=lastChart,u=URL.createObjectURL(new Blob([chart.svg],{type:'image/svg+xml'})),image=new Image();
    try{await new Promise((resolve,reject)=>{image.onload=resolve;image.onerror=()=>reject(Error('The chart image could not be rendered.'));image.src=u;});const canvas=document.createElement('canvas');canvas.width=1800;canvas.height=1120;const ctx=canvas.getContext('2d');if(!ctx)throw Error('Image export is unavailable in this browser.');ctx.fillStyle='#fff';ctx.fillRect(0,0,canvas.width,canvas.height);ctx.drawImage(image,0,0,canvas.width,canvas.height);const raw=await new Promise((resolve,reject)=>canvas.toBlob(b=>b?resolve(b):reject(Error('The chart image is empty.')),'image/png'));const data=pngWithMetadata(new Uint8Array(await raw.arrayBuffer()),{chart:{kind:chart.kind,field:chart.field,xField:chart.xField,yField:chart.yField,groupField:chart.groupField,valueField:chart.valueField,sampling:chart.sampling},provenance:chart.provenance});return {blob:new Blob([data],{type:'image/png'}),provenance:chart.provenance};}finally{URL.revokeObjectURL(u);}
  }
  async function addResult(signal){
    if(!lastResult?.features.length)return;currentJob(signal);const result=lastResult,name=ui(operationLabels[result.analysis.operation])+' · '+(result.provenance.lineage?.[0]?.name||'Result')+(result.analysis.parameters.predicate?' · '+ui(root.PortalStudyRelations.labels[result.analysis.parameters.predicate]):''),meta={allowHeight:result.analysis.operation==='filter'&&result.provenance.autoHeight!==false,heightField:result.provenance.heightField,dataRole:result.provenance.featureRole,provenance:result.provenance,license:result.provenance.licenses.join('; '),attribution:result.provenance.licenses.join('; '),color:'#b1763b'};
    if(root.PortalLayers.addGeoJSON)await root.PortalLayers.addGeoJSON(name,result,meta);else await root.PortalLayers.add({type:'geojson',name,data:result,...meta});dialog.close();
  }
  function ensure(){
    if(initialized)return;initialized=true;dialog=document.createElement('dialog');dialog.id='analysis-workspace';dialog.className='analysis-workspace';dialog.setAttribute('aria-labelledby','analysis-title');
    dialog.innerHTML=[
      '<header class="analysis-header"><h2 id="analysis-title" data-i18n>Statistics and analysis</h2><button type="button" class="analysis-close" data-analysis-close aria-label="Close" data-i18n-aria-label>×</button></header>',
      '<div class="analysis-tabs" role="tablist" aria-label="Data tools" data-i18n-aria-label><button type="button" role="tab" id="analysis-tab-stats" data-analysis-tab="stats" aria-controls="analysis-panel-stats" data-i18n>Statistics</button><button type="button" role="tab" id="analysis-tab-spatial" data-analysis-tab="spatial" aria-controls="analysis-panel-spatial" data-i18n>Spatial tools</button><button type="button" role="tab" id="analysis-tab-chart" data-analysis-tab="chart" aria-controls="analysis-panel-chart" data-i18n>Charts</button></div>',
      '<div class="analysis-body"><section class="analysis-inputs"><div class="analysis-grid"><label data-i18n>Dataset<select id="analysis-layer"></select></label><label data-i18n>Input records<select id="analysis-scope"></select></label><label id="analysis-study-wrap" hidden data-i18n>Study area<select id="analysis-study-area"></select></label></div><p id="analysis-study-note" class="analysis-note" hidden data-i18n>Whole buildings touching or overlapping this area are included. Outlines are kept intact.</p><div id="analysis-input-review" class="input-scope-review" aria-live="polite"></div><div id="analysis-purpose"></div><p id="analysis-source-note" class="analysis-note" data-i18n-system></p><div class="analysis-input-actions"><button type="button" id="analysis-count" class="analysis-text-button" data-i18n>Count records</button><button type="button" id="analysis-capture" class="analysis-text-button" data-i18n>Prepare input snapshot</button><button type="button" id="analysis-original-data" hidden data-i18n-system>Open original building data</button></div><details id="analysis-tile-preview" hidden><summary data-i18n>Preview displayed fields</summary><label id="analysis-tile-optin-wrap" class="analysis-optin"><input id="analysis-tile-optin" type="checkbox" data-i18n> Use map display samples. These can contain parts of the same building.</label></details></section>',
      '<p id="analysis-message" class="analysis-message" role="status" aria-live="polite" hidden data-i18n-system></p><button type="button" id="analysis-cancel" data-analysis-cancel hidden data-i18n>Cancel</button><button type="button" id="analysis-return-map" class="analysis-text-button" hidden data-i18n>Return to map</button>',
      '<section id="analysis-scope-repairs" class="analysis-scope-repairs" hidden><p id="analysis-repair-hint"></p><div class="analysis-actions"><button type="button" id="analysis-repair-area"></button><button type="button" id="analysis-repair-selection"></button><button type="button" id="analysis-repair-edit" data-i18n>Choose or draw a study area</button><button type="button" id="analysis-repair-box" data-i18n>Box-select records on the map</button><button type="button" id="analysis-repair-native"></button></div></section>',
      '<p id="analysis-changed" class="analysis-warning" hidden data-i18n-system></p>',
      '<section id="analysis-snapshot" class="analysis-snapshot" hidden><strong id="analysis-snapshot-name"></strong><p id="analysis-snapshot-scope" data-i18n-system></p><span id="analysis-snapshot-time" class="analysis-note"></span><p id="analysis-snapshot-limit" class="analysis-warning" hidden data-i18n>Some data was unavailable. Results cover the available features only.</p><details><summary data-i18n>Data source and area</summary><dl id="analysis-snapshot-provenance" class="analysis-source-facts"></dl><button type="button" id="analysis-snapshot-download" class="analysis-text-button" data-i18n>Download source details</button></details></section>',
      '<section id="analysis-panel-stats" role="tabpanel" aria-labelledby="analysis-tab-stats"><div id="analysis-overview"></div><p id="analysis-overview-note" class="analysis-note" data-i18n-system></p><details class="analysis-more-statistics"><summary data-i18n>Explore a field</summary><div class="analysis-grid"><div><label data-i18n>Numeric value<select id="analysis-numeric-field"></select></label><button type="button" id="analysis-run-stats" data-i18n>Calculate</button></div><div><label data-i18n>Group by<select id="analysis-group-field"></select></label><button type="button" id="analysis-run-groups" data-i18n>Count groups</button></div></div><div class="analysis-actions"><button type="button" id="analysis-run-geometry" data-i18n>Measure outlines</button></div><div id="analysis-stats-result" class="analysis-result"></div><div id="analysis-geometry-result" class="analysis-result"></div></details><div class="analysis-actions"><button type="button" id="analysis-stats-download" data-i18n>Download statistics</button><button type="button" id="analysis-data-download" hidden data-i18n>Download buildings</button></div></section>',
      '<section id="analysis-panel-spatial" role="tabpanel" aria-labelledby="analysis-tab-spatial" hidden><label data-i18n>What would you like to do?<select id="analysis-operation"><option value="buffer" data-i18n>Add an area around each feature (buffer)</option><option value="filter" data-i18n>Select by spatial relationship</option><option value="clip" data-i18n>Trim outlines to a study area (clip)</option><option value="aggregate" data-i18n>Count and measure features by area</option><option value="intersect" data-i18n>Compare overlapping areas</option><option value="measure" data-i18n>Add area and boundary length</option><option value="centroid" data-i18n>Create center points</option></select></label><p id="analysis-operation-note" class="analysis-note" data-i18n-system></p><div class="analysis-grid"><label id="analysis-distance-wrap" data-i18n>Distance · m<input id="analysis-distance" type="number" value="50" min=".01" max="100000" step="any"></label><label id="analysis-reference-wrap" hidden data-i18n>Study area<select id="analysis-reference"></select></label><label id="analysis-predicate-wrap" hidden><span data-i18n>Spatial relationship</span><select id="analysis-predicate">'+root.PortalStudyRelations.options()+'</select></label></div><div class="analysis-actions"><button type="button" id="analysis-run-spatial" class="analysis-primary" data-i18n-system>Run</button><button type="button" id="analysis-spatial-add" hidden data-i18n>Add result to map</button><button type="button" id="analysis-spatial-download" hidden data-i18n>Download result</button></div><div id="analysis-spatial-result" class="analysis-result"></div></section>',
      '<section id="analysis-panel-chart" role="tabpanel" aria-labelledby="analysis-tab-chart" hidden><div class="analysis-grid"><label data-i18n>Chart type<select id="analysis-chart-kind"><option value="histogram" data-i18n>Distribution</option><option value="category" data-i18n>Counts by category</option><option value="scatter" data-i18n>Compare two values</option><option value="grouped" data-i18n>Average by category</option></select></label><label><span id="analysis-chart-field-label" data-i18n-system>Field</span><select id="analysis-chart-field"></select></label><label id="analysis-chart-y-wrap" hidden data-i18n>Vertical axis<select id="analysis-chart-y"></select></label><label id="analysis-chart-group-wrap" hidden data-i18n>Group by<select id="analysis-chart-group"></select></label><label id="analysis-bins-wrap" data-i18n>Number of groups<input id="analysis-bins" type="number" value="10" min="2" max="30" step="1"></label></div><label id="analysis-chart-positive-wrap" class="analysis-optin"><input type="checkbox" id="analysis-chart-positive"><span data-i18n>Use positive values only</span></label><div class="analysis-actions"><button type="button" id="analysis-run-chart" class="analysis-primary" data-i18n>Make chart</button><button type="button" id="analysis-chart-png">PNG image</button><button type="button" id="analysis-chart-svg">SVG</button><button type="button" id="analysis-chart-csv" data-i18n>Chart data</button></div><div id="analysis-chart-result" class="analysis-chart-result"></div></section></div>'
    ].join('');
    document.body.append(dialog);
    dialog.querySelector('[data-analysis-close]').onclick=()=>{controller?.abort();dialog.close();};
    dialog.addEventListener('cancel',()=>controller?.abort());$('cancel').onclick=()=>controller?.abort();$('return-map').onclick=()=>dialog.close();
    dialog.querySelectorAll('[data-analysis-tab]').forEach(b=>{b.onclick=()=>{if(native(layer())&&b.dataset.analysisTab!=='chart'){dialog.close();if(b.dataset.analysisTab==='stats')root.PortalTaskGuides.open('count',{layerId:layer().id,mode:root.PortalDataWorkspace.normalize($('scope').value)});else{root.PortalLayers.selectLayer(layer().id);root.PortalGIS.open('extract-mask');root.PortalGIS.setInputMode?.(root.PortalDataWorkspace.normalize($('scope').value));}return;}switchTab(b.dataset.analysisTab);if(tab==='stats'&&!snapshot){autoPending=false;}};b.onkeydown=e=>{if(['ArrowLeft','ArrowRight'].includes(e.key)){e.preventDefault();const tabs=['stats','spatial','chart'],next=tabs[(tabs.indexOf(tab)+(e.key==='ArrowRight'?1:2))%3];$('tab-'+next).click();$('tab-'+next).focus();}};});
    $('layer').onchange=()=>{clearSnapshot();if(native(layer())){switchTab('chart');job(async signal=>{await loadNativeSchema(layer(),signal);currentJob(signal);populateFields();});}updateScope();populateFields();autoPending=false;};
    $('scope').onchange=()=>{clearSnapshot();updateScope();populateFields();remember();autoPending=false;};
    $('study-area').onchange=()=>{clearSnapshot();populateFields();autoPending=false;};
    $('tile-optin').onchange=()=>{clearSnapshot();updateScope();populateFields();};
    $('count').onclick=()=>job(countRecords);
    $('capture').onclick=()=>job(tab==='stats'?refreshStatistics:prepare);
    $('repair-area').onclick=()=>chooseScope('area');$('repair-selection').onclick=()=>chooseScope('selection');
    $('repair-edit').onclick=()=>startHandoff('area');$('repair-box').onclick=()=>startHandoff('selection');
    $('repair-native').onclick=async()=>{
      try{
        if(root.PortalNativeEngine.status().connected)await root.PortalTasks.open({view:'new',useArea:$('scope').value==='area'});
        else await root.PortalDeviceSettings.open('engine');
        if(dialog.open)dialog.close();
      }catch(e){message(friendlyError(e),true);}
    };
    $('original-data').onclick=()=>{dialog.close();root.PortalDataWorkspace.open({layer:layer()});};
    $('run-stats').onclick=()=>{const field=$('numeric-field').value;remember();job(async signal=>{await prepare(signal);await renderOverview(signal);await statistics(signal,field);});};
    $('run-groups').onclick=()=>{const field=$('group-field').value;remember();job(async signal=>{await prepare(signal);groups(field,signal);});};
    $('run-geometry').onclick=()=>job(async signal=>{await prepare(signal);await geometry(signal);});
    $('run-chart').onclick=()=>{const definition=chartDefinition();remember();job(async signal=>{await prepare(signal);await chart(signal,definition);});};
    $('run-spatial').onclick=()=>{const definition={operation:$('operation').value,distance:Number($('distance').value),reference:$('reference').value,predicate:$('predicate').value,mapBounds:bounds()};remember();job(async signal=>{[definition.referenceSnapshot]=await Promise.all([referenceSnapshot(definition,signal),prepare(signal)]);currentJob(signal);await spatial(signal,definition);});};
    $('predicate').onchange=clearSpatial;$('reference').onchange=clearSpatial;
    $('operation').onchange=()=>{remember();clearSpatial();};$('chart-kind').onchange=()=>{updateChartFields();remember();};
    ['numeric-field','group-field','chart-field','chart-y','chart-group'].forEach(id=>$(id).onchange=()=>{if(id==='chart-field')$('chart-positive').checked=['height_m','height','height_roof','height_meters','height_metres'].includes($('chart-field').value);remember();updateButtons();});
    $('snapshot-download').onclick=()=>snapshot&&save('data-sources.json',JSON.stringify(snapshot.provenance,null,2),'application/json');
    $('stats-download').onclick=statsDownload;$('data-download').onclick=dataDownload;$('chart-csv').onclick=chartDownload;$('chart-svg').onclick=()=>{if(lastChart){save('building-chart.svg',lastChart.svg,'image/svg+xml');chartOutput('downloaded','svg');}};
    $('chart-png').onclick=()=>job(async signal=>{const image=await chartImage();currentJob(signal);save('building-chart.png',image.blob);chartOutput('downloaded','png');});
    $('spatial-download').onclick=()=>lastResult&&save('analysis-result.geojson',JSON.stringify(lastResult),'application/geo+json');$('spatial-add').onclick=()=>job(addResult);
    dialog.addEventListener('click',e=>{if(e.target.closest('[data-analysis-zone-csv]'))downloadRelations();if(e.target.closest('[data-analysis-add-result]'))job(addResult);if(e.target.closest('[data-analysis-download-result]'))$('spatial-download').click();});
    for(const event of ['portal-bulk-selection-changed','portal-data-context-changed','portal-project-state-changed','portal-language-changed','portal-layers-changed'])document.addEventListener(event,refreshHandoff);
    document.addEventListener('click',e=>{if(scopeHandoff&&e.target.closest(scopeHandoff.mode==='area'?'[data-dw-close]':'[data-gis-stop]'))clearHandoff();});
    document.addEventListener('portal-layers-changed',()=>{if(dialog.open||busy)refreshLayers();});
    ['portal-style-changed','portal-selection-changed','portal-bulk-selection-changed','portal-data-context-changed','portal-language-changed'].forEach(event=>document.addEventListener(event,()=>{
      // Opening the workspace reads current layers, scope and fields. A closed panel has no fields to repaint.
      if(!dialog.open&&!busy)return;
      updateScope();updateFreshness();if(!snapshot||event==='portal-language-changed')populateFields();
    }));
    document.addEventListener('portal-native-engine-changed',()=>{if(native(layer())){const engine=root.PortalNativeEngine.status(),workspace=engine.information?.workspace?.id||engine.information?.workspaceId;if(!engine.connected||workspace!==layer().cfg.nativeSource.workspaceId){clearSnapshot();message('Connect the workspace containing the full native result.',true);}updateScope();updateFreshness();}});
    root.portal?.map.on('moveend',updateFreshness);
    if(['histogram','category','scatter','grouped'].includes(preferences.chartKind))$('chart-kind').value=preferences.chartKind;
    if(Object.prototype.hasOwnProperty.call(operationLabels,preferences.operation))$('operation').value=preferences.operation;
    if(Number(preferences.distance)>0&&Number(preferences.distance)<=100000)$('distance').value=preferences.distance;
    switchTab(tab);refreshLayers();updateOperation();updateButtons();
  }
  function open(name='stats',options={}){
    clearHandoff();
    const requested=options.layerId?root.PortalLayers.layers.get(options.layerId):root.PortalLayers.active;if(options.resume&&dialog&&lastChart&&requested===layer()&&snapshot&&binding===inputBinding()&&(!options.scope||root.PortalDataWorkspace.normalize(options.scope)===root.PortalDataWorkspace.normalize($('scope').value))){switchTab(name);if(!dialog.open)dialog.showModal();updateFreshness();return activeJob;}if(native(requested)&&['spatial','analysis'].includes(name)&&['filter','aggregate'].includes(options.operation))throw Error('Spatial relationships require a browser workset. Native zone reports support intersects only.');if(native(requested)&&!['chart','charts'].includes(name))return root.PortalTaskGuides.open('count',{layerId:requested.id,mode:root.PortalDataWorkspace.normalize(options.scope||'all')});if(!native(requested)&&!root.PortalDataWorkspace.ready(requested)){root.PortalDataWorkspace.open({layer:requested,intent:name});return activeJob;}
    ensure();refreshLayers();
    if(options.layerId&&root.PortalLayers.layers.has(options.layerId)){$('layer').value=options.layerId;clearSnapshot();}
    else if(root.PortalLayers.active?.id&&$('layer').value!==root.PortalLayers.active.id){$('layer').value=root.PortalLayers.active.id;clearSnapshot();}
    if(['spatial','analysis'].includes(name)){
      if(Object.hasOwn(operationLabels,options.operation))$('operation').value=options.operation;
      if(options.reference!==undefined)$('reference').value=options.reference;
      $('predicate').value=root.PortalStudyRelations.check(options.predicate);clearSpatial();
    }
    if(options.studyAreaId&&root.PortalLayers.layers.has(options.studyAreaId))$('study-area').value=options.studyAreaId;
    updateScope();$('scope').value=root.PortalDataWorkspace.defaultMode(layer())==='selection'?'selection':'layer';const selectedScope=options.scope==='all'?'layer':options.scope;if(selectedScope&&Array.from($('scope').options).some(o=>o.value===selectedScope))$('scope').value=selectedScope;updateScope();
    populateFields();switchTab(name);if(!dialog.open)dialog.showModal();updateFreshness();if(native(requested))return job(async signal=>{await loadNativeSchema(requested,signal);currentJob(signal);populateFields();$('chart-positive').checked=['height_m','height','height_roof','height_meters','height_metres'].includes($('chart-field').value);});
    if(tab==='stats'&&options.auto!==false){autoPending=false;}
    return activeJob;
  }
  async function openStudyArea(buildingLayerId,studyAreaId,options={}){
    const l=root.PortalLayers.layers.get(buildingLayerId),a=root.PortalLayers.layers.get(studyAreaId);if(!l||!a)throw Error('Choose a source and study area first.');
    const workspace=root.PortalDataWorkspace;
    const mask=a.data.features.length===1?a.data.features[0]:root.turf.union(a.data);
    const existing=workspace.isArea(a)?a:workspace.areas().find(l=>l.cfg.name===a.cfg.name&&JSON.stringify(l.data.provenance.workspaceArea.range.mask.geometry)===JSON.stringify(mask.geometry));
    if(existing)workspace.chooseArea(existing.id);
    else await workspace.saveArea(root.PortalGISRange.value(mask,a.cfg.name,{kind:'layer-mask',layer:a.cfg.name,crs:'EPSG:4326',licenses:a.cfg.license?[a.cfg.license]:[]}),a.cfg.name);
    if(options.action==='download'&&(l.cfg.nativeSource||root.PortalDataWorkspace.ready(l)))return root.PortalLayerActions.run('export',l.id,{mode:'area'});
    if(l.cfg.nativeSource)return root.PortalTasks.openProcessing(l,'measure',{mode:'area'});
    if(!root.PortalDataWorkspace.ready(l)){root.PortalDataWorkspace.open({layer:l,intent:options.action==='download'?'download':'stats'});return;}
    await open('stats',{layerId:l.id,scope:'area',auto:false});
    if(options.action==='stats'&&layer()===l&&$('scope').value==='area')$('run-stats').click();
    return activeJob;
  }
  root.PortalAnalysis={open,openStudyArea,cancel,fieldLabel,whenReady:()=>activeJob,chartImage,pngWithMetadata,get busy(){return busy;},get error(){return lastError;},get overview(){return summary;},get snapshot(){return snapshot;},get result(){return lastResult;},get chart(){return lastChart;},get statistics(){return lastStats;}};
  document.addEventListener('portal-ready',ensure);if(root.portal?.ready)ensure();
})(globalThis);
