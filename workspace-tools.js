/* Toolbar entry points and browser-local drawing. */
(function(){
 'use strict';
 const $=s=>document.querySelector(s),empty=()=>({type:'FeatureCollection',features:[]});
 const labelLimit=64;
 let map,active=false,kind='Polygon',points=[],settings={},annotations=new Map(),lastBuildingLayer=null,studyAreaId=null;
 const esc=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
 function buildingLayers(){
  return Array.from(window.PortalLayers?.layers.values()||[]).filter(l=>{
   if(window.PortalAnalysisData?.isBuildingLayer(l))return true;
   const source=window.PortalDataSources?.describe(l);
   return source?.kind==='provider'&&source.originalAvailable;
  });
 }
 function fillBuildings(select,preferred){
  if(!select)return;const choices=buildingLayers(),value=preferred||select.value||lastBuildingLayer||PortalLayers.active?.id;
  select.innerHTML=choices.length?choices.map(l=>'<option value="'+esc(l.id)+'">'+esc(l.cfg.name)+'</option>').join(''):'<option value="" data-i18n>Choose a source in the next step</option>';
  select.value=choices.some(l=>l.id===value)?value:choices[0]?.id||'';
 }
 function studyStatus(){
  if(!$('#study-area-dialog'))return;
  const layer=PortalLayers.layers.get($('#study-buildings').value);
  const area=PortalLayers.layers.get(studyAreaId);
  const loaded=!!layer&&PortalDataWorkspace.ready(layer);
  $('#study-summarize').hidden=!loaded;
  $('#study-download').hidden=!loaded;
  $('#study-summarize').disabled=!area;
  $('#study-download').disabled=!area;
  $('#study-add-data').classList.toggle('primary',!loaded);
  $('#study-add-data').textContent=loaded?'Load another source for this area':'Load buildings in this area';
  $('#study-add-data').disabled=!area;
  $('#study-buildings').closest('label').hidden=!layer;
  $('#study-area-name').textContent=area?.cfg.name||'Study area';
  $('#study-message').textContent=!area?'This study area was removed. Draw another area to continue.':loaded?'Use the loaded building records that touch your boundary.':'Your boundary is ready. Choose a source and load the original records.';
 }
 function loadDrawnArea(){
  const layer=PortalLayers.layers.get($('#study-buildings').value);
  const area=PortalLayers.layers.get(studyAreaId);
  if(!area)return;
  const mask=area.data.features.length===1?area.data.features[0]:turf.union(area.data);
  const range=PortalGISRange.value(PortalGISCore.validateMask(mask),area.cfg.name,{kind:'layer-mask',layer:area.cfg.name,crs:'EPSG:4326'});
  const selected=layer&&!PortalDataWorkspace.ready(layer);
  const options=selected?{layer,focus:'area'}:{sourceId:'catalog:usbf-live',focus:'source'};
  $('#study-area-dialog').close();
  PortalDataWorkspace.open({...options,range});
 }
 function openStudyArea(id,options={}){
  const area=PortalLayers.layers.get(id);if(!area)return;studyAreaId=id;
  if(!$('#study-area-dialog')){
   const d=document.createElement('dialog');d.id='study-area-dialog';d.className='workspace-dialog analysis-study-dialog';d.setAttribute('aria-labelledby','study-area-title');
   d.innerHTML='<div class="workspace-dialog-heading"><h2 id="study-area-title" data-i18n>Use your study area</h2><button data-close-study aria-label="Close" data-i18n-aria-label>×</button></div><div class="workspace-dialog-body"><p id="study-area-name" class="analysis-study-name"></p><p data-i18n>Include each building that touches or overlaps this area. Its full outline and height are kept.</p><label data-i18n>Building dataset<select id="study-buildings"></select></label><p id="study-message" class="workspace-message" role="status" data-i18n-system></p><div class="workspace-actions"><button type="button" class="primary" id="study-summarize" data-i18n>Summarize buildings</button><button type="button" id="study-download" data-i18n>Download buildings</button><button type="button" id="study-add-data" data-i18n-system></button></div></div>';
   document.body.append(d);d.querySelector('[data-close-study]').onclick=()=>d.close();$('#study-buildings').onchange=()=>{lastBuildingLayer=$('#study-buildings').value;studyStatus();};
   for(const [button,action] of [['study-summarize','stats'],['study-download','download']])$('#'+button).onclick=()=>{const buildingId=$('#study-buildings').value;lastBuildingLayer=buildingId;d.close();PortalAnalysis.openStudyArea(buildingId,studyAreaId,{action}).catch(e=>notify(e.message));};
   $('#study-add-data').onclick=()=>{try{loadDrawnArea();}catch(error){$('#study-message').textContent=error.message;}};
  }
  fillBuildings($('#study-buildings'),options.buildingLayerId||lastBuildingLayer);studyStatus();if(!$('#study-area-dialog').open)$('#study-area-dialog').showModal();
 }
 function notify(text){if(window.portal?.toast)portal.toast(text);else $('#status-message').textContent=text;}
 function closeMenus(){document.querySelectorAll('.tools-menu[open]').forEach(d=>d.open=false);}
 function createDialog(){
  if($('#drawing-dialog'))return;
  const d=document.createElement('dialog');d.id='drawing-dialog';d.className='workspace-dialog';d.innerHTML='<div class="workspace-dialog-heading"><h2 data-i18n>Draw on the map</h2><button data-close-drawing aria-label="Close" data-i18n-aria-label>×</button></div><div class="workspace-dialog-body"><p data-i18n>Draw a study area, a line or a point. Finished drawings become map layers you can keep and download.</p><form id="drawing-form" class="workspace-form"><label data-i18n>Geometry<select id="draw-kind"><option value="Polygon" data-i18n>Polygon / study area</option><option value="LineString">Line</option><option value="Point" data-i18n>Point / annotation</option></select></label><label id="draw-buildings-wrap" data-i18n>Building dataset<select id="draw-buildings"></select></label><label data-i18n>Layer name<input id="draw-name" value="Area of interest" maxlength="80" required></label><div class="form-row"><label data-i18n>Label (optional)<input id="draw-label" maxlength="64" placeholder="Study area" data-i18n-placeholder></label><label data-i18n>Color<input id="draw-color" type="color" value="#377c64"></label></div><div class="workspace-actions"><button class="primary" type="submit" data-i18n>Start drawing</button></div><p class="workspace-message" id="draw-message" role="status" data-i18n-system></p></form></div>';document.body.append(d);
  d.querySelector('[data-close-drawing]').onclick=()=>d.close();$('#draw-kind').onchange=()=>$('#draw-buildings-wrap').hidden=$('#draw-kind').value!=='Polygon'||!$('#draw-buildings').value;$('#drawing-form').onsubmit=e=>{e.preventDefault();settings={name:$('#draw-name').value.trim()||'Drawing',label:$('#draw-label').value.trim(),color:$('#draw-color').value,buildingLayerId:$('#draw-buildings').value};kind=$('#draw-kind').value;lastBuildingLayer=settings.buildingLayerId||lastBuildingLayer;d.close();start();};
 }
 function open(){if(!map){notify('The map is still loading.');return;}createDialog();fillBuildings($('#draw-buildings'),PortalAnalysisData.isBuildingLayer(PortalLayers.active)?PortalLayers.active.id:lastBuildingLayer);$('#draw-kind').onchange();$('#draw-message').textContent='';$('#drawing-dialog').showModal();}
 function preview(){const fs=points.map(p=>({type:'Feature',properties:{},geometry:{type:'Point',coordinates:p}}));if(points.length>1)fs.push({type:'Feature',properties:{},geometry:{type:'LineString',coordinates:points}});map.getSource('workspace-drawing')?.setData({type:'FeatureCollection',features:fs});$('#draw-progress').textContent=kind==='Point'?'Click a location':points.length+' points · click to add';}
 function start(){cancel();portal.setTool('explore');active=true;points=[];map.doubleClickZoom.disable();map.getCanvas().style.cursor='crosshair';$('#drawing-strip').hidden=false;$('#draw-finish').hidden=kind==='Point';$('#tool-hint').textContent='Click to add corners. Finish to save; Esc to cancel.';preview();}
 function cancel(){active=false;points=[];map?.getSource('workspace-drawing')?.setData(empty());if(map){map.doubleClickZoom.enable();map.getCanvas().style.cursor='';}const s=$('#drawing-strip');if(s)s.hidden=true;}
 function click(e){if(!active)return;const p=[e.lngLat.lng,e.lngLat.lat];if(!p.every(Number.isFinite)||Math.abs(p[0])>180||Math.abs(p[1])>85){notify('Draw within the map’s supported geographic extent.');return;}if(points.length>=500){notify('A drawing can contain up to 500 points.');return;}if(!points.length||Math.abs(points.at(-1)[0]-p[0])+Math.abs(points.at(-1)[1]-p[1])>1e-10)points.push(p);preview();if(kind==='Point')finish();}
 async function finish(){
  if(!active)return;
  const minimum=kind==='Polygon'?3:kind==='LineString'?2:1;if(points.length<minimum){notify('Add at least '+minimum+' points.');return;}
  const geometry={type:kind,coordinates:kind==='Point'?points[0]:kind==='Polygon'?[[...points,points[0]]]:points.slice()};
  const f={type:'Feature',properties:{label:settings.label,source:'User drawing',created_at:new Date().toISOString()},geometry};
  if(kind==='Polygon'&&window.turf){if(turf.kinks(f).features.length||turf.area(f)<.01){notify('The polygon crosses itself or has no area. Undo a vertex and try again.');return;}}
  const config={...settings},geometryKind=kind,d={type:'FeatureCollection',name:config.name,features:[f],provenance:{role:'user-drawing',crs:'EPSG:4326',createdAt:f.properties.created_at,geometryQuality:'full-source',scope:'complete-drawing'}};
  try{cancel();const layer=await PortalLayers.addGeoJSON(config.name,d,{color:config.color,sourceKind:'drawing',analysisQuality:'full-source',originalCrs:'EPSG:4326',provenance:d.provenance,attribution:'User drawing'});if(layer){restoreLayerLabels(layer);if(geometryKind==='Polygon')openStudyArea(layer.id,{buildingLayerId:config.buildingLayerId});}notify('Drawing added as a vector layer.');return layer;}
  catch(e){notify('Drawing could not be added: '+e.message);}
 }
 function addLabel(l,f,index=0){
  const canvas=document.createElement('canvas'),ctx=canvas.getContext('2d');ctx.font='13px sans-serif';canvas.width=Math.ceil(Math.min(470,ctx.measureText(f.properties.label).width+18));canvas.height=30;ctx.font='13px sans-serif';ctx.fillStyle='#ffffff';ctx.fillRect(0,0,canvas.width,canvas.height);ctx.strokeStyle='#d1ded5';ctx.strokeRect(.5,.5,canvas.width-1,canvas.height-1);ctx.fillStyle='#294a35';ctx.textBaseline='middle';ctx.fillText(f.properties.label,9,15,450);
  const id=l.id+'-annotation'+(index?'-'+index:'');map.addImage(id,ctx.getImageData(0,0,canvas.width,canvas.height));map.addSource(id,{type:'geojson',data:{type:'FeatureCollection',features:[f]}});map.addLayer({id,type:'symbol',source:id,layout:{'icon-image':id,'icon-anchor':'left','icon-offset':[9,0],'icon-allow-overlap':true,visibility:l.visible?'visible':'none'},paint:{'icon-opacity':l.opacity}});return id;
 }
 function removeLabels(id){for(const label of annotations.get(id)||[]){if(map.getLayer(label))map.removeLayer(label);if(map.getSource(label))map.removeSource(label);if(map.hasImage(label))map.removeImage(label);}annotations.delete(id);}
 function restoreLayerLabels(l){
  if(!map||!l||!PortalLayers.layers.has(l.id))return [];
  const p=l.data?.provenance||l.cfg.provenance;if(p?.role!=='user-drawing')return [];
  const features=(l.data?.features||[]).filter(f=>f.geometry?.type==='Point'&&typeof f.properties?.label==='string'&&f.properties.label.trim());
  if(features.length>labelLimit)throw Error('This drawing has too many labels. Keep up to '+labelLimit+' labels in a layer, or split the drawing into smaller layers.');
  if(annotations.has(l.id)&&(annotations.get(l.id)||[]).every(id=>map.getLayer(id)&&map.getSource(id)&&map.hasImage(id))){syncLabels();return annotations.get(l.id).slice();}
  removeLabels(l.id);
  const ids=features.map((f,index)=>addLabel(l,f,index));if(ids.length)annotations.set(l.id,ids);return ids;
 }
 function syncLabels(){if(!map)return;for(const [id,labels] of annotations){const l=PortalLayers.layers.get(id);if(!l)removeLabels(id);else for(const label of labels)if(map.getLayer(label)){map.setLayoutProperty(label,'visibility',l.visible?'visible':'none');map.setPaintProperty(label,'icon-opacity',l.opacity);}}}
 function init(){if(map||!window.portal?.ready)return;map=portal.map;map.addSource('workspace-drawing',{type:'geojson',data:empty()});map.addLayer({id:'workspace-drawing-line',type:'line',source:'workspace-drawing',filter:['==',['geometry-type'],'LineString'],paint:{'line-color':'#236a58','line-width':2,'line-dasharray':[3,2]}});map.addLayer({id:'workspace-drawing-vertices',type:'circle',source:'workspace-drawing',filter:['==',['geometry-type'],'Point'],paint:{'circle-radius':4,'circle-color':'#ffffff','circle-stroke-color':'#236a58','circle-stroke-width':2}});
  const strip=document.createElement('div');strip.id='drawing-strip';strip.className='draw-strip';strip.hidden=true;strip.innerHTML='<span id="draw-progress" data-i18n-system></span><button id="draw-undo" data-i18n>Undo</button><button class="draw-finish" id="draw-finish" data-i18n>Finish</button><button id="draw-cancel" data-i18n>Cancel</button>';$('.map-surface').append(strip);$('#draw-undo').onclick=()=>{points.pop();preview();};$('#draw-finish').onclick=finish;$('#draw-cancel').onclick=cancel;
  ['portal-layers-changed','portal-style-changed'].forEach(e=>document.addEventListener(e,()=>{syncLabels();if($('#drawing-dialog')?.open)fillBuildings($('#draw-buildings'));if($('#study-area-dialog')?.open){fillBuildings($('#study-buildings'));studyStatus();}}));
 }
 document.addEventListener('input',e=>{if(e.target.matches('[data-added-opacity]'))syncLabels();});
 document.addEventListener('portal-ready',init);
 document.addEventListener('click',e=>{const b=e.target.closest('[data-workspace-tool]');if(b){closeMenus();const t=b.dataset.workspaceTool;if(['statistics','analysis','chart'].includes(t)){cancel();window.PortalAnalysis?.open(t==='statistics'?'stats':t);}else if(t==='draw')open();else if(t==='model-import')window.PortalLocalModels?.open();else if(t==='settings')window.PortalSettings?.open();else if(['map','download'].includes(t))window.PortalComposer?.open(t);}
  if(!e.target.closest('.tools-menu'))closeMenus();else if(e.target.closest('.tools-popover button'))closeMenus();if(active&&e.target.closest('[data-tool],[data-open-models]'))cancel();
 });
 document.addEventListener('keydown',e=>{if(!active||/INPUT|SELECT|TEXTAREA/.test(e.target.tagName))return;if(e.key==='Escape'){e.preventDefault();e.stopImmediatePropagation();cancel();}if(e.key==='Enter'){e.preventDefault();e.stopImmediatePropagation();finish();}if(e.key==='Backspace'){e.preventDefault();points.pop();preview();}});
 window.PortalDraw={open,start,cancel,finish,click,openStudyArea,restoreLayerLabels,labelLimit,labelLayerIds:l=>(annotations.get(typeof l==='string'?l:l?.id)||[]).slice(),get active(){return active;},get points(){return points.map(p=>p.slice());}};init();
})();
