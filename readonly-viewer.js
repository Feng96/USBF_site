/* Runs only inside the opaque-origin reader frame. No project or engine writes. */
(function(root){
 'use strict';if(!root.PortalReadOnlyMode)return;
 let loaded=false,loading=false,ready=false,doc=null,selectedLayer=null,lastStatus='',releases=[];
 const t=(v,p)=>root.PortalI18n?.t(v,p)||v.replace(/\{(\w+)\}/g,(all,key)=>p?.[key]??all);
 const nonce=root.__USBF_READONLY_NONCE,$=s=>document.querySelector(s),text=(tag,value,cls)=>{const el=document.createElement(tag);el.textContent=String(value??'');if(cls)el.className=cls;return el;};
 function status(value,error=false){const el=$('#reader-status');if(el){lastStatus=value;el.textContent=t(value);el.hidden=!value;el.classList.toggle('reader-error',error);}}
 function ensure(){if($('#reader-header'))return;const header=document.createElement('header');header.id='reader-header';header.className='reader-header';header.append(text('strong','Shared USBF map'),text('small',t('Read-only · your changes affect this view only')));for(const [kind,label]of [['layers','Layers'],['attributes','Attributes'],['sources','Sources']]){const b=text('button',t(label));b.dataset.readerLabel=label;b.type='button';b.dataset.readerTab=kind;header.append(b);}const language=document.createElement('select');language.id='reader-language';language.setAttribute('aria-label',t('Language'));for(const [value,label]of [['en','English'],['zh-CN','中文']]){const option=text('option',label);option.value=value;language.append(option);}language.value=root.PortalI18n?.locale||'en';language.onchange=()=>root.PortalI18n?.setLocale(language.value);header.append(language);document.body.append(header);const panel=document.createElement('aside');panel.id='reader-panel';panel.className='reader-panel';$('.map-surface').append(panel);const message=document.createElement('p');message.id='reader-status';message.className='reader-status';document.body.append(message);header.addEventListener('click',event=>{const b=event.target.closest('[data-reader-tab]');if(!b)return;const kind=b.dataset.readerTab;if(panel.dataset.tab===kind&&!panel.hidden)panel.hidden=true;else{panel.hidden=false;panel.dataset.tab=kind;render();}});panel.dataset.tab='layers';}
 function activeResearch(){
  const saved=doc?.project.research,models=root.PortalModels;
  return saved&&models?.current?.id===saved.id?models.current:null;
 }
 function visibilityRow(panel,name,checked,change,kind,id){
  const row=document.createElement('label');row.className='reader-layer';
  if(kind){row.dataset.readerModel=kind;row.dataset.readerModelId=id;}
  const input=document.createElement('input');input.type='checkbox';input.checked=checked;
  input.onchange=()=>change(input.checked);row.append(input,text('span',name));panel.append(row);
 }
 function renderLayers(panel){
  for(const layer of PortalLayers.layers.values())visibilityRow(panel,layer.cfg.name,layer.visible,visible=>PortalLayers.setStyle(layer.id,{visible}));
  const research=activeResearch(),models=root.PortalLocalModels?.models;
  if(!research&&!models?.size)return;
  panel.append(text('h3',t('3D models')));
  if(research)visibilityRow(panel,research.label,PortalModels.visible,visible=>PortalModels.setVisible(visible),'research',research.id);
  for(const m of models?.values()||[])visibilityRow(panel,m.name,m.visible,visible=>PortalLocalModels.setVisible(m.id,visible),'imported',m.id);
  if(models?.size)panel.append(text('p',t('Imported models are shown in 3D view.'),'reader-note'));
 }
 function updateVisibility(){
  if(!doc||$('#reader-panel')?.dataset.tab!=='layers')return;
  for(const row of document.querySelectorAll('#reader-panel [data-reader-model]')){
   row.querySelector('input').checked=row.dataset.readerModel==='research'?!!root.PortalModels?.visible:!!root.PortalLocalModels?.models.get(row.dataset.readerModelId)?.visible;
  }
 }
 function modelSource(panel,name,fields,url){
  const section=document.createElement('section'),details=document.createElement('dl');section.append(text('strong',name));
  for(const [label,value]of fields)if(value!==undefined&&value!==null&&value!=='')details.append(text('dt',t(label)),text('dd',value));
  if(url){
   try{const href=PortalShareCore.publicURL(url),link=text('a',t('Open source website'));link.href=href;link.target='_blank';link.rel='noopener noreferrer';const row=text('dd','');row.append(link);details.append(text('dt',t('Source')),row);}catch{}
  }
  section.append(details);panel.append(section);
 }
 function renderModelSources(panel){
  const research=activeResearch(),saved=doc.project.research;
  if(research){
   const collection=PortalModels.manifest.collections.find(c=>c.id===research.collection),sample=PortalModels.manifest.models.find(m=>m.id===research.id);
   modelSource(panel,research.label,[['Collection',collection?.name],['View / method',research.methods[PortalModels.method]?.name||PortalModels.method||saved.method],['Source credit',collection?.attribution],['SHA256',sample?.sha256]],collection?.url||research.provenance?.source_url);
  }
  for(const model of doc.project.models||[]){
   const file=doc.project.assets.find(a=>a.id===model.asset),placement=model.placement;
   const name=file?.name||placement.originalName||placement.name||t('Original file');
   modelSource(panel,name,[['Format',name.split('.').at(-1).toUpperCase()],['Original file',t('Embedded in this shared map')],['Source credit',placement.attribution],['SHA256',file?.sha256||placement.sourceSha256]],placement.sourceURL||placement.source);
  }
 }
 function render(){const panel=$('#reader-panel');if(!panel||!doc)return;panel.replaceChildren();const title=text('h2',t(panel.dataset.tab==='attributes'?'Attributes':panel.dataset.tab==='sources'?'Sources and dependencies':'Map layers'));panel.append(title);const close=text('button',t('Close'));close.type='button';close.style.float='right';close.onclick=()=>panel.hidden=true;title.append(close);
  if(panel.dataset.tab==='layers')renderLayers(panel);else if(panel.dataset.tab==='sources'){
   panel.append(text('p',t('Captured {date}',{date:doc.createdAt}),'reader-note'),text('p',t('Contents checksum: {checksum}',{checksum:doc.sha256}),'reader-note'),text('p',t('The checksum detects changed contents; it is not a publisher identity signature.'),'reader-note'));
   for(const entry of doc.project.layers){const box=document.createElement('section');box.append(text('strong',entry.name));const details=document.createElement('dl');for(const [key,value]of [['Format',entry.kind==='catalog'?t('Published source'):entry.kind],['Release',entry.releaseRef?.releaseId||t('Latest endpoint or embedded records')],['Policy',entry.releaseRef?.policy||t('Embedded source records')],['Rights',entry.meta?.license||entry.data?.provenance?.licenses?.join('; ')||t('Retain the source component rights')]]){details.append(text('dt',t(key)),text('dd',value));}box.append(details);panel.append(box);}
   renderModelSources(panel);
   for(const release of releases){const section=document.createElement('section');section.append(text('strong',release.id),text('p',t(release.rights.statement),'reader-note'));const details=document.createElement('dl');for(const [key,value]of [['CRS',release.crs],['Source records',release.release.buildings.toLocaleString()],['Citation',release.rights.citation],['Permanent dataset identifier',release.rights.persistentIdentifier||t('Not provided by this publication')]])details.append(text('dt',t(key)),text('dd',value));section.append(details);for(const [label,url]of [['Schema',release.schema?.url],['Component licenses',release.rights.snapshotUrl]])if(url){const link=text('a',t(label));link.href=new URL(url,document.baseURI).href;link.target='_blank';link.rel='noopener';section.append(link,text('span',' · '));}section.append(text('p',t('Published part bounds guide file selection. Real-world coverage and full-geometry bounds guarantees are not certified by this release.'),'reader-note'));section.append(text('p',t('Pinned manifests preserve expected versions. Upstream original file keys may be replaced; unavailable or changed bytes fail verification.'),'reader-note'));panel.append(section);}
   for(const dependency of doc.dependencies||[])if(dependency.previewOnly)panel.append(text('p',t('{name}: only {count} preview records are included. The full native analysis file is not part of this share.',{name:dependency.name,count:dependency.records}),'reader-note'));
   panel.append(text('p',t('Published sources require internet access. Embedded worksets keep their original values; a source coverage claim is not inferred from the visible extent.'),'reader-note'));
  }else{
   const layers=Array.from(PortalLayers.layers.values()),select=document.createElement('select');select.setAttribute('aria-label',t('Attribute layer'));for(const layer of layers){const option=text('option',layer.cfg.name);option.value=layer.id;select.append(option);}if(!layers.some(l=>l.id===selectedLayer))selectedLayer=PortalLayers.active?.id||layers[0]?.id;select.value=selectedLayer||'';select.onchange=()=>{selectedLayer=select.value;render();};panel.append(select);const layer=PortalLayers.layers.get(selectedLayer),selection=PortalLayers.selection,rows=selection?.layer===layer?.id?[selection.feature]:layer?.cfg.type==='geojson'?layer.data.features:[];
   if(!rows.length){panel.append(text('p',t('Click a building on the map to inspect its displayed attributes. Tile fragments are display records, not a complete analytical dataset.'),'reader-note'));return;}
   const shown=rows.slice(0,200),keys=Array.from(new Set(shown.flatMap(f=>Object.keys(f.properties||{})))).slice(0,80),wrap=document.createElement('div');wrap.className='reader-attributes';const table=document.createElement('table');table.className='reader-table';const head=document.createElement('tr');for(const key of keys)head.append(text('th',key));table.append(head);for(const f of shown){const row=document.createElement('tr');for(const key of keys){const value=f.properties?.[key];row.append(text('td',value===null?'null':value===undefined?'—':typeof value==='object'?JSON.stringify(value):String(value)));}table.append(row);}wrap.append(table);panel.append(text('p',t('{shown} displayed rows; {count} loaded or selected records. Field names and original values are unchanged.',{shown:shown.length,count:rows.length}),'reader-note'),wrap);
  }
 }
 async function receive(envelope){if(loaded||loading)return;loading=true;status('Checking shared map…');try{const checked=await PortalShareCore.validate(envelope),prepared=await PortalProject.prepare(checked.project),ids=new Set(checked.project.layers.map(l=>l.releaseRef?.releaseId).filter(Boolean));releases=ids.size?(await PortalReleases.catalog()).filter(r=>ids.has(r.id)):[];await PortalProject.restore(prepared);doc=checked;loaded=true;$('#reader-header strong').textContent=doc.title;render();status(doc.dependencies?.some(d=>d.previewOnly)?'This view contains bounded previews. Full local analysis files were not shared.':'Read-only map loaded. Changes here do not edit the publisher’s Project.');root.parent.postMessage({type:'usbf-reader-loaded',version:1,nonce,layers:checked.project.layers.length},'*');}catch(error){status(error.message,true);root.parent.postMessage({type:'usbf-reader-error',version:1,nonce,message:error.message},'*');}finally{loading=false;}}
 function init(){if(ready||!root.portal?.ready)return;ready=true;const language=new URLSearchParams(location.search).get('lang');if(['en','zh-CN'].includes(language))root.PortalI18n?.setLocale(language);ensure();document.body.classList.remove('sidebar-collapsed');root.PortalComposer?.close();root.PortalInterface?.close();status('Waiting for shared map…');root.parent.postMessage({type:'usbf-reader-ready',version:1,nonce},'*');}
 root.addEventListener('message',event=>{if(event.source!==root.parent||!nonce||event.data?.type!=='usbf-reader-map'||event.data.nonce!==nonce||!ready||loaded)return;void receive(event.data.map);});
 document.addEventListener('click',event=>{if(event.target.closest('#properties .properties-heading button')){event.preventDefault();event.stopImmediatePropagation();$('#properties').hidden=true;return;}if(event.target.closest('.reader-header,.reader-panel,#map,.map-controls,.map-mode,.maplibregl-ctrl-attrib,.basemap-custom-credit,.model-map-caption'))return;const link=event.target.closest('a[href]');if(link){try{PortalShareCore.publicURL(link.href);link.target='_blank';link.rel='noopener';return;}catch(_){}}event.preventDefault();event.stopImmediatePropagation();},true);
 document.addEventListener('portal-models-changed',updateVisibility);
 document.addEventListener('portal-selection-changed',()=>{if(doc&&$('#reader-panel')?.dataset.tab==='attributes')render();});document.addEventListener('keydown',event=>{if((event.ctrlKey||event.metaKey)&&['s','o'].includes(event.key.toLowerCase())||['Delete','Backspace'].includes(event.key)&&!event.target.matches('input,textarea')){event.preventDefault();event.stopImmediatePropagation();}},true);
 document.addEventListener('portal-language-changed',()=>{if(!ready)return;root.parent.postMessage({type:'usbf-reader-language',nonce,locale:root.PortalI18n?.locale||'en'},'*');$('#reader-language')?.setAttribute('aria-label',t('Language'));for(const button of document.querySelectorAll('[data-reader-label]'))button.textContent=t(button.dataset.readerLabel);const hint=$('#reader-header small');if(hint)hint.textContent=t('Read-only · your changes affect this view only');status(lastStatus);render();});
 document.addEventListener('portal-ready',init);if(root.portal?.ready)init();
 root.PortalReader={get loaded(){return loaded;},get document(){return doc;},receive};
})(globalThis);
