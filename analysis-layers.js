/* Explicit original-data loading creates a separate, portable analysis layer. */
(function(root){
 'use strict';
 const jobs=new WeakMap(),messages=new WeakMap();let dialog,source=null,rangeWidget,boundaryController;
 const esc=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
 const linked=l=>!!(l&&root.PortalLayers?.layers.get(l.id)===l);
 const direct=l=>!!root.PortalAnalysisData?.capabilities(l).geometryAnalysis;
 function note(l,text,error=false,empty=null){messages.set(l,{text,error,empty});root.PortalLayers?.refresh();}
 async function load(l,{range=null,signal=null,parentTaskId=null,openTable=true}={}){
  if(!linked(l)||!direct(l)||jobs.has(l))return;if(!range)throw Error('Save and choose a study area before loading original records.');
  const controller=new AbortController(),stop=()=>controller.abort();signal?.addEventListener('abort',stop,{once:true});if(signal?.aborted)controller.abort();jobs.set(l,controller);note(l,'Loading original records for this area…');let taskId=null;
  try{
   if(root.PortalTasks)taskId=await PortalTasks.startBrowser({name:l.cfg.name+' · '+range.label,source:l,range,parentId:parentTaskId,cancel:()=>controller.abort()});
   const snapshot=root.PortalGISCore?await root.PortalGISCore.capture(l,{range:range||await root.PortalGISRange.view(),signal:controller.signal,allowEmpty:true,onProgress:(n,t)=>{note(l,'Loading area parts… '+n+' / '+t);if(taskId)void root.PortalTasks.progress(taskId,n,t);}}):await root.PortalAnalysisData.capture(l,{scope:'view',map:root.portal.map,signal:controller.signal,allowEmpty:true});
   if(!linked(l)||controller.signal.aborted)throw new DOMException('Loading cancelled.','AbortError');
   if(!snapshot.features.length){
    const provenance=snapshot.provenance||{},partial=!!provenance.limited||provenance.loadingCoverage?.completePlan===false;
    const text=partial?'The checked part of this boundary returned no records. Coverage is partial.':'No records were returned for this boundary. Check the source coverage or choose another area.';
    if(taskId)await root.PortalTasks.finishBrowser(taskId,null,{emptyProvenance:provenance});
    note(l,text,false,{partial,coverage:provenance.loadingCoverage||null,release:provenance.release||null});return null;
   }
   const data=root.PortalAnalysisData.sourceGeoJSON(snapshot);root.PortalDataWorkspace?.tag(data,l,range);const p=data.provenance;
   const loaded=await root.PortalLayers.addGeoJSON(l.cfg.name+' · '+(range?.label||'analysis area'),data,{sourceFormat:'geojson',dataRole:p.featureRole,...(p.release?.releaseRef?{releaseRef:JSON.parse(JSON.stringify(p.release.releaseRef))}:{}),heightField:p.heightField||undefined,allowHeight:p.autoHeight,license:l.cfg.license,attribution:l.cfg.attribution,page:l.cfg.page,sourceUrl:l.cfg.page,provider:l.cfg.provider,provenance:p,sourceNote:'Original records for the captured area. This layer stays fixed when the map moves.'},{restore:true});
   note(l,'Analysis layer added for the captured area.');if(root.PortalLocalCache?.enabled)void root.PortalLocalCache.store(loaded).catch(()=>{});if(openTable)root.PortalInventory?.openTable(loaded.id,{scope:'loaded'});if(taskId)await root.PortalTasks.finishBrowser(taskId,loaded);return loaded;
  }catch(error){if(error.message==='No original data could be loaded for this range.'||error.message==='No records in the chosen scope. Load a neighborhood or adjust the layer filters.')error=new Error('No records were returned for this boundary. Check the source coverage or choose another area.');if(taskId)await root.PortalTasks.failBrowser(taskId,error);note(l,error.name==='AbortError'?'Loading cancelled.':error.message||'Original data could not load. Try again.',error.name!=='AbortError');}
  finally{signal?.removeEventListener('abort',stop);jobs.delete(l);root.PortalLayers?.refresh();}
 }
 function cancel(l){jobs.get(l)?.abort();}
 function safeLinks(l){return (l?.cfg?.links||[]).filter(link=>{try{const u=new URL(link[1]);return u.protocol==='https:'&&!u.username&&!u.password;}catch(_){return false;}});}
 function open(l){
  if(root.PortalDataWorkspace){root.PortalDataWorkspace.open({layer:l});return;}
  if(!linked(l))return;source=l;
  if(!dialog){dialog=document.createElement('dialog');dialog.id='analysis-data-options';dialog.className='analysis-data-options';document.body.append(dialog);dialog.addEventListener('close',()=>boundaryController?.abort());dialog.addEventListener('click',event=>{
   const b=event.target.closest('button');if(!b)return;
   if(b.hasAttribute('data-close-analysis-options')){dialog.close();return;}
   const active=source;if(!linked(active)){dialog.close();return;}
   if(b.hasAttribute('data-load-source-area')){b.disabled=true;boundaryController=new AbortController();const signal=boundaryController.signal;rangeWidget.resolve(signal).then(range=>{if(!dialog.open||source!==active||signal.aborted)return;dialog.close();load(active,{range});}).catch(error=>{if(error.name!=='AbortError')dialog.querySelector('[data-analysis-range-message]').textContent=error.message;}).finally(()=>b.disabled=false);return;}
   if(b.dataset.analysisImport){dialog.close();root.PortalImport.open(b.dataset.analysisImport);return;}
   if(b.hasAttribute('data-analysis-provider')){dialog.close();root.PortalLayerPurpose.original(active);return;}
   if(b.dataset.analysisCatalog){const cfg=root.PortalLayers.catalog.find(c=>c.id===b.dataset.analysisCatalog);if(!cfg)return;dialog.close();addCatalog(cfg).catch(error=>root.portal?.toast(error.message||'The data source could not load.'));}
  });}
  const choices=root.PortalLayers.catalog.filter(c=>c.type==='viewport'&&c.driver!=='usbf');
  dialog.innerHTML='<header><div><h2 data-i18n>Load analyzable building data</h2><p>'+esc(l.cfg.name)+'</p></div><button type="button" data-close-analysis-options aria-label="Close" data-i18n-aria-label>×</button></header><div class="analysis-data-options-body">'+
   (direct(l)?'<section><h3 data-i18n>Original records from this dataset</h3><p data-i18n>Load the chosen range as a separate GeoJSON layer. Source geometry, attributes, licenses and coverage limits are retained.</p><div data-analysis-load-range></div><p data-analysis-range-message role="status" data-i18n-system></p><button type="button" class="analysis-data-choice" data-load-source-area><strong data-i18n>Load original data for this area</strong><small>'+esc(l.cfg.driver==='usbf'?'GeoParquet':root.PortalLayerPurpose.format(l))+' → GeoJSON</small></button></section>':'<section><h3 data-i18n>Original records from this dataset</h3><p data-i18n>This preview has no automatic original-data connection. Use the provider’s original records or import a regional extract.</p><button type="button" data-analysis-provider class="text-button" data-i18n>Find original data</button>'+safeLinks(l).map(([label,url])=>'<a href="'+esc(url)+'" target="_blank" rel="noopener">'+esc(label)+' ↗</a>').join('')+'</section>')+
   '<section><h3 data-i18n>Open your own data</h3><p>GeoJSON · GeoParquet · Shapefile · KML · CSV</p><p data-i18n>Use a regional extract or a small file. Large national files need a bounded data service.</p><div class="analysis-data-imports"><button type="button" data-analysis-import="file" data-i18n>Choose a file</button><button type="button" data-analysis-import="url" data-i18n>Connect a data URL</button></div></section><section><h3 data-i18n>Other building datasets</h3><p data-i18n>These are separate datasets, not the original records behind the selected preview. Check their coverage and licenses.</p>'+choices.map(c=>'<button type="button" class="analysis-data-choice" data-analysis-catalog="'+esc(c.id)+'"><strong>'+esc(c.name)+'</strong><small>'+esc(root.PortalLayerPurpose.format({cfg:c}))+' · '+esc(c.scope)+'</small></button>').join('')+'</section></div>';
  if(direct(l)&&root.PortalGISRange)rangeWidget=root.PortalGISRange.mount(dialog.querySelector('[data-analysis-load-range]'));
  if(!dialog.open)dialog.showModal();
 }
 async function addCatalog(cfg){
  let l=Array.from(root.PortalLayers.layers.values()).find(l=>l.cfg.id===cfg.id);
  if(!l)l=await root.PortalLayers.add(cfg,{throwOnError:true});
  if(l){root.PortalLayers.selectLayer(l.id);root.PortalInventory.openTable(l.id,{scope:'loaded'});}
 }
 root.PortalAnalysisLayers={open,load,cancel,isLoading:l=>jobs.has(l),message:l=>messages.get(l)||null};
})(globalThis);
