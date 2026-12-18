/* Portable guide intent contains no credentials, executable content or completion claims. */
(function(root){
 'use strict';
 const goals=new Set(['download','filter','count','height','chart','buffer','compare','quality','zones','merge','map','handoff']);
 const allowed=['goal','step','layerKey','mode','field','areaChoice','displayReviewed','selectionRows','summary','outputLayerKey','dependencies','areaKey'];
 const object=v=>!!v&&typeof v==='object'&&!Array.isArray(v),bad=()=>{throw Error('The saved task guide is invalid.');};
 const text=(v,max)=>typeof v==='string'&&v.length<=max;
 function validate(value,{layerKeys}={}){
  if(value==null)return {version:1,activeGoal:null,category:'all',goals:[]};
  if(!object(value)||Object.keys(value).some(k=>!['version','activeGoal','category','goals'].includes(k))||value.version!==1||value.activeGoal!==null&&!goals.has(value.activeGoal)||!['all','get','analyze','check','share'].includes(value.category)||!Array.isArray(value.goals)||value.goals.length>12)bad();
  const seen=new Set(),keys=layerKeys instanceof Map?new Set(layerKeys.keys()):layerKeys;
  const ref=v=>v===null||text(v,100)&&(!keys||keys.has(v));
  for(const state of value.goals){
   if(!object(state)||Object.keys(state).some(k=>!allowed.includes(k))||!goals.has(state.goal)||seen.has(state.goal)||!Number.isInteger(state.step)||state.step<0||state.step>4||!ref(state.layerKey)||!['all','selection','area'].includes(state.mode)||!text(state.field,160)||typeof state.areaChoice!=='boolean'||typeof state.displayReviewed!=='boolean')bad();
   seen.add(state.goal);
   if(state.areaKey!==undefined&&!ref(state.areaKey)||state.outputLayerKey!==undefined&&!ref(state.outputLayerKey))bad();
   if(state.dependencies!==undefined&&(!Array.isArray(state.dependencies)||state.dependencies.length>24||state.dependencies.some(k=>!ref(k)||k===null)||new Set(state.dependencies).size!==state.dependencies.length))bad();
   if(state.selectionRows!==undefined&&(!Array.isArray(state.selectionRows)||state.selectionRows.length>20000||state.selectionRows.some(n=>!Number.isInteger(n)||n<0||n>1000000)||new Set(state.selectionRows).size!==state.selectionRows.length))bad();
   if(state.summary!==undefined){const s=state.summary;if(!object(s)||Object.keys(s).some(k=>!['value','layerName','mode'].includes(k))||!text(s.layerName,160)||!['all','selection','area'].includes(s.mode)||!object(s.value)||Object.keys(s.value).some(k=>!['records','field','valid','missing','min','max','mean','median','sum'].includes(k)))bad();for(const [k,v] of Object.entries(s.value))if(k==='field'?v!==null&&!text(v,160):v!==null&&(typeof v!=='number'||!Number.isFinite(v)))bad();if(!Number.isInteger(s.value.records)||s.value.records<0)bad();}
  }
  if(value.activeGoal!==null&&!seen.has(value.activeGoal)||JSON.stringify(value).length>2097152)bad();
  return JSON.parse(JSON.stringify(value));
 }
 root.PortalTaskGuidesCore={validate};
})(globalThis);

