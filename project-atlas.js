/* Project maps own display state. Data, files, connections and renderer stay project-wide. */
(function(root){
 'use strict';
 const $=s=>document.querySelector(s);
 const ui=key=>root.PortalI18n?.t(key)||key;
 const store=()=>root.PortalLayers.layers;
 const kinds={explore:'Explore map',analysis:'Analysis map',layout:'Layout map'};
 let sheets=[],active,known=new Set(),sequence=0,revision=0,bar,dialog,changing=false,comparison;
 const copy=value=>structuredClone(value);
 const style=l=>root.PortalProject.layerStyle(l);
 const lookup=id=>sheets.find(m=>m.id===id);
 const contains=id=>store().has(id)&&(!active||!known.has(id)||active.styles.has(id));
 const drawOrder=map=>map.getLayersOrder();
 const current=()=>active;
 const maps=()=>sheets.slice();
 const display=m=>m.defaultName?ui(kinds[m.kind]):m.name;
 function newSheet(kind,name){
  return {id:'map-'+(++sequence),kind,name:name||kinds[kind],defaultName:!name,layerIds:[],styles:new Map(),detached:new WeakMap(),active:null,selection:new WeakMap()};
 }
 // One source per project. Keep a layer's drawing order, visibility and symbols
 // in each map, including when it is temporarily removed and then put back.
 function attach(m,l,s){
  if(!m.styles.has(l.id)){
   const position=m.detached.get(l)?.index??
    (root.PortalLayers.isRaster(l)?m.layerIds.findIndex(id=>!root.PortalLayers.isRaster(store().get(id))):-1);
   if(position<0)m.layerIds.push(l.id);
   else m.layerIds.splice(position,0,l.id);
  }
  m.styles.set(l.id,s);m.detached.delete(l);m.active=l.id;known.add(l.id);
 }
 // Imports can finish after the user has switched away from their original map.
 // Register the destination before the first render event can claim the source.
 function registerLayer(id,mapId){
  if(!mapId||!active)return true;
  const m=lookup(mapId),l=store().get(id);
  if(!m||!l||root.PortalReadOnlyMode)return false;
  if(known.has(id))return m.styles.has(id);
  attach(m,l,style(l));
  if(m!==active){
   l.visible=false;
   for(const part of l.renderIds)if(root.portal.map.getLayer(part))root.portal.map.setLayoutProperty(part,'visibility','none');
  }
  return true;
 }
 function reconcile(){
  if(!active||changing)return;
  let comparisonStale=false;
  for(const id of known)if(!store().has(id)){
   known.delete(id);
   if(comparison?.target.styles.has(id))comparisonStale=true;
   for(const m of sheets){
    m.layerIds=m.layerIds.filter(x=>x!==id);m.styles.delete(id);
    if(m.active===id)m.active=null;
   }
  }
  for(const [id,l] of store())if(!known.has(id)){
   known.add(id);active.layerIds.push(id);active.styles.set(id,style(l));
  }
  active.layerIds=Array.from(store().keys()).filter(id=>active.styles.has(id));
  const selected=root.PortalLayers.active?.id;
  active.active=active.styles.has(selected)?selected:active.layerIds.at(-1)||null;
  if(comparisonStale)stopCompare();
 }
 function captureStyles(){
  if(!active||changing)return;
  for(const id of active.layerIds)if(store().has(id))active.styles.set(id,style(store().get(id)));
 }
 function capture(){
  reconcile();
  active.view=root.PortalProject.state();
  active.file=root.PortalBasemaps?.current().file;
  active.place=($('#map-place-name')?.textContent||'United States').slice(0,200);
  active.layout=root.PortalComposer.projectOptions();
  captureStyles();
 }
 function presentation(s){
  // Only validated, known presentation fields cross the file boundary.
  return {colorField:null,colorStops:null,colorUnit:'',symbology:null,...style(s)};
 }
 function redraw(){
  const map=root.portal.map;
  const order=drawOrder(map),reload=[];
  for(const [id,l] of store()){
   const s=active.styles.get(id);
   if(l.reload&&l.visible!==!!s?.visible)reload.push(l);
   if(!s){l.visible=false;continue;}
   Object.assign(l,presentation(s));
   if(!l.syncNativeStyle)for(const part of l.renderIds){
    const type=map.getLayer(part)?.type;
    if(type)map.setPaintProperty(part,type+'-opacity',l.opacity);
   }
  }
  const requested=active.layerIds.flatMap(id=>{
   const l=store().get(id);
   return l?order.filter(part=>l.renderIds.includes(part)):[];
  });
  const used=new Set(requested),current=order.filter(part=>used.has(part));
  if(requested.some((part,i)=>part!==current[i])){
   const before=map.getLayer('measure-line')?'measure-line':undefined;
   for(const part of requested)map.moveLayer(part,before);
  }
  root.PortalLayers.set3D();
  root.PortalLayers.selectLayer(active.active||active.layerIds.at(-1)||null);
  for(const l of reload)l.reload(false);
  root.portal.saveView();
 }
 function changed(){
  revision++;render();
  document.dispatchEvent(new CustomEvent('portal-atlas-changed',{detail:{mapId:active.id}}));
 }
 function blocked(){
  if(!changing&&!root.PortalProject.busy&&!root.PortalDataWorkspace?.loading&&!root.PortalDraw?.active&&!root.PortalGISSelection?.busy&&!root.PortalBasemaps?.busy)return false;
  root.portal.toast(ui('Finish or cancel the current operation before switching maps.'));
  return true;
 }
 function addLayer(id,mapId=active?.id){
  const m=lookup(mapId),l=store().get(id);
  if(!m||!l||changing||root.PortalReadOnlyMode)return false;
  reconcile();
  const existing=m.styles.has(id);
  const previous=existing?(m===active?style(l):m.styles.get(id)):m.detached.get(l)?.style||style(l);
  if(existing&&previous.visible&&m.active===id)return true;
  if(comparison?.target===m)stopCompare();
  attach(m,l,{...previous,visible:true});
  if(m===active){
   if(!existing){
    // Move just this layer. Reordering every layer also invalidates tile renderers.
    const map=root.portal.map,order=drawOrder(map);
    const next=store().get(m.layerIds[m.layerIds.indexOf(id)+1]);
    const before=order.find(part=>next?.renderIds.includes(part))||(map.getLayer('measure-line')?'measure-line':undefined);
    for(const part of order)if(l.renderIds.includes(part))map.moveLayer(part,before);
    root.PortalLayers.setStyle(id,presentation(m.styles.get(id)));
   }else if(!l.visible)root.PortalLayers.setStyle(id,{visible:true});
   root.PortalLayers.selectLayer(id);
  }
  changed();return true;
 }
 function removeLayer(id,mapId=active?.id){
  const m=lookup(mapId),l=store().get(id);
  if(!m?.styles.has(id)||!l||changing||root.PortalReadOnlyMode)return false;
  reconcile();
  if(comparison?.target===m)stopCompare();
  m.detached.set(l,{index:m.layerIds.indexOf(id),style:m===active?style(l):m.styles.get(id)});
  if(m===active&&l.visible)root.PortalLayers.setStyle(id,{visible:false});
  m.selection.delete(l);
  m.layerIds=m.layerIds.filter(key=>key!==id);m.styles.delete(id);
  if(m.active===id)m.active=m.layerIds.at(-1)||null;
  if(m===active){
   if(root.PortalLayers.focus?.layerId===id)root.PortalLayers.clearExternalSelection();
   if(root.PortalInventory?.tableContext.layerId===id&&root.PortalInventory.tableContext.visible)root.PortalInventory.toggleTable();
   root.PortalLayers.selectLayer(m.active);
   root.portal.saveView();
  }
  changed();return true;
 }
 async function switchTo(id,{loadingResult=false}={}){
  const next=lookup(id);
  if(!next||changing||root.PortalReadOnlyMode)return false;
  if(next===active)return true;
  if(!loadingResult&&blocked())return false;
  stopCompare();root.portal.map.stop();capture();
  const previous=active;
  changing=true;
  try{
   const v=next.view;
   if(v.crs&&root.PortalCRS?.get()!==v.crs)root.PortalCRS?.definition(v.crs);
   if(v.basemap==='custom'){
    if(previous.file!==next.file||JSON.stringify(previous.view.customBasemap)!==JSON.stringify(v.customBasemap))await root.PortalBasemaps.restore(v.customBasemap,next.file);
   }else if(previous.view.basemap!==v.basemap)root.portal.setBasemap(v.basemap);
   // Opening a different project invalidates any pending image decode.
   if(!sheets.includes(next))return false;
   if(!loadingResult)root.PortalDataWorkspace?.hide();
   if(root.PortalInventory?.tableContext.visible)root.PortalInventory.toggleTable();
   root.PortalLayers.clearExternalSelection();root.portal.clearSelection();
   previous.selection=root.PortalGISSelection?.useMap(next.selection);
   active=next;
   if(root.portal.view3d!==v.view3d)root.portal.setViewMode(v.view3d,false);
   root.PortalComposer.applyProjectOptions(next.layout);
   $('#map-place-name').textContent=next.place;
   if(v.crs&&root.PortalCRS?.get()!==v.crs)root.PortalCRS?.set(v.crs);
   root.portal.map.jumpTo({center:v.center,zoom:v.zoom,pitch:v.pitch,bearing:v.bearing});
   redraw();
   root.PortalMapViews?.resetHistory();
  }catch(error){
   if(!sheets.includes(next))return false;
   if(active===next){
    root.PortalGISSelection?.useMap(previous.selection);
    active=previous;
    redraw();
   }
   root.portal.toast(error.message);return false;
  }finally{if(sheets.includes(next))changing=false;}
  reconcile();changed();return true;
 }
 function unique(kind){
  const base=ui(kinds[kind]);
  let name=base,n=1;
  while(sheets.some(m=>display(m)===name))name=base+' '+(++n);
  return name;
 }
 async function create({kind='analysis',name,layer,layers=[],duplicate=false,loadingResult=false}={}){
  if(!active||changing||root.PortalReadOnlyMode||!Object.hasOwn(kinds,kind)||(!loadingResult&&blocked()))return null;
  capture();
  const next=newSheet(kind,String(name||'').trim().slice(0,100)||unique(kind));
  Object.assign(next,{view:copy(active.view),file:active.file,place:active.place,layout:copy(active.layout)});
  const inherit=duplicate||kind==='layout';
  const ids=inherit?active.layerIds:[...layers,layer].map(l=>typeof l==='string'?l:l?.id);
  for(const id of new Set(ids))if(store().has(id)){
   next.layerIds.push(id);
   const s=style(store().get(id));
   if(!inherit)s.visible=true;
   next.styles.set(id,s);
  }
  next.active=inherit?active.active:next.layerIds.at(-1)||null;
  sheets.push(next);
  if(await switchTo(next.id,{loadingResult})){return next;}
  sheets=sheets.filter(m=>m!==next);return null;
 }
 async function acceptResult(layer,session){
  const origin=active;
  const next=await create({kind:'analysis',name:session.mapName,layer,layers:[session.savedArea],loadingResult:true});
  if(next&&origin!==next)removeLayer(layer.id,origin.id);
  return next;
 }
 function serialize(keys,asset){
  capture();
  return {version:1,active:sheets.indexOf(active),maps:sheets.map(m=>{
   const view=copy(m.view);
   if(view.customBasemap?.type==='image')view.customBasemap.asset=asset(m.file);
   return {name:m.name,defaultName:!!m.defaultName,kind:m.kind,view,place:m.place,layout:m.layout,active:keys.get(m.active)||null,
    layers:m.layerIds.filter(id=>keys.has(id)).map(id=>({key:keys.get(id),style:m.styles.get(id)}))};
  })};
 }
 function restore(value,rows,files){
  if(root.PortalReadOnlyMode)return;
  changing=false;stopCompare();dialog?.close();
  known=new Set();sheets=[];
  if(value){
   for(const item of value.maps){
    const m=newSheet(item.kind,item.name);
    m.defaultName=item.defaultName===true;
    m.place=item.place;m.view=copy(item.view);m.layout=copy(item.layout);
    if(m.view.customBasemap?.asset){
     m.file=files?.get(m.view.customBasemap.asset);
     delete m.view.customBasemap.asset;
    }
    for(const entry of item.layers){
     const l=rows.get(entry.key);if(!l)continue;
     m.layerIds.push(l.id);m.styles.set(l.id,style(entry.style));
    }
    m.active=rows.get(item.active)?.id||null;
    sheets.push(m);
   }
   known=new Set(store().keys());active=sheets[value.active];
  }else{
   active=newSheet('explore');sheets.push(active);capture();
  }
  root.PortalGISSelection?.useMap(active.selection);
  if(value)redraw();else root.PortalLayers.refresh();
  changed();
 }
 function stopCompare(){
  if(!comparison)return;
  const {map,sync,panel}=comparison;
  comparison=null;root.portal.map.off('move',sync);
  map.remove();panel.remove();$('.map-surface').classList.remove('atlas-split');
  root.portal.map.resize();render();
 }
 function compare(id){
  const m=lookup(id);
  if(!m||m===active||blocked())return;
  stopCompare();
  // Only allocate a second WebGL context on demand. Never copy analysis records into the project.
  const main=root.portal.map,sourceStyle=main.getStyle(),sources={},layers=[];
  let omitted=0;
  function include(item){
   if(item.source)sources[item.source]=sourceStyle.sources[item.source];
   layers.push(item);
  }
  for(const item of sourceStyle.layers){
   if(item.id==='background')include(item);
   else if(item.id.startsWith('base-')&&main.getLayoutProperty(item.id,'visibility')!=='none')include(item);
  }
  for(const key of m.layerIds){
   const l=store().get(key),s=m.styles.get(key);
   if(!s.visible)continue;
   if(!l||l.cfg.nativeSource||l.cfg.type==='viewport'||l.cfg.annotation){omitted++;continue;}
   for(const part of l.renderIds){
    const item=sourceStyle.layers.find(x=>x.id===part);
    if(!item||!['fill','circle','line','raster'].includes(item.type))continue;
    item.layout={...item.layout,visibility:'visible'};
    item.paint={...item.paint,[item.type+'-opacity']:s.opacity};
    if(item.type!=='raster'){
     item.paint[item.type+'-color']=root.PortalLegend.colorExpression({...l,...s});
     const filters=['all'];
     if(l.filters?.[part])filters.push(l.filters[part]);
     const field=['bf_source','source','geom_source','SOURCE'].find(f=>l.fields?.includes(f));
     if(s.sourceFilter&&field)filters.push(['==',['to-string',['get',field]],s.sourceFilter]);
     if(l.cfg.fixedSource&&field)filters.push(['==',['downcase',['to-string',['get',field]]],l.cfg.fixedSource.toLowerCase()]);
     const areaField=['area_in_meters','area_m2'].find(f=>l.fields?.includes(f));
     if(s.minArea>0&&areaField)filters.push(['>=',['coalesce',['to-number',['get',areaField]],0],s.minArea]);
     item.filter=filters;
    }
    Object.assign(item.paint,root.PortalSymbols?.paint({...l,...s,symbology:s.symbology||null},item.type));
    if(item.paint['line-dasharray']?.[1]===0)delete item.paint['line-dasharray'];
    include(item);
   }
  }
  const panel=document.createElement('aside');panel.className='atlas-comparison';
  panel.innerHTML='<div class="atlas-canvas"></div><div class="atlas-caption"><b data-i18n-ignore></b><span></span><button type="button" data-atlas-stop>×</button></div>';
  panel.querySelector('b').textContent=display(m);
  panel.querySelector('span').textContent=ui('Linked 2D view · current basemap')+(omitted?' · '+ui('Unavailable layers')+' '+omitted:'');
  panel.querySelector('button').ariaLabel=ui('Close comparison');
  panel.querySelector('button').onclick=stopCompare;
  const surface=$('.map-surface');surface.append(panel);surface.classList.add('atlas-split');main.resize();
  const camera=()=>({center:main.getCenter(),zoom:main.getZoom(),bearing:main.getBearing(),pitch:0});
  try{
   const map=new root.maplibregl.Map({container:panel.firstChild,interactive:false,style:{version:8,sources,layers},...camera()});
   const sync=()=>map.jumpTo(camera());main.on('move',sync);comparison={map,panel,sync,target:m};render();
  }catch(error){surface.classList.remove('atlas-split');panel.remove();main.resize();root.portal.toast(error.message);}
 }
 function button(action,label,run){
  const el=document.createElement('button');el.type='button';el.dataset.atlasAction=action;
  el.textContent=ui(label);el.onclick=run;return el;
 }
 function configure(manage=false){
  if(blocked())return;
  dialog.innerHTML='<form method="dialog"><header><h2 id="atlas-title"></h2><button value="close" type="button">×</button></header><div class="atlas-options"></div><label><span></span><input maxlength="100" data-atlas-name required autocomplete="off"></label><footer></footer></form>';
  const form=dialog.firstChild,options=form.querySelector('.atlas-options'),footer=form.querySelector('footer'),name=form.querySelector('input');
  form.querySelector('h2').textContent=ui(manage?'Map options':'New map');
  form.querySelector('header button').onclick=()=>dialog.close();
  form.querySelector('header button').ariaLabel=ui('Close');
  form.querySelector('label span').textContent=ui('Map name');
  const submit=button('confirm',manage?'Rename map':'Create map',null);
  submit.type='submit';
  if(manage){
   name.value=display(active);
   footer.append(button('duplicate','Duplicate map',()=>{dialog.close();create({kind:active.kind,duplicate:true});}));
   if(sheets.length>1){
    const compareTo=document.createElement('select');compareTo.ariaLabel=ui('Compare with');
    for(const m of sheets)if(m!==active)compareTo.add(new Option(display(m),m.id));
    options.append(compareTo,button('compare','Compare side by side',()=>{dialog.close();compare(compareTo.value);}));
    footer.append(button('delete','Delete map',async()=>{
     if(!root.confirm(ui('Delete this map? All datasets and study areas will stay in the project.')))return;
     dialog.close();const old=active;
     if(await switchTo(sheets.find(m=>m!==old).id)){sheets=sheets.filter(m=>m!==old);changed();}
    }));
   }
   form.onsubmit=e=>{e.preventDefault();if(name.value.trim()){active.name=name.value.trim();active.defaultName=false;dialog.close();changed();}};
  }else{
   const select=document.createElement('select'),hint=document.createElement('p'),input=document.createElement('select');
   select.dataset.atlasKind='';select.ariaLabel=ui('Map purpose');input.dataset.atlasInput='';input.ariaLabel=ui('Analysis input');
   for(const key of ['analysis','explore','layout'])select.add(new Option(ui(kinds[key]),key));
   input.add(new Option(ui('Choose an area and load records'),'load'));
   for(const l of store().values())if(root.PortalDataWorkspace.ready(l)||l.cfg.nativeSource)input.add(new Option(l.cfg.name,l.id));
   input.add(new Option(ui('Start with an empty map'),'empty'));
   const hints={explore:'Browse previews at the current location. Add layers from Project Data.',analysis:'Reuse project records or load a new area. Other maps keep their own styles and views.',layout:'Start with a copy of this map, then design a page for export.'};
   select.onchange=()=>{name.value=unique(select.value);input.hidden=select.value!=='analysis';hint.textContent=ui(hints[select.value]);};
   select.onchange();options.append(select,hint,input);
   form.onsubmit=async e=>{
    e.preventDefault();const kind=select.value,title=name.value.trim();
    if(!title)return;
    dialog.close();
    if(kind==='analysis'&&input.value==='load'){
     root.PortalDataWorkspace.open({focus:'source',newMap:true,mapName:title,rangeKind:'view'});return;
    }
    const m=await create({kind,name:title,layer:kind==='analysis'?store().get(input.value):null});
    if(!m)return;
    if(kind==='layout')root.PortalComposer.open('map');
    else root.PortalProjectContents?.show('map');
   };
  }
  footer.append(submit);dialog.showModal();
 }
 function render(){
  if(!bar||!active)return;
  const tabs=document.createElement('div');tabs.className='atlas-tabs';
  for(const m of sheets){
   const tab=button('switch','',()=>switchTo(m.id));
   tab.dataset.atlasId=m.id;tab.dataset.kind=m.kind;
   tab.setAttribute('aria-pressed',String(m===active));tab.title=ui(kinds[m.kind])+' · '+display(m);
   tab.setAttribute('data-i18n-ignore','');tab.textContent=display(m);
   tabs.append(tab);
  }
  bar.replaceChildren(tabs,button('new','+ New map',()=>configure()),button('options','Map options',()=>configure(true)));
  if(comparison)bar.append(button('stop','Close comparison',stopCompare));
  else if(active.kind==='layout')bar.append(button('design','Design page',()=>root.PortalComposer.open('map')));
  const selected=tabs.querySelector('[aria-pressed=true]');
  if(selected)tabs.scrollLeft=Math.max(0,selected.offsetLeft-tabs.clientWidth+selected.offsetWidth);
 }
 function init(){
  if(bar||root.PortalReadOnlyMode)return;
  bar=document.createElement('nav');bar.id='project-maps';bar.ariaLabel=ui('Project maps');
  $('#map-column').prepend(bar);
  dialog=document.createElement('dialog');dialog.id='atlas-dialog';dialog.setAttribute('aria-labelledby','atlas-title');document.body.append(dialog);
  active=newSheet('explore');sheets=[active];capture();
  root.PortalGISSelection?.useMap(active.selection);
  document.addEventListener('portal-layers-changed',reconcile);
  document.addEventListener('portal-style-changed',captureStyles);
  document.addEventListener('portal-language-changed',render);
  render();root.portal.map.resize();
 }
 if(!root.PortalReadOnlyMode){
  root.PortalAtlas={maps,current,contains,registerLayer,addLayer,removeLayer,switchTo,create,acceptResult,serialize,restore,compare,stopCompare,signature:()=>revision};
  document.addEventListener('portal-ready',init);
 }
})(globalThis);