/* Goal-based teaching reuses the existing tools and their explicit input contracts. */
(function(root){
 'use strict';
 if(root.PortalReadOnlyMode)return;
 const $=s=>document.querySelector(s),ui=s=>root.PortalI18n?.t(s)||s;
 const esc=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
 const tasks=[
  ['download','Download buildings for an area','Choose a data source and an area, then download the buildings there.','get'],
  ['filter','Find buildings that match your needs','Select records by attributes or on the map, then save the selection.','get'],
  ['count','Count building records','Count the buildings you load for an area or select from a file.','analyze'],
  ['height','Summarize building heights','Report valid heights and missing values without filling gaps.','analyze'],
  ['chart','Explore height and area distributions','Create a chart from original fields and download its underlying values.','analyze'],
  ['buffer','Find an area around buildings','Create a measured buffer around full selected geometries.','analyze'],
  ['compare','Compare building data sources','Compare two original datasets for the same area.','check'],
  ['quality','Check whether your data is suitable','Review missing heights, geometry checks and coverage in a quality report.','check'],
  ['zones','Summarize buildings by area','Count buildings and summarize supplied heights for each boundary.','analyze'],
  ['merge','Combine building files','Merge original datasets, review fields and keep duplicates visible.','get'],
  ['map','Create a shareable map','Style your layers and review coverage before sharing.','share'],
  ['handoff','Hand a Project to a teammate','Check dependencies and export a Project file or a complete local package.','share']
 ];
 const categories=[['all','All goals'],['get','Get data'],['analyze','Analyze buildings'],['check','Check & compare'],['share','Map & share']];let category='all';
 const firstGoals=['count','download','map'],hasNativeFiles=()=>allLayers().some(l=>l.cfg.nativeSource);
 const displayGoal=()=>task==='map'||task==='handoff',processingGoal=()=>task==='buffer'||task==='merge';
 const taskResultGoal=()=>processingGoal()||task==='filter'&&!!session?.bufferStart;
 const externalActions={download:'export',chart:'chart',compare:'compare',quality:'quality',zones:'zones'};
 const operationLabels={download:'Download data',filter:'Select by attribute',chart:'Charts',compare:'Compare sources',merge:'Merge layers',quality:'Data quality report',zones:'Summarize by area',handoff:'Project dependencies'};
 const sessions=new Map(),objects=new WeakMap();let sequence=0,dialog,resume,toolRenderObserver,task='count',session=null,busy=false,revision=0,projectId=null,projectState={},restoring=false;
 const nativeChecks=new Map();
 const guideTools=new Set(['data-dialog','map-project-dialog','device-settings-dialog','project-packages-dialog','analysis-workspace','source-comparison-dialog','study-reports-dialog','gis-attribute-selection','gis-processing-dialog','task-center-dialog','native-result-table','map-composer-dialog']);
 const oid=o=>{if(!o||typeof o!=='object')return null;if(!objects.has(o))objects.set(o,++sequence);return objects.get(o);};
 const allLayers=()=>Array.from(root.PortalLayers?.layers.values()||[]);
 const eligible=l=>!!l&&(!!l.cfg.nativeSource||root.PortalDataWorkspace.ready(l));
 const number=n=>Number(n||0).toLocaleString('en-US');
 function coverage(layer){const p=layer?.data?.provenance||{},c=p.coverageContract||p.coverage||{},partial=layer?.cfg.nativeSource?p.nativeJobStatus==='partial':p.limited||layer?.viewLimited;return {request:!layer?'No analysis workset':partial?'Partial request':c.requestComplete===true||p.workspaceWorkset?.coverage==='request-complete'||layer.cfg.nativeSource?'Request complete':'Request completion unknown',index:c.geometryBoundsGuaranteed===true?(c.candidateIndex==='full-input'?'All input records scanned':'Geometry index verified'):'Geometry index completeness unknown',provider:c.providerCompleteness===true?'Provider completeness verified':'Real-world completeness unknown'};}
 function renderCoverage(layer,element){if(!element)return;const c=coverage(layer);element.innerHTML='<dl class="workflow-coverage"><div><dt data-i18n>Loading request</dt><dd>'+esc(ui(c.request))+'</dd></div><div><dt data-i18n>Candidate index</dt><dd>'+esc(ui(c.index))+'</dd></div><div><dt data-i18n>Provider coverage</dt><dd>'+esc(ui(c.provider))+'</dd></div></dl>';}
 async function goalSummary(goal,layer,scope,field){
  if(goal==='count')return {records:await root.PortalAnalysisData.countRecords(layer,scope)};
  return summarize(layer,scope,field,goal==='height');
 }
 async function summarize(layer,scope,field,positiveOnly=false){
  if(layer.cfg.nativeSource){if(!root.PortalNativeEngine.status().information?.capabilities?.resultSummary)throw Error('Update and pair the local engine to summarize full results.');const selected=await root.PortalDataWorkspace.nativeScope(layer,scope);if(scope==='selection'&&!selected?.count)throw Error('Select records in the complete native result first.');return root.PortalNativeEngine.summary(layer.cfg.nativeSource.jobId,{...(positiveOnly?{positiveOnly:true}:{}),...(selected?.selectionId?{selectionId:selected.selectionId}:{}),...(field?{field}:{})});}
  const records=await root.PortalDataWorkspace.records(layer,scope),name=field||['height_m','height','render_height'].find(k=>records.some(f=>Object.hasOwn(f.properties||{},k))),values=name?records.map(f=>f.properties?.[name]):[],summary=root.PortalAnalysisData.summarize(positiveOnly?values.map(v=>root.PortalAnalysisData.number(v)>0?v:null):values);return {records:records.length,field:name||null,...(name?summary:{})};
 }

 function syncProject(){if(restoring)return;const id=root.PortalProjects?.current?.id||null;if(projectId!==id){projectId=id;sessions.clear();session=null;revision++;}}
 function state(id=task){if(!sessions.has(id))sessions.set(id,{step:0,layerId:null,mode:id==='compare'?'area':'all',field:'',areaChoice:false,displayReviewed:false,reviewed:false,finished:false,output:null,result:null,notice:'',message:'',handoff:null,saved:null,bufferStart:null,baseRevision:root.PortalProjects?.current?.revision||0,pending:null,dependencies:[],mergeInputs:null,artifact:null});return sessions.get(id);}
 function current(){if(session?.needsLayerChoice)return null;if(session?.layerId)return root.PortalLayers.layers.get(session.layerId)||null;return root.PortalDataWorkspace.current();}
 function bind(layer){if(!eligible(layer))return;session.needsLayerChoice=false;session.layerId=layer.id;root.PortalDataWorkspace.chooseWorkset(layer.id);}
 function activate(){const l=current();if(l){root.PortalDataWorkspace.chooseWorkset(l.id);root.PortalLayers.selectLayer(l.id);}return l;}
 function selectionKey(l){return l?.cfg.nativeSource?root.PortalNativeResults?.selection(l)?.selectionId||null:l?root.PortalGISSelection.features(l).map(oid):null;}
 function mapKey(){const m=root.portal?.map,c=m?.getCenter();return JSON.stringify([allLayers().map(l=>[l.id,oid(l.data),l.visible,l.color,l.opacity,l.colorMode,l.colorField,l.colorStops,l.colorUnit,l.heightField,l.sourceFilter,l.minArea]),c&&[c.lng,c.lat,m.getZoom(),m.getPitch(),m.getBearing()],root.portal?.getBasemap?.(),root.PortalComposer?.projectOptions?.()]);}
 function dependencyKey(id,s=session){const l=root.PortalLayers.layers.get(id);return [id,oid(l?.data),l?.cfg.nativeSource||null,s.mode==='selection'?selectionKey(l):null];}
 function stateInputKey(id,s){if(!s)return '';if(id==='map'||id==='handoff')return mapKey();const l=s.needsLayerChoice?null:s.layerId?root.PortalLayers.layers.get(s.layerId):root.PortalDataWorkspace.current(),a=root.PortalDataWorkspace.area();return JSON.stringify([l?.id,oid(l?.data),l?.cfg.nativeSource,l?.cfg.nativeSource?root.PortalNativeResults?.connectionVersion:null,s.mode,s.mode==='selection'||id==='filter'?selectionKey(l):null,s.mode==='area'||id==='compare'?[a?.id,oid(a?.data)]:null,id==='height'?s.field:null,(s.mergeInputs||s.dependencies||[]).map(key=>dependencyKey(key,s))]);}
 function inputKey(){return stateInputKey(task,session);}
 function notify(){if(!restoring)document.dispatchEvent(new CustomEvent('portal-guide-state-changed'));}
 function invalidate(){if(!session)return;const key=inputKey();if(session.result&&session.result.key!==key||session.output&&session.output.key!==key){session.result=null;session.output=null;session.message='';session.artifact=null;session.reviewed=false;session.finished=false;session.saved=null;session.notice='The input changed. Repeat the result step before finishing.';revision++;}}
 function nativeCheckKey(l){return JSON.stringify([l.id,l.cfg.nativeSource,root.PortalNativeResults?.connectionVersion]);}
 function checkNativeInput(l){if(!l?.cfg.nativeSource||!nativeReady(l)||!root.PortalNativeEngine?.fileInfo)return;const key=nativeCheckKey(l);if(nativeChecks.has(key))return;nativeChecks.set(key,{checking:true});Promise.resolve(root.PortalNativeEngine.fileInfo(l.cfg.nativeSource)).then(info=>nativeChecks.set(key,{checking:false,available:!!info.available,reason:info.reason||''}),e=>nativeChecks.set(key,{checking:false,available:false,reason:e.message})).finally(()=>{if(session?.layerId===l.id&&nativeCheckKey(l)===key&&dialog)render();});}
 function nativeReady(l){if(!l?.cfg.nativeSource)return true;const engine=root.PortalNativeEngine?.status(),workspace=engine?.information?.workspace?.id||engine?.information?.workspaceId;return !!engine?.connected&&workspace===l.cfg.nativeSource.workspaceId;}
 function zoneChoices(){return allLayers().filter(l=>l!==current()&&!l.cfg.nativeSource&&l.cfg.type==='geojson'&&root.PortalAnalysisData.capabilities(l).geometryAnalysis&&l.data?.features?.length>0&&l.data.features.length<=100&&l.data.features.every(f=>['Polygon','MultiPolygon'].includes(f.geometry?.type)));}
 function preparation(){const l=current(),items=[];const need=(ok,label,action,button)=>items.push({ok:!!ok,label,action,button});
  if(displayGoal()){if(task==='handoff'&&allLayers().some(l=>l.cfg.nativeSource))need(root.PortalProjectPackages?.supported(),'Connect the local engine to package full result files.','engine','Connect local engine');return items;}
  need(eligible(l),'Choose original records that support analysis.','data','Choose analysis data');
  if(l?.cfg.nativeSource){need(nativeReady(l),'Connect the workspace containing this full local result.','engine','Connect local engine');if(nativeReady(l)){const check=nativeChecks.get(nativeCheckKey(l));need(check?.available,check?.checking||!check?'Checking the original local result file…':'The original local result file is unavailable. Verify its dependency.',check?.checking||!check?null:'packages',check?.checking||!check?'':'Verify dependencies');}}
  const action=externalActions[task]||(processingGoal()?'processing':task==='count'||task==='height'?'statistics':null),cap=action&&l&&root.PortalLayerActions?.get(l,action);
  if(cap&&!cap.enabled&&eligible(l)&&nativeReady(l))need(false,cap.reason,l?.cfg.nativeSource?'engine':'data',l?.cfg.nativeSource?'Connect local engine':'Choose analysis data');
  if(task==='compare'){need(!!root.PortalDataWorkspace.area(),'Choose one area for both sources.','area','Choose study area');need(!!l&&root.PortalSourceComparison?.eligible(l)&&root.PortalSourceComparison.worksets().some(other=>other!==l&&nativeReady(other)),'Load two original polygon worksets for comparison.','second-data','Add a second dataset');}
  if(task==='merge')need(allLayers().filter(l=>eligible(l)&&nativeReady(l)).length>=2,'Load at least two original inputs to merge.','import','Import another file');
  if(task==='zones')need(zoneChoices().length>0,'Choose a complete polygon boundary layer with at most 100 zones.','import','Import a boundary file');
  return items;}
 function prerequisites(includeScope=true){const items=preparation(),l=current();if(includeScope&&!displayGoal()){
  if((session.mode==='selection'||task==='filter')&&eligible(l)&&nativeReady(l)){
   const canSelect=!l.cfg.nativeSource||root.PortalNativeResults?.supported(l)&&root.PortalNativeEngine?.status().information?.capabilities?.resultSelection;
   if(!canSelect)items.push({ok:false,label:'Update the local engine to select complete result records.',action:'engine',button:'Connect local engine'});
   else if(session.mode==='selection')items.push({ok:root.PortalGISSelection.count(l)>0,label:'Select records, or explicitly choose all workset records.',action:'select-input',button:'Select records'});
  }
  if(session.mode==='area')items.push({ok:!!root.PortalDataWorkspace.area(),label:'Choose an area to filter these records.',action:'area',button:'Choose study area'});
  if(task==='height'&&eligible(l)&&(!l.cfg.nativeSource||session.field)){const fields=l.fields||[],chosen=session.field?fields.includes(session.field):['height_m','height','render_height'].some(k=>fields.includes(k));items.push({ok:chosen,label:'Choose the original height field, or use another dataset.',action:fields.length?'choose-height':'data',button:fields.length?'Choose height field':'Choose analysis data'});}
 }return items;}
 function readyInput(){return prerequisites(true).every(item=>item.ok);}
 function areaReady(){return displayGoal()?session.areaChoice:task==='compare'?!!root.PortalDataWorkspace.area():!!root.PortalDataWorkspace.area()||eligible(current());}
 function resultReady(){return session.output?true:!!session.result&&(task!=='height'||!!session.result.value.field);}
 function checks(){const prepared=displayGoal()?session.displayReviewed:preparation().every(item=>item.ok);return [areaReady(),prepared,resultReady(),resultReady()&&session.reviewed&&readyInput(),session.finished&&readyInput()];}
 function renderRequirements(){const items=session.step===0?[]:prerequisites(session.step>=2);
  if(session.step===3)items.push({ok:resultReady(),label:'Generate a result before reviewing this step.',action:'result-step',button:'Return to result step'});
  if(session.step===1){for(const item of items){if(item.action==='import'||item.button==='Choose analysis data')item.action=null;}}
  if(session.step===4)items.push({ok:resultReady()&&session.reviewed,label:'Review the result before saving or finishing.',action:'review-step',button:'Review result'});
  const missing=items.filter(item=>!item.ok),el=$('[data-workflow-requirements]');el.hidden=!missing.length;
  el.innerHTML=missing.length?'<strong>'+esc(ui('Complete these requirements'))+'</strong><ul>'+missing.map(item=>'<li class="needs-input"><span>'+esc(ui(item.label))+'</span>'+(item.action?buttons([[item.action,item.button]]):'')+'</li>').join('')+'</ul>':'';
 }
 function labels(){
  if(task==='handoff')return ['Choose the Project','Check dependencies','Export a handoff','Review the handoff','Save and finish'];
  if(task==='map')return ['Choose your map area','Choose map layers','Design and export','Review your map','Save and finish'];
  const firstStep=task==='compare'?'Choose a shared study area':eligible(current())?'Use existing data or choose an area':'Choose an area or import a file';
  const operationStep={filter:'Select and save records',merge:'Choose files and merge',zones:'Choose zones and summarize'};
  return [firstStep,eligible(current())?'Choose an analysis layer':'Load original records',operationStep[task]||'Choose records and run','Review your result','Save and finish'];
 }
 const goalInstructions={
  download:['Check the records below, then open Download data to choose a format and save the file.','Open the attribute table to verify the original fields and record count. Keep the download together with its coverage notes.'],
  filter:['Open Select by attribute, Box selection or Polygon selection. These normal tools search the complete fixed workset. Save matching records to a new layer or download the selection.','Inspect the selected records and their original attributes. Single-feature focus and batch selection remain separate.'],
  chart:['Open the normal Charts tool. Choose an original field and chart type, then generate the chart. Missing values remain missing.','Read the axis labels, units, input count and missing values. Download the chart image or underlying values from the same Charts tool.'],
  compare:['Open Compare sources. Check both layers and the shared area, then run the comparison.','Review the actual input identities, record counts, source dates, measurement methods and coverage. Download the comparison receipt.'],
  merge:['Open Merge layers, select at least two original inputs, review their fields and record scope, then run. Browser and local tasks use the normal processing tool.','Choose the completed Merge task and inspect its result. Merge appends records; overlapping or duplicate buildings remain unless you explicitly run a separate check.'],
  quality:['Open Data quality report. Choose the ID and height fields and run the available checks on the original records.','Review each check and its method. Not checked is different from zero problems. Download the report and keep the source coverage notes.'],
  zones:['Open Summarize by area. Choose a polygon boundary layer and run the summary. Whole buildings intersecting a zone are counted in that zone.','Inspect the new boundary layer and table. Buildings crossing boundaries can count in more than one zone; summed zone counts can exceed the unique input count.'],
  handoff:['Use the normal Project dependencies tool to verify native files and package complete results. With no native dependencies, downloading a Project file is enough.','Check the exported Project or package, its source dependencies, and the instructions for opening it on the receiving computer. Public basemaps and remote data still need internet access.']
 };
 function instruction(){const map=task==='map';if(task==='handoff')return [
  ['Open Projects and confirm the map you want to hand over. Use the current Project when you are ready.','The handoff belongs to this Project and its current map settings.'],
  ['Open Project dependencies. Check which original files are local and which sources remain online.','A preview does not contain the full native result. A complete package carries local result files.'],
  [goalInstructions.handoff[0],'A Project file preserves an editable map. Native dependencies need a full package or verified files on the receiving computer.'],
  [goalInstructions.handoff[1],'Creating a package is confirmed only after the complete files have been verified and written.'],
  ['Save the editable Project and keep the exported handoff with its source notes.','Guide progress is separate from the Project. The receiving computer can open the Project file or verify and restore the package.']
 ][session.step];return [
  [map?'Move the map to the place you want to show, then use the current view. You can also save a boundary in Data & scope.':task==='compare'?'Choose one boundary for both data sources. Load the first source here or use an existing layer.':'Choose an online source and an area to load original records, or import your own file.',map?'A map frame describes what your audience sees. It does not select buildings for analysis.':'Map previews are for browsing. Downloading and calculating use original records. Panning or zooming keeps those records fixed.'],
  [map?'Add the layers you want to show. PMTiles, raster basemaps and original vector layers can all appear on a map.':'Choose a source and an area. After loading, this task continues with the new records.',map?'Fast display data is enough for map design. Loading analytical records is optional.':'PMTiles provides fast display. Analysis needs original records such as GeoJSON or a complete local GeoParquet result.'],
  [goalInstructions[task]?.[0]||(map?'Open the map designer, set a title and legend, preview your layout, then export PNG or PDF. Return here after exporting.':task==='buffer'?'Choose exactly which records to use. Open Buffer, set a distance and units, then run the operation. Return after the result is created.':task==='height'?'Choose the input records and a height field, then calculate. Read the valid and missing value counts together.':session.mode==='all'?'Count all records loaded into this layer. To narrow the count, change Records to use.':'Check the record scope below, then click Count records.'),map?'An exported map is an image or document. A Project keeps an editable map.':'Moving the map never changes this analytical input. Selected records refers to the batch selection, not the single highlighted building.'],
  [goalInstructions[task]?.[1]||(map?'Check the exported map title, legend, visible layers, source attribution and coverage. Confirm after reviewing the output.':task==='buffer'?'Choose the completed Buffer task you just ran. Inspect its output and distance settings in Task center, then confirm your review.':'Read the result and coverage notes. Open the attribute table to inspect the original records if needed, then confirm your review.'),map?'A clear legend and source notes help readers understand what the map represents.':'Request completion does not establish complete coverage of real-world buildings. Partial results must be described as partial.'],
  ['Save your editable map as a Project. You can also finish without saving, or download a Project file to move it to another computer.','A Project saves map settings, task progress and available outcome snapshots. Downloaded files and external dependencies have their own locations.']
 ][session.step];}
 function goalCard([id,title,note]){return '<button type="button" data-workflow="'+id+'"><b>'+esc(ui(title))+'</b><small>'+esc(ui(note))+'</small></button>';}
 function renderGoals(){
  const cards=$('[data-workflow-cards]'),expanded=cards.querySelector('details')?.open;
  $('[data-workflow-categories]').innerHTML=categories.map(([id,label])=>'<button type="button" data-workflow-category="'+id+'" aria-pressed="'+(category===id)+'">'+esc(ui(id==='all'?'Common tasks':label))+'</button>').join('');
  const group=rows=>'<div class="workflow-cards">'+rows.map(goalCard).join('')+'</div>';
  cards.innerHTML=category==='all'?group(firstGoals.map(id=>tasks.find(t=>t[0]===id)))+'<details class="workflow-more"'+(expanded?' open':'')+'><summary>'+esc(ui('More tasks'))+' ('+(tasks.length-firstGoals.length)+')</summary>'+group(tasks.filter(t=>!firstGoals.includes(t[0])))+'</details>':group(tasks.filter(t=>t[3]===category));
  root.PortalProjects?.renderResume?.();
 }
 function registryButton(id,label,options={}){const l=current(),a=l&&root.PortalLayerActions?.get(l,id);return '<button type="button" class="workflow-tool-entry" data-guide-action="'+esc(options.action||'layer:'+id)+'" data-layer-action="'+id+'" data-layer-action-owned="guide" data-layer-id="'+esc(l?.id||'')+'"'+(!a?.enabled?' disabled':'')+'>'+esc(ui(label||a?.label||id))+'</button>'+(!a?.enabled&&a?.reason?'<small class="workflow-entry-note">'+esc(ui(a.reason))+'</small>':'');}
 function buttons(items){return items.map(([action,label,disabled=false])=>'<button type="button" data-guide-action="'+action+'"'+(disabled?' disabled':'')+'>'+esc(ui(label))+'</button>').join('');}
 function updateResume(){
  if(!resume)return;toolRenderObserver?.disconnect();const active=!!session&&!session.finished&&!dialog?.open,tools=Array.from(document.querySelectorAll('dialog[open]')).filter(d=>d!==dialog);
  const choosingArea=session?.online&&($('#data-workspace-panel:not([hidden])')||root.PortalGISSelection?.active?.startsWith('area-'));
  resume.hidden=!active||tools.length>0||!!choosingArea;
  if(session)resume.textContent=ui('Return to task')+' · '+ui(labels()[session.step])+' ('+(session.step+1)+'/5)';
  for(const tool of tools){if(!guideTools.has(tool.id))continue;if(active&&session.handoff)toolRenderObserver?.observe(tool,{childList:true});const header=tool.querySelector(':scope > header, :scope > .workspace-dialog-heading, :scope > .data-dialog-header, :scope > .dialog-heading');if(!header)continue;let button=header.querySelector('[data-guide-return]');
   if(!active||!session.handoff){button?.remove();continue;}if(!button){button=document.createElement('button');button.type='button';button.dataset.guideReturn='';button.onclick=()=>open();header.insertBefore(button,header.querySelector(':scope > button, :scope > .composer-window-actions'));}
   button.textContent=ui('Return to task');button.title=resume.textContent;button.setAttribute('aria-label',resume.textContent);
  }
 }
 // Layer and language changes rebuild some buttons while the user is navigating them.
 function restoreControl(previous){
  if(!dialog.open||!previous||previous.isConnected)return;
  const attr=['data-workflow-category','data-workflow','data-guide-action','data-workflow-step'].find(key=>previous.hasAttribute(key));
  const selector=attr?'['+attr+'="'+CSS.escape(previous.getAttribute(attr))+'"]':previous.matches('.workflow-more > summary')?'.workflow-more > summary':null;
  if(!selector)return;
  const next=Array.from(dialog.querySelectorAll(selector)).find(el=>!el.disabled&&el.getClientRects().length);
  if(next)next.focus({preventScroll:true});
 }
 function focusGuide(){
  if(!dialog.open)return;
  let target=session?'[data-workflow-step-title]':'[data-workflow-question]';
  if(session?.finished&&session.step===4)target='[data-workflow-done-title]';
  $(target).focus();
 }
 function goToStep(index){
  if(index>2&&session.notice==='Result ready. Continue to review it.')session.notice='';
  session.step=index;
  render();
  focusGuide();
 }
 function pickGoal(){
  if(busy)return;
  revision++;
  session=null;
  const more=$('.workflow-more');
  if(more)more.open=false;
  render();
  dialog.querySelector('.workspace-dialog-body').scrollTop=0;
  focusGuide();
 }
 function render(){
  if(!dialog)return;
  const previous=dialog.contains(document.activeElement)?document.activeElement:null;
  syncProject();if(session){if(!session.online&&!session.needsLayerChoice&&!session.layerId&&!displayGoal()&&eligible(root.PortalDataWorkspace.current()))bind(root.PortalDataWorkspace.current());invalidate();checkNativeInput(current());}
  $('[data-workflow-intro]').hidden=!!session;$('[data-workflow-guide]').hidden=!session;
  if(!session){renderGoals();updateResume();restoreControl(previous);return;}
  const l=current(),a=root.PortalDataWorkspace.area(),done=checks(),step=session.step,title=tasks.find(t=>t[0]===task)[1];
  $('[data-workflow-title]').textContent=ui(title);
  dialog.querySelector('.workflow-context').hidden=step===2&&!displayGoal();
  const position=ui('Step')+' '+(step+1)+' / 5',progress=$('[data-workflow-progress]');
  progress.value=step+1;
  progress.setAttribute('aria-valuetext',position);
  $('[data-workflow-progress-label]').textContent=position;
  $('[data-workflow-stepper]').innerHTML=labels().map((label,i)=>'<li class="'+(done[i]?'is-complete':'')+'"><button type="button" data-workflow-step="'+i+'"'+(step===i?' aria-current="step"':'')+'><span class="workflow-step-number" aria-hidden="true">'+(done[i]?'✓':i+1)+'</span><span>'+esc(ui(label))+'</span></button></li>').join('');
  $('[data-workflow-step-title]').textContent=ui(labels()[step]);let [what,why]=instruction();
  if(!displayGoal()&&step===0&&task!=='compare'){
   if(eligible(l))what='Use the records already loaded, or choose a different data source and area.';
   else what='Map previews are for browsing. To count, analyze or download buildings, load original records for an area or import a file.';
  }
  if(!displayGoal()&&step===1&&eligible(l))what='Select the dataset you want to use below and continue. You can also load another source or import a file.';
  if(task==='map'&&step===0)what='Use the current map view, or return to the map to find a place and adjust the zoom.';
  if(task==='handoff'&&!hasNativeFiles()&&step===1)what='This Project has no local result files. Confirm the input layers below, then continue to download the editable Project.';
  if(task==='handoff'&&!hasNativeFiles()&&step===2)what='Download the .usbf.json file. Your teammate can open it from Projects.';
  if(task==='handoff'&&step===4)why='Saving keeps this guide and its input choices in the Project.';
  $('[data-workflow-instruction]').hidden=step===4&&session.finished;$('[data-workflow-instruction]').textContent=ui(what);$('[data-workflow-why]').textContent=ui(why);
  $('[data-workflow-area]').textContent=a?.cfg.name||ui(task==='handoff'&&session.areaChoice?'Current Project':task==='map'&&session.areaChoice?'Current map view':'No saved study area');
  $('[data-workflow-workset]').textContent=task==='handoff'?root.PortalProjects.current.name:displayGoal()?allLayers().filter(l=>l.visible&&!root.PortalDataWorkspace.isArea(l)).map(l=>l.cfg.name).join(' · ')||ui('Basemap only'):l?l.cfg.name+' · '+number(l.cfg.nativeSource?.recordCount??l.data.features.length)+' '+ui('records'):ui('No analysis workset');
  $('[data-workflow-execution]').textContent=ui(displayGoal()?'Browser · this computer':l?.cfg.nativeSource?'Local engine · this computer':'Browser · this computer');
  $('[data-workflow-notice]').textContent=ui(session.notice);$('[data-workflow-message]').textContent=step===2?ui(session.message):'';$('[data-workflow-status]').textContent=ui(done[step]?'Step complete':'Not complete yet');$('[data-workflow-status]').classList.toggle('is-complete',done[step]);
  for(const node of dialog.querySelectorAll('[data-guide-panel]'))node.hidden=Number(node.dataset.guidePanel)!==step;
  const options=allLayers().filter(eligible);$('[data-workflow-layer]').innerHTML='<option value="">'+esc(ui('Choose an analysis workset'))+'</option>'+options.map(o=>'<option value="'+esc(o.id)+'"'+(l===o?' selected':'')+'>'+esc(o.cfg.name)+'</option>').join('');
  $('[data-workflow-layer-wrap]').hidden=displayGoal();$('[data-workflow-use-map]').hidden=!displayGoal();$('[data-workflow-use-map]').textContent=ui(task==='handoff'?'I have checked the dependencies':'Use current map layers');
  const scopeChoice=$('[data-workflow-area-choice]');
  const choiceFacts=task==='handoff'?[root.PortalProjects.current.name]:task==='map'?[]:[...(a?[ui('Study area')+' · '+a.cfg.name]:[]),...(l?[ui('Input data')+' · '+l.cfg.name]:[])];
  scopeChoice.textContent=choiceFacts.join('\n');scopeChoice.hidden=!choiceFacts.length;
  const online=[['area',task==='compare'&&eligible(l)?'Choose study area':'Choose source and area']],file=eligible(l)?[['use-file','Use existing dataset']]:[['import','Import a local file']];
  const areaActions=task==='map'?[['use-view','Use current map view'],['adjust-map','Adjust the map view']]:task==='handoff'?[['use-view','Use current Project'],['projects','Open Projects']]:task==='compare'?online:eligible(l)?[...file,...online]:[...online,...file];
  const areaButtons=$('[data-workflow-area-actions]');
  areaButtons.innerHTML=buttons(areaActions);
  if(!displayGoal()&&!eligible(l))areaButtons.querySelector('[data-guide-action=area]').classList.add('primary');
  $('[data-workflow-data-actions]').innerHTML=task==='handoff'?(hasNativeFiles()?buttons([['packages','Project dependencies']]):''):buttons([['data',displayGoal()?'Add map layers':'Choose online data'],['import','Import a local file']]);
  $('[data-workflow-layer-wrap]').hidden=displayGoal()||!options.length;
  const fileNote=$('[data-workflow-files]');fileNote.hidden=task!=='handoff';fileNote.textContent=allLayers().map(item=>item.cfg.name).join(' · ')||ui('Basemap only');
  const scope=$('[data-workflow-scope]');scope.disabled=busy;scope.value=session.mode;
  scope.querySelector('[value=area]').disabled=!eligible(l);
  scope.querySelector('[value=selection]').disabled=!l||!root.PortalGISSelection.count(l);
  const editScope=$('[data-workflow-edit-area]');
  editScope.hidden=session.mode!=='area'||!a;
  editScope.disabled=busy;
  editScope.textContent=ui('Change study area')+(a?' · '+a.cfg.name:'');
  $('[data-workflow-record-controls]').hidden=displayGoal()||task==='filter';$('[data-workflow-field-wrap]').hidden=task!=='height';
  const field=$('[data-workflow-field]');field.innerHTML='<option value="">'+esc(ui('Use available height field'))+'</option>'+(l?.fields||[]).map(k=>'<option data-i18n-ignore value="'+esc(k)+'">'+esc(k)+'</option>').join('');field.value=session.field;field.disabled=busy;$('[data-workflow-layer]').disabled=busy;$('[data-workflow-change]').disabled=busy;
  $('[data-workflow-selected-count]').hidden=session.mode!=='selection';
  $('[data-workflow-selected-count]').textContent=number(l?root.PortalGISSelection.count(l):0)+' '+ui('selected records');
  renderRequirements();
  if(root.PortalOperationContext){const node=$('[data-workflow-operation-context]');node.hidden=displayGoal();if(!displayGoal()&&step===2)root.PortalOperationContext.mount(node,{layerId:l?.id||null,mode:session.mode,action:operationLabels[task]||'Statistics'});}
  const runAction=externalActions[task]||(processingGoal()?'processing':null),runCapability=runAction&&l?root.PortalLayerActions?.get(l,runAction):null;
  const selectedCount=l?root.PortalGISSelection.count(l):0;
  const selectionStatus=$('[data-workflow-filter-count]');selectionStatus.hidden=task!=='filter';selectionStatus.textContent=number(selectedCount)+' '+ui('selected records');
  const runLabel=task==='handoff'?(hasNativeFiles()?'Package full Project':'Download Project file'):task==='count'?'Count records':task==='height'?'Calculate height summary':operationLabels[task]||(task==='buffer'?'Review buffer parameters':'Open map designer');
  const runButton=$('[data-workflow-run]');runButton.textContent=ui(runLabel);runButton.disabled=busy||!readyInput()||!!(runCapability&&!runCapability.enabled);
  if(runAction){runButton.dataset.layerAction=runAction;runButton.dataset.layerActionOwned='guide';runButton.dataset.layerId=l?.id||'';}else delete runButton.dataset.layerAction;
  $('[data-workflow-step-tools]').innerHTML=stepTools();
  $('[data-workflow-height-note]').hidden=task!=='height';renderCoverage(displayGoal()?null:l,$('[data-workflow-coverage]'));$('[data-workflow-coverage]').hidden=displayGoal();$('[data-workflow-coverage-details]').hidden=displayGoal()||!l||step===4;
  $('[data-workflow-result]').innerHTML=session.result?renderResult(session.result.value):session.output?'<p data-i18n-ignore>'+esc(outputLabel(session.output))+'</p>':'';
  $('[data-workflow-result-empty]').hidden=step!==2||resultReady()||!session.bufferStart;$('[data-workflow-result-empty]').textContent=ui('After running the tool, choose the completed result here.');
  $('[data-workflow-result]').hidden=![2,3].includes(step);
  $('[data-workflow-review-actions]').innerHTML=reviewTools();
  $('[data-workflow-buffer-output]').hidden=!taskResultGoal()||!session.bufferStart||step!==2;$('[data-workflow-output-label]').textContent=ui(task==='filter'?'Saved selection result':task==='merge'?'Merge result':'Buffer result');if(step===2&&taskResultGoal())renderBufferChoices();
  const review=$('[data-workflow-reviewed]');review.checked=session.reviewed;review.disabled=!resultReady();
  $('[data-workflow-save-actions]').innerHTML=buttons([['save','Save Project',busy||!done[3]],['project-download','Download Project file',busy],...(session.result?[['summary-download','Download summary']]:[])]);
  $('[data-workflow-finish]').hidden=session.finished;$('[data-workflow-finish]').disabled=!done[3]||busy;$('[data-workflow-finish]').textContent=ui(session.saved?'Finish task':'Finish without saving');
  $('[data-workflow-saved]').textContent=ui(session.saved?'Project saved in this browser.':'This workflow has not saved a Project yet.');
  $('[data-workflow-finished]').hidden=!session.finished;$('[data-workflow-back]').disabled=busy||step===0;$('[data-workflow-next]').hidden=step===4;$('[data-workflow-next]').disabled=busy||!done[step];$('[data-workflow-next]').textContent=step<4?ui('Next')+' · '+ui(labels()[step+1]):'';
  dialog.querySelector('.workflow-navigation').hidden=step===0&&!displayGoal()&&!(task==='compare'&&a);
  updateResume();restoreControl(previous);
 }
 function outputLabel(out){if(task==='map')return ui('Map exported')+' · '+out.action;if(out.labelKey)return ui(out.labelKey)+(out.name?' · '+out.name:'');return out.name+' · '+number(out.rows)+' · '+ui(out.partial?'Partial request':'Request complete');}
 function renderResult(value){const facts=[['Input records',value.records]];if(task==='height'&&value.field)facts.push(['Field',value.field],['Valid values',value.valid],['Missing values',value.missing],['Minimum',value.min],['Maximum',value.max],['Mean',value.mean]);else if(task==='height')facts.push(['Height field','No height field available']);return '<dl>'+facts.map(([k,v])=>'<div><dt>'+esc(ui(k))+'</dt><dd data-i18n-ignore>'+esc(v===null||v===undefined?'—':typeof v==='number'?v.toLocaleString('en-US',{maximumFractionDigits:3}):k==='Height field'?ui(v):v)+'</dd></div>').join('')+'</dl><p>'+esc(ui('Counts describe input records, not certified coverage of every real-world building.'))+'</p>';}
 function bufferChoices(){if(!session?.bufferStart||session.bufferStart.key!==inputKey())return [];return (root.PortalTasks?.list()||[]).filter(row=>{
  if(session.bufferStart.ids.includes(row.id)||row.operation!==(task==='filter'?'load':task)||!['completed','partial'].includes(row.status)||!row.result)return false;
  if(row.execution==='native'){const info=root.PortalNativeEngine?.status().information;return row.workspaceId===(info?.workspace?.id||info?.workspaceId);}
  const inputs=root.PortalLayers.layers.get(row.result.layerId)?.data?.provenance?.lineage;
  return inputs?.some(p=>p.inputContract?.worksetId===session.layerId&&p.inputContract.recordMode===session.mode);
 });}
 function renderBufferChoices(){const el=$('[data-workflow-output]');if(!el)return;el.innerHTML='<option value="">'+esc(ui(task==='filter'?'Choose the completed selection result':task==='merge'?'Choose the completed Merge result':'Choose the completed Buffer result'))+'</option>'+bufferChoices().map(r=>'<option value="'+esc(r.id)+'">'+esc(r.name)+' · '+number(r.result.rows)+' · '+esc(ui(r.status==='partial'?'Partial request':'Request complete'))+'</option>').join('');el.value=session?.output?.taskId||'';}
 async function chooseBuffer(id){
  const s=session,row=bufferChoices().find(r=>r.id===id),l=current(),key=inputKey();s.output=null;s.reviewed=false;if(!row){render();return;}
  busy=true;render();try{let inputs=root.PortalLayers.layers.get(row.result.layerId)?.data?.provenance?.lineage?.map(p=>p.inputContract)||[];
   if(row.execution==='native'){
    const job=await root.PortalNativeEngine.job(row.nativeId),c=job.inputContract,ref=l.cfg.nativeSource;inputs=c?.inputs||[c];
    const contracts=c?.inputs||[c],matches=task==='filter'?row.workspaceId===ref?.workspaceId&&c?.nativeSource?.workspaceId===ref.workspaceId&&c.nativeSource.jobId===ref.jobId&&c.selectionId===s.bufferStart.selectionId&&c.recordMode==='selection':contracts.some(contract=>(ref?contract?.nativeSource?.workspaceId===ref.workspaceId&&contract.nativeSource.jobId===ref.jobId:contract?.worksetId===l.id)&&contract?.recordMode===s.mode);
    if(!matches)throw Error('This processing task used a different input. Choose the task for this workset and record scope.');
   }
   if(s!==session||key!==inputKey()||s.bufferStart?.key!==key)throw Error('The input changed. Repeat the result step before finishing.');
   if(task==='merge'){s.mergeInputs=allLayers().filter(layer=>inputs.some(c=>c?.worksetId===layer.id||c?.nativeSource&&layer.cfg.nativeSource?.workspaceId===c.nativeSource.workspaceId&&layer.cfg.nativeSource.jobId===c.nativeSource.jobId)).map(layer=>layer.id);s.bufferStart.key=inputKey();}
   s.baseRevision=root.PortalProjects?.current?.revision||0;s.saved=null;s.output={key:inputKey(),taskId:row.id,name:row.name,rows:row.result.rows,partial:row.status==='partial'};s.notice='';
  }catch(e){s.notice=e.message;}finally{busy=false;render();}
 }
 function handoff(action,fn){const owner=session;session.handoff=action;dialog.close();updateResume();try{const result=fn();if(result?.catch)result.catch(e=>{owner.notice=e.message;root.portal.toast(ui(e.message));});}catch(e){owner.notice=e.message;root.portal.toast(ui(e.message));}}
 function operationOptions(mode=session.mode){return {mode,scope:mode,operation:task==='merge'?'merge':'buffer'};}
 function layerTool(id,options={}){const l=activate();if(!l)throw Error('Choose an analysis workset.');return root.PortalLayerActions.run(id,l.id,{...operationOptions(),...options});}
 function markOutput(out){session.output={...out,key:inputKey()};session.reviewed=false;session.finished=false;session.saved=null;session.baseRevision=root.PortalProjects?.current?.revision||0;session.notice='Result ready. Continue to review it.';notify();}
 function stepTools(){
  if(task==='filter'&&readyInput()){const hasSelection=root.PortalGISSelection.count(current())>0;return buttons([['select-box','Box selection'],['select-polygon','Polygon selection'],...(hasSelection?[['selected-new','Add selected to new layer'],['selection-download','Download selected records']]:[]),...(session.bufferStart?[['tasks','Open Task center']]:[])]);}
  if(processingGoal()&&session.bufferStart)return buttons([['tasks','Open Task center']]);return '';
 }
 function reviewTools(){
  if(task==='map')return buttons([['designer','Open map designer']]);
  if(task==='handoff')return hasNativeFiles()?buttons([['packages','Project dependencies']]):'';
  if(!resultReady())return '';
  if(processingGoal())return buttons([['output-table','Inspect result records'],['tasks','Open Task center']]);
  const input=registryButton('table','Inspect input records',{action:'table'}),output=session.output?.resultLayerId||session.output?.taskId;
  if(['count','height'].includes(task))return input+buttons([['summary-download','Download summary'],...(session.restored?[['saved-outcome','View saved outcome']]:[])]);
  return input+buttons([...(['chart','quality','zones','compare'].includes(task)?[['reopen','Open result tool']]:[]),...(output?[['output-table','Inspect result records'],['output-download','Download result data']]:[])]);
 }
 async function run(){if(busy||!session)return;const l=current();if(!readyInput())return;session.notice='';
  if(task==='map')return handoff('map',()=>root.PortalComposer.open('map'));
  if(task==='handoff'){const native=hasNativeFiles();session.pending={key:inputKey(),projectId:root.PortalProjects.current.id,native};if(native)return handoff('handoff',()=>root.PortalProjects.handoff());busy=true;render();try{return await root.PortalProjects.handoff();}catch(error){session.notice=error.message;}finally{busy=false;render();}}
  activate();if(processingGoal()){session.mergeInputs=task==='merge'?allLayers().filter(eligible).map(l=>l.id):null;session.bufferStart={ids:(root.PortalTasks?.list()||[]).map(r=>r.id),key:inputKey()};return handoff(task,()=>layerTool('processing'));}
  if(task==='filter')return handoff('filter',()=>root.PortalGIS.action('attribute-select'));
  if(externalActions[task]){session.pending={key:inputKey(),layerId:l.id,mode:session.mode,sourceData:l.data};return handoff(task,()=>layerTool(externalActions[task]));}
  busy=true;const own=++revision,s=session,key=inputKey(),kind=task;s.message='Calculating full input summary…';render();
  try{const value=await goalSummary(kind,l,s.mode,s.field||null);if(own!==revision||s!==session||key!==inputKey())throw Error('The input changed. Calculate the summary again.');s.result={key,value,layerName:l.cfg.name,mode:s.mode};s.reviewed=false;s.saved=null;s.baseRevision=root.PortalProjects?.current?.revision||0;s.finished=false;s.message=kind==='count'?'Count complete.':value.field?'Summary complete. Missing values remain missing.':'No height field available';root.PortalWorkspaceActivity?.recordSummary({layerId:l.id,mode:s.mode,summary:value,field:value.field,coverage:coverage(l)});notify();return value;}
  catch(e){if(s===session)s.message=e.message;}finally{busy=false;render();}
 }
 function start(id,options={}){task=id;if(sessions.get(id)?.finished)sessions.delete(id);session=state(id);if(options.layerId){const l=root.PortalLayers.layers.get(options.layerId);if(eligible(l)){bind(l);root.PortalLayers.selectLayer(l.id);}}if(['all','selection','area'].includes(options.mode))session.mode=options.mode;if(!session.needsLayerChoice&&!session.layerId&&eligible(root.PortalDataWorkspace.current()))bind(root.PortalDataWorkspace.current());if(task==='filter')session.mode='all';if(options.direct)session.step=2;render();notify();}
 // Only the result of this handoff may advance its task. A previously loaded
 // layer can remain active throughout a new request, including after cancellation.
 function onlineData(action){
  const owner=session,project=root.PortalProjects.current.id,initial=current();
  const areaOnly=action==='area'&&eligible(initial)&&(task==='compare'||owner.step>=2);
  const request={focus:areaOnly?'area':'source',goalLabel:tasks.find(t=>t[0]===task)[1]};
  owner.online=request;
  const active=()=>owner===session&&owner.online===request&&owner.handoff===action&&project===root.PortalProjects.current.id;
  function advance(layer){
   if(!active()||!eligible(layer)||root.PortalLayers.layers.get(layer.id)!==layer)return false;
   if(!areaOnly&&action!=='second-data'){
    owner.mode=task==='compare'?'area':'all';
    owner.field='';
   }
   bind(layer);
   owner.step=preparation().some(item=>!item.ok&&item.action!=='packages'&&item.action!==null)?1:2;
   queueMicrotask(()=>{
    if(!active())return;
    open();
    notify();
   });
   return true;
  }
  if(areaOnly){
   request.areaOnly=true;
   request.onArea=area=>area===root.PortalDataWorkspace.area()&&advance(initial);
  }else{
   request.guided=true;request.requireArea=task==='compare';
   request.onLoaded=layer=>advance(action==='second-data'?initial:layer);
   const preview=root.PortalLayers.active;
   if(action!=='second-data'&&preview&&!eligible(preview)&&root.PortalDataSources?.describe(preview).originalAvailable)request.layer=preview;
  }
  handoff(action,()=>root.PortalDataWorkspace.open(request));
 }
 async function action(id){
  if(busy||!session)return;session.notice='';
  if(id==='result-step'||id==='review-step')return goToStep(id==='result-step'?2:3);
  if(id==='choose-height'){session.step=2;render();$('[data-workflow-field]').focus();return;}
  if(id==='engine')return handoff('engine',()=>root.PortalDeviceSettings.open('engine'));
  if(id==='select-input')return handoff('selection',()=>{const l=activate();if(l?.cfg.nativeSource)return root.PortalLayerActions.run('table',l.id);root.PortalGISSelection.start('box');});
  if(id==='area'||id==='second-data'||id==='data'&&!displayGoal())return onlineData(id);
  if(id==='adjust-map')return handoff('map-view',()=>root.portal.map.getCanvas().focus());
  if(id==='use-view'){session.areaChoice=true;render();$('[data-workflow-next]').focus();return;}
  if(id==='use-file'){if(eligible(current()))goToStep(1);return;}
  if(id==='data')return handoff('data',()=>root.PortalLayers.open('catalog'));
  if(id==='import'){session.importIds=new Set(allLayers().filter(eligible).map(l=>l.id));return handoff('import',()=>root.PortalLayers.open('file'));}
  if(id==='designer')return handoff('map',()=>root.PortalComposer.open('map'));
  if(id==='tasks')return handoff('buffer-review',()=>root.PortalTasks.open({taskId:session.output?.taskId}));
  if(id==='table')return handoff('table',()=>layerTool('table',task==='filter'?{mode:'selection',scope:'selection'}:{}));
  if(id.startsWith('layer:'))return handoff(id,()=>layerTool(id.slice(6)));
  if(id==='saved-outcome'){const saved=root.PortalWorkspaceActivity?.latest({kind:'summary',layerId:current()?.id,mode:session.mode});return handoff('outcome',()=>root.PortalWorkspaceActivity?.open(saved?{id:saved.id}:{}));}
  if(id==='packages')return handoff('packages',()=>root.PortalProjectPackages.open());
  if(id==='select-box'||id==='select-polygon')return handoff('filter',()=>{activate();root.PortalGISSelection.start(id==='select-box'?'box':'polygon');});
  if(id==='selection-download'){session.pending={key:inputKey(),layerId:current().id,mode:'selection',sourceData:current().data};return handoff('filter',()=>layerTool('export',{mode:'selection',scope:'selection'}));}
  if(id==='selected-new'){const s=session,key=inputKey();if(current()?.cfg.nativeSource)s.bufferStart={ids:(root.PortalTasks?.list()||[]).map(r=>r.id),key,selectionId:root.PortalNativeResults.selection(current())?.selectionId};return handoff('filter',async()=>{activate();const result=await root.PortalGIS.action('selected-new');if(result?.id&&root.PortalLayers.layers.get(result.id)===result&&s===session&&key===inputKey()){markOutput({resultLayerId:result.id,name:result.cfg.name,rows:result.data?.features?.length||0,partial:!!result.data?.provenance?.limited||!!result.viewLimited});render();}});}
  if(id==='output-table'||id==='output-download'){const outputId=session.output?.resultLayerId||root.PortalTasks?.get(session.output?.taskId)?.result?.layerId;if(!outputId){const row=root.PortalTasks?.get(session.output?.taskId);if(row?.execution==='native')return handoff('result',()=>id==='output-table'?root.PortalTasks.openNativeTable({...row.result,workspaceId:row.workspaceId,jobId:row.nativeId}):root.PortalNativeEngine.download(row.nativeId,'parquet'));return;}return handoff('result',()=>root.PortalLayerActions.run(id==='output-table'?'table':'export',outputId,{mode:'all'}));}
  if(id==='reopen'){const saved=session.restored&&root.PortalWorkspaceActivity?.latest({kind:task==='compare'?'comparison':task,layerId:current()?.id,mode:session.mode});if(saved)return handoff('outcome',()=>root.PortalWorkspaceActivity.open({id:saved.id}));if(task==='filter')return run();return handoff('result',()=>layerTool(externalActions[task],{resume:true}));}
  if(id==='projects')return handoff('project',()=>root.PortalProjects.open());
  if(id==='project-download'){if(task==='handoff'&&allLayers().some(l=>l.cfg.nativeSource)){session.notice='Use a complete Project package for native result files.';render();return;}if(task==='handoff')session.pending={key:inputKey(),projectId:root.PortalProjects.current.id,native:allLayers().some(l=>l.cfg.nativeSource)};const s=session;try{const value=await root.PortalProjects.exportFile();if(value&&s===session){s.notice='Project file downloaded. Summary values are a separate download.';render();}}catch(e){s.notice=e.message;render();}return;}
  if(id==='save'){busy=true;const s=session;render();try{const value=await root.PortalProjects.save();if(value&&s===session){s.saved={id:value.id,revision:value.revision};s.notice='Project saved in this browser.';}}catch(e){s.notice=e.message;}finally{busy=false;render();}return;}
  if(id==='summary-download'&&session.result){const r=session.result,data={goal:task,layer:r.layerName,recordScope:r.mode,summary:r.value,coverage:coverage(current()),createdAt:new Date().toISOString()},url=URL.createObjectURL(new Blob([JSON.stringify(data,null,2)],{type:'application/json'})),a=document.createElement('a');a.href=url;a.download='USBF-'+task+'-summary.json';a.click();setTimeout(()=>URL.revokeObjectURL(url),30000);session.notice='Summary downloaded. Keep it with your Project.';return render();}
 }
 function ensure(){if(dialog)return;dialog=document.createElement('dialog');dialog.id='task-guides-dialog';dialog.className='workspace-dialog workflow-dialog';dialog.setAttribute('aria-labelledby','workflow-heading');dialog.innerHTML=`
 <header class="workspace-dialog-heading"><h2 id="workflow-heading" data-i18n>Start a task</h2><button type="button" data-workflow-close aria-label="Close" data-i18n-aria-label>×</button></header>
 <div class="workspace-dialog-body">
  <section data-workflow-intro><h3 data-workflow-question tabindex="-1" data-i18n>What would you like to do?</h3><button type="button" data-project-resume hidden></button><div class="workflow-goal-filters" data-workflow-categories role="group" aria-label="Goal categories" data-i18n-aria-label></div><div data-workflow-cards class="workflow-goal-groups"></div><div class="project-example-entry" data-example-entry><button type="button" data-example-project data-i18n>Open an example Project</button><span data-i18n>Explore 30 DC GIS building records with a study area and attribute table.</span><small data-example-status role="status" data-i18n-system></small></div></section>
  <section data-workflow-guide hidden>
   <div class="workflow-goal-heading"><h3 data-workflow-title></h3><button type="button" data-workflow-change data-i18n>Change goal</button></div>
   <div class="workflow-progress"><progress data-workflow-progress max="5" value="0" aria-label="Current step" data-i18n-aria-label></progress><span data-workflow-progress-label></span></div>
   <details class="workflow-outline"><summary data-i18n>See all steps</summary><ol class="workflow-stepper" data-workflow-stepper aria-label="Workflow steps" data-i18n-aria-label></ol></details>

   <article class="workflow-step-panel"><header><h3 data-workflow-step-title tabindex="-1"></h3><span class="workflow-step-status" data-workflow-status role="status"></span></header><p class="workflow-step-description" data-workflow-instruction></p>
    <section data-workflow-requirements class="workflow-requirements" aria-live="polite"></section><div data-guide-panel="0"><p class="workflow-scope-choice" data-workflow-area-choice data-i18n-ignore></p><div class="workflow-actions" data-workflow-area-actions></div></div>
    <div data-guide-panel="1"><p data-workflow-files data-i18n-ignore></p><div class="workflow-actions" data-workflow-data-actions></div><label data-workflow-layer-wrap><span data-i18n>Analysis workset</span><select data-workflow-layer data-i18n-ignore></select></label><button type="button" data-workflow-use-map data-i18n>Use current map layers</button></div>
    <div data-guide-panel="2"><div data-workflow-record-controls><label><span data-i18n>Records to use</span><select data-workflow-scope><option value="all" data-i18n>All records in this layer</option><option value="selection" data-i18n>Selected records in this layer</option><option value="area" data-i18n>Records in a study area</option></select></label><button type="button" data-workflow-edit-area data-i18n-ignore hidden></button><p data-workflow-selected-count></p><label data-workflow-field-wrap><span data-i18n>Height field</span><select data-workflow-field></select></label></div><div data-workflow-operation-context></div><p data-workflow-filter-count></p><button type="button" class="primary workflow-tool-entry" data-workflow-run>Calculate summary</button><div data-workflow-step-tools class="workflow-actions workflow-step-tools"></div><p data-workflow-height-note data-i18n>Height summaries use positive finite values only; zero, negative sentinels and missing values are counted as unavailable. Original attributes remain unchanged.</p></div>
    <div data-guide-panel="3"><div class="workflow-actions" data-workflow-review-actions></div><label class="workflow-review-check"><input type="checkbox" data-workflow-reviewed><span data-i18n>I have reviewed the result and coverage notes</span></label></div>
    <label data-workflow-buffer-output><span data-workflow-output-label>Buffer result</span><select data-workflow-output data-i18n-ignore></select></label><p data-workflow-result-empty></p><div class="workflow-result" data-workflow-result></div><details data-workflow-coverage-details class="workflow-coverage-details"><summary data-i18n>Data coverage details</summary><div data-workflow-coverage></div></details>
    <div data-guide-panel="4"><div class="workflow-finished" data-workflow-finished hidden><h4 data-workflow-done-title tabindex="-1" data-i18n>Workflow complete</h4><div class="workflow-actions"><button type="button" data-workflow-map class="primary" data-i18n>Return to map</button><button type="button" data-workflow-another data-i18n>Choose another task</button></div></div><div class="workflow-actions" data-workflow-save-actions></div><p data-workflow-saved></p><button type="button" data-workflow-finish data-i18n>Finish without saving</button></div>
    <p data-workflow-message role="status"></p><p data-workflow-notice role="status"></p>
   </article><nav class="workflow-navigation" aria-label="Guide navigation" data-i18n-aria-label><button type="button" data-workflow-back data-i18n>Back</button><button type="button" class="primary" data-workflow-next>Continue</button></nav>
      <details class="workflow-context"><summary data-i18n>Task inputs</summary><p><span data-i18n>Study area</span>: <b data-workflow-area data-i18n-ignore></b></p><p><span data-i18n>Input data</span>: <b data-workflow-workset data-i18n-ignore></b></p><p><span data-i18n>Execution</span>: <b data-workflow-execution></b></p></details><details class="workflow-explanation"><summary data-i18n>About this step</summary><p class="workflow-step-why" data-workflow-why></p></details>
  </section>
 </div>`;document.body.append(dialog);
  resume=document.createElement('button');resume.type='button';resume.className='workflow-resume';resume.dataset.workflowResume='';resume.hidden=true;resume.onclick=()=>open();document.body.append(resume);
  toolRenderObserver=new MutationObserver(updateResume);new MutationObserver(updateResume).observe(document.body,{subtree:true,attributes:true,attributeFilter:['open']});
  $('[data-workflow-close]').onclick=()=>dialog.close();dialog.addEventListener('close',()=>{updateResume();notify();});
  $('[data-workflow-change]').onclick=pickGoal;
  $('[data-workflow-another]').onclick=pickGoal;
  $('[data-workflow-map]').onclick=()=>{dialog.close();root.portal.map.getCanvas().focus();};
  $('[data-workflow-run]').onclick=run;
  $('[data-workflow-next]').onclick=()=>{if(!busy&&checks()[session.step])goToStep(Math.min(4,session.step+1));};
  $('[data-workflow-back]').onclick=()=>{if(!busy)goToStep(Math.max(0,session.step-1));};
  $('[data-workflow-layer]').onchange=e=>{const l=root.PortalLayers.layers.get(e.target.value);if(eligible(l))bind(l);else{session.layerId=null;session.needsLayerChoice=true;}render();};
  $('[data-workflow-edit-area]').onclick=()=>onlineData('area');
  $('[data-workflow-scope]').onchange=e=>{
   session.mode=e.target.value;render();
   if(session.mode==='area'&&!root.PortalDataWorkspace.area())onlineData('area');
  };$('[data-workflow-field]').onchange=e=>{session.field=e.target.value;render();};
  $('[data-workflow-use-map]').onclick=()=>{session.displayReviewed=true;render();};$('[data-workflow-reviewed]').onchange=e=>{session.reviewed=e.target.checked;session.finished=false;render();};
  $('[data-workflow-output]').onchange=e=>void chooseBuffer(e.target.value);
  $('[data-workflow-finish]').onclick=()=>{if(checks()[3]){session.finished=true;render();focusGuide();}};
  dialog.addEventListener('change',notify);dialog.addEventListener('click',()=>{queueMicrotask(notify);});
  dialog.addEventListener('click',e=>{
   const categoryButton=e.target.closest('[data-workflow-category]');
   if(categoryButton){category=categoryButton.dataset.workflowCategory;render();return;}
   const goal=e.target.closest('[data-workflow]');
   if(goal&&!busy){start(goal.dataset.workflow);focusGuide();return;}
   const step=e.target.closest('[data-workflow-step]');
   if(step&&!busy){$('.workflow-outline').open=false;goToStep(Number(step.dataset.workflowStep));return;}
   const button=e.target.closest('[data-guide-action]');
   if(button)void action(button.dataset.guideAction);
  });
 }
 function open(intent,options={}){ensure();if(busy)return;syncProject();if(!intent&&!dialog.open&&session?.finished)session=null;if(intent&&tasks.some(t=>t[0]===intent))start(intent,{...options,direct:true});if(session?.handoff==='import'){const added=allLayers().filter(l=>eligible(l)&&!session.importIds?.has(l.id));if(added.length===1&&!displayGoal()&&task!=='zones'&&task!=='merge'&&task!=='compare')bind(added[0]);session.importIds=null;}
  if(session?.handoff==='packages'&&current()?.cfg.nativeSource)nativeChecks.delete(nativeCheckKey(current()));if(session){session.handoff=null;session.online=null;}document.querySelectorAll('dialog[open]').forEach(d=>{if(d!==dialog)d.close();});root.PortalDataWorkspace.hide();render();if(!dialog.open)dialog.showModal();focusGuide();updateResume();}
 document.addEventListener('click',e=>{if(e.target.closest('[data-task-guides]'))open();});
 document.addEventListener('portal-data-workspace-open',updateResume);
 document.addEventListener('portal-data-workspace-close',()=>queueMicrotask(updateResume));
 document.addEventListener('portal-panel-dismissed',e=>{if(e.detail?.id==='dataWorkspace')updateResume();});
 for(const name of ['portal-language-changed','portal-layers-changed','portal-bulk-selection-changed','portal-data-context-changed','portal-tasks-changed','portal-presentation-changed','portal-style-changed','portal-basemap-changed','portal-native-engine-changed'])document.addEventListener(name,()=>{if(dialog)render();});
 function acceptExternal(detail){
  const expected={download:'data',filter:'data',chart:'chart',compare:'comparison',handoff:null}[task],pending=session?.pending;
  if(!pending||detail.projectId&&detail.projectId!==root.PortalProjects.current.id||pending.key!==inputKey())return;
  if(task==='handoff'){
   if(!['package','project-file'].includes(detail.kind)||detail.kind==='project-file'&&pending.native)return;
   session.areaChoice=true;session.displayReviewed=true;markOutput({labelKey:detail.kind==='package'?'Complete Project package created':'Project file downloaded',name:detail.path||detail.name||''});session.artifact=detail;render();return;
  }
  if(!expected||detail.kind!==expected)return;const l=current();if(detail.layerId!==l?.id||detail.sourceData&&detail.sourceData!==l.data||detail.areaData&&detail.areaData!==root.PortalDataWorkspace.area()?.data)return;
  const mode=root.PortalDataWorkspace.normalize(detail.mode||session.mode);if(!['all','selection','area'].includes(mode)||task==='filter'&&mode!=='selection')return;
  if(mode==='selection'&&l.cfg.nativeSource&&detail.selectionId&&detail.selectionId!==root.PortalNativeResults.selection(l)?.selectionId)return;
  if(detail.layerIds?.some((id,i)=>i===1&&detail.rightSourceData&&root.PortalLayers.layers.get(id)?.data!==detail.rightSourceData))return;
  if(task!=='filter')session.mode=mode;session.dependencies=(detail.layerIds||[]).filter(id=>id!==l.id);session.pending.key=inputKey();
  markOutput({labelKey:({download:'Data file downloaded',filter:'Selected records downloaded',chart:'Chart generated',compare:'Source comparison complete'})[task],name:l.cfg.name,records:detail.records});session.artifact=detail;render();
 }
 document.addEventListener('portal-workflow-output',e=>acceptExternal(e.detail||{}));
 document.addEventListener('portal-study-report-created',e=>{const d=e.detail,s=session;if(!s||task!==d.kind||!s.pending||s.pending.key!==inputKey()||d.layerId!==current()?.id||!root.PortalStudyReports.matches({kind:task,layerId:d.layerId,mode:d.mode}))return;s.mode=d.mode;s.dependencies=d.zoneLayerId?[d.zoneLayerId]:[];markOutput({labelKey:task==='quality'?'Data quality report ready':'Area summary layer created',resultLayerId:d.outputLayerId,name:current().cfg.name});s.artifact=d.report;s.pending.key=inputKey();render();});
 document.addEventListener('portal-project-state-changed',e=>{if(restoring)return;const changed=projectState.id&&projectState.id!==e.detail.id;projectState=e.detail;if(changed){syncProject();render();}else if(session){if(session.saved&&(e.detail.dirty||e.detail.revision!==session.saved.revision)){session.saved=null;session.finished=false;if(dialog)render();}else if(!e.detail.dirty&&e.detail.revision>session.baseRevision&&checks()[3]&&!session.saved){session.saved={id:e.detail.id,revision:e.detail.revision};if(dialog)render();}}});
 document.addEventListener('portal-map-output-created',e=>{if(task!=='map'||!session||e.detail.action==='preview'||e.detail.projectId&&e.detail.projectId!==root.PortalProjects?.current?.id)return;session.areaChoice=true;session.displayReviewed=true;session.output={key:mapKey(),action:e.detail.action};session.reviewed=false;session.finished=false;session.saved=null;session.baseRevision=root.PortalProjects?.current?.revision||0;session.notice='Result ready. Continue to review it.';render();});
 document.addEventListener('portal-ready',()=>root.portal.map.on('moveend',()=>{if(session&&task==='map')render();}));
 function portableSummary(value){const result={};for(const key of ['records','field','valid','missing','min','max','mean','median','sum']){const v=value?.[key];if(key==='field'){if(v===null||typeof v==='string')result.field=v;}else if(v===null||typeof v==='number'&&Number.isFinite(v))result[key]=v;}return Number.isInteger(result.records)&&result.records>=0?result:null;}
 function serialize({layerKeys}={}){
  const keys=layerKeys||new Map(allLayers().map((l,i)=>[l.id,'layer-'+(i+1)])),rows=[];
  for(const [goal,s]of sessions){const l=root.PortalLayers.layers.get(s.layerId),layerKey=keys.get(s.layerId)||null,entry={goal,step:s.step,layerKey,mode:s.mode,field:s.field||'',areaChoice:!!s.areaChoice,displayReviewed:!!s.displayReviewed};const a=root.PortalDataWorkspace.area();if(a&&keys.has(a.id))entry.areaKey=keys.get(a.id);
   if(layerKey&&l&&!l.cfg.nativeSource&&(s.mode==='selection'||goal==='filter')){const positions=new Map(l.data.features.map((f,i)=>[f,i]));entry.selectionRows=root.PortalGISSelection.features(l).map(f=>positions.get(f)).filter(Number.isInteger).sort((a,b)=>a-b);}
   const fresh=stateInputKey(goal,s);if(layerKey&&s.result?.key===fresh){const value=portableSummary(s.result.value);if(value)entry.summary={value,layerName:s.result.layerName,mode:s.result.mode};}
   if(s.output?.key===fresh){const output=s.output.resultLayerId||root.PortalTasks?.get(s.output.taskId)?.result?.layerId;if(output&&keys.has(output))entry.outputLayerKey=keys.get(output);}
   const dependencies=(s.mergeInputs||s.dependencies||[]).filter(id=>keys.has(id)).map(id=>keys.get(id));if(dependencies.length)entry.dependencies=Array.from(new Set(dependencies));rows.push(entry);
  }
  return root.PortalTaskGuidesCore.validate({version:1,activeGoal:session?task:null,category,goals:rows},{layerKeys:new Set(keys.values())});
 }
 function signature(){return JSON.stringify(serialize());}
 function adoptProject(id){projectId=id;projectState={};}
 async function restore(value,{layersByKey=new Map(),projectId:id}={}){
  restoring=true;revision++;sessions.clear();session=null;projectId=id||root.PortalProjects?.current?.id||null;projectState={};
  try{const saved=root.PortalTaskGuidesCore.validate(value);if(saved.activeGoal)ensure();const get=key=>layersByKey instanceof Map?layersByKey.get(key):layersByKey[key];category=saved.category;
   for(const entry of saved.goals){const s=state(entry.goal),l=get(entry.layerKey);Object.assign(s,{step:entry.step,layerId:l?.id||null,needsLayerChoice:!l&&entry.goal!=='map'&&entry.goal!=='handoff',mode:entry.mode,field:entry.field,areaChoice:entry.areaChoice,displayReviewed:entry.displayReviewed,restored:true,dependencies:(entry.dependencies||[]).map(key=>get(key)?.id).filter(Boolean),notice:'Task restored. Review the checked inputs and saved outcomes before continuing.'});
    if(entry.goal==='merge')s.mergeInputs=s.dependencies.slice();
    if(l&&!l.cfg.nativeSource&&entry.selectionRows){if(entry.selectionRows.every(n=>n<l.data.features.length))root.PortalGISSelection.set(l,entry.selectionRows.map(n=>l.data.features[n]),'replace');else s.notice='The saved selection no longer matches this data. Select records again.';}
   }
   if(saved.activeGoal){task=saved.activeGoal;session=sessions.get(task);if(session?.layerId)root.PortalDataWorkspace.chooseWorkset(session.layerId);root.PortalDataWorkspace.setMode?.(session.mode,{notify:false});const entry=saved.goals.find(g=>g.goal===task);if(entry?.areaKey&&get(entry.areaKey)&&(session.mode==='area'||task==='compare'))root.PortalDataWorkspace.chooseArea(get(entry.areaKey).id);}
   // Recompute small browser summaries from restored source objects. Native summaries remain
   // available in saved Outcomes; opening a Project does not start a full native scan.
   for(const entry of saved.goals){const s=sessions.get(entry.goal),l=get(entry.layerKey);if(!l)continue;
    const countOnly=entry.goal==='count',small=l.data?.features?.length<=20000,areaFits=s.mode!=='area'||l.data?.features?.length<=1500;
    if(entry.summary&&!l.cfg.nativeSource&&eligible(l)&&(small||countOnly)&&areaFits){
     try{
      const value=await goalSummary(entry.goal,l,s.mode,s.field||null);
      // Earlier count snapshots also included numeric field summaries unrelated to their count.
      const same=countOnly?value.records===entry.summary.value.records:JSON.stringify(portableSummary(value))===JSON.stringify(entry.summary.value);
      if(same)s.result={key:stateInputKey(entry.goal,s),value,layerName:l.cfg.name,mode:s.mode};
      else s.notice='The saved result does not match these records. Run the result step again.';
     }catch(_){s.notice='The restored input needs attention. Run the result step after fixing its requirements.';}
    }
    const output=get(entry.outputLayerKey);if(output)s.output={key:stateInputKey(entry.goal,s),resultLayerId:output.id,name:output.cfg.name,rows:output.cfg.nativeSource?.recordCount??output.data?.features?.length??0,partial:output.cfg.nativeSource?output.data?.provenance?.nativeJobStatus==='partial':!!output.data?.provenance?.limited};
   }
   if(dialog)render();updateResume();return {restored:saved.goals.length};
  }catch(error){sessions.clear();session=null;if(dialog)render();return {restored:0,warning:error.message};}finally{restoring=false;}
 }
 root.PortalTaskGuides={open,coverage,renderCoverage,summarize,serialize,restore,signature,adoptProject,requirements:()=>session?prerequisites():[]};
})(globalThis);
