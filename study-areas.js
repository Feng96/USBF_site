/* Study Areas are reusable project vectors. Maps only reference the saved layer. */
(function(root){
  'use strict';
  const D=()=>root.PortalDataWorkspace, L=()=>root.PortalLayers;
  const t=(s,p)=>root.PortalI18n?.t(s,p)||s;
  const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  const tx=(s,p)=>esc(t(s,p));
  const option=(id,name)=>'<option value="'+esc(id)+'">'+esc(name)+'</option>';
  const action=(id,label,primary=false)=>'<button type="button" data-sa="'+id+'"'+(primary?' class="sa-primary"':'')+'>'+tx(label)+'</button>';
  const project=()=>root.PortalProjects?.current?.id;
  const saved=()=>D()?.areas()||[];
  const polygons=['Polygon','MultiPolygon'];
  const clone=v=>JSON.parse(JSON.stringify(v));
  const fail=s=>{throw Error(s);};
  const large='Use up to 1,000 boundaries, 500,000 vertices and 32 MiB per file.';
  const stale='The input changed. Preview the new boundary before saving.';
  const noFeatures='Choose a vector layer or import a boundary first.';
  let panel,dialog,query='',activeProject,revision=0,screen='',preview=null,busy=false,workerCancel=null,controller=null;
  const q=key=>dialog.querySelector('[data-sa-'+key+']');
  const summarize=new WeakMap();
  function stats(layer){
    const data=layer.data;
    if(!summarize.has(data)){
      const feature=data.features[0];
      summarize.set(data,{area:root.turf.area(feature),bounds:root.turf.bbox(feature,{recompute:true})});
    }
    return summarize.get(data);
  }
  const number=(v,d=0)=>v.toLocaleString(document.documentElement.lang||'en',{maximumFractionDigits:d});
  const formatArea=v=>v>=1e6?number(v/1e6,2)+' km²':number(v,v<100?2:0)+' m²';
  function onMap(layer){return !root.PortalAtlas||root.PortalAtlas.contains(layer.id);}
  function sources(){return Array.from(L().layers.values()).filter(l=>D().ready(l)||D().isArea(l)||!!D().loadingRange?.(l));}
  function safeSource(layer){
    return layer&&!layer.cfg.nativeSource&&(D().ready(layer)||D().isArea(layer))&&layer.data.features.length;
  }
  function selected(layer){
    return safeSource(layer)?root.PortalGISSelection.features(layer):[];
  }
  function writable(){
    if(root.PortalReadOnlyMode)fail('This shared map is read-only.');
  }
  function fileOperation(message){
    // The file is kept on the device. Terminate the worker on cancellation or
    // timeout instead of leaving an open database attached to the project.
    return new Promise((resolve,reject)=>{
      const worker=new Worker(new URL('study-area-package-worker.js?v=1',document.baseURI));
      let timer;
      function finish(error,value){
        clearTimeout(timer);worker.terminate();workerCancel=null;
        if(error)reject(error);else resolve(value);
      }
      workerCancel=()=>finish(new DOMException('Cancelled','AbortError'));
      timer=setTimeout(()=>finish(Error('GeoPackage processing timed out. Use a smaller file.')),45000);
      worker.onerror=e=>{e.preventDefault();finish(Error('The local GeoPackage reader could not start. Reload and try again.'));};
      worker.onmessage=({data})=>finish(data.error?Error(data.error):null,data);
      worker.postMessage(message,message.bytes?[message.bytes]:[]);
    });
  }
  function readObject(value){
    if(typeof value==='string'){try{return JSON.parse(value);}catch(_){return null;}}
    return value;
  }
  function attributes(input){
    const result={};
    for(const [k,v] of Object.entries(input||{})){
      if(['constructor','prototype','__proto__'].includes(k))continue;
      if(v===null||['number','string','boolean'].includes(typeof v))result[k]=v;
    }
    return result;
  }
  async function readFile(file,signal){
    if(!file)fail('Choose a GeoPackage or GeoJSON file.');
    if(!file.size||file.size>32*1024*1024)fail(large);
    let features,crs;
    if(/\.gpkg$/i.test(file.name)){
      const bytes=await file.arrayBuffer();
      signal.throwIfAborted();
      ({features,crs}=await fileOperation({bytes}));
    }else{
      let input;
      try{input=JSON.parse(await file.text());}catch(_){fail('Choose a valid GeoJSON file containing polygons.');}
      if(!input)fail('Choose a valid GeoJSON file containing polygons.');
      crs='EPSG:4326';
      if(input.crs){
        const name=input.crs?.properties?.name||'';
        const match=/(?:^|:)EPSG:(?::)?(\d+)$/i.exec(name);
        if(match)crs='EPSG:'+match[1];
        else if(!/CRS:?84$/i.test(name))fail('The boundary file needs a supported EPSG coordinate system.');
      }
      features=input.type==='FeatureCollection'?input.features:input.type==='Feature'?[input]:[{type:'Feature',geometry:input,properties:{}}];
    }
    if(!Array.isArray(features)||!features.length)fail('Choose a valid GeoJSON file containing polygons.');
    if(features.length>1000)fail(large);
    let vertices=0;
    const rows=[];
    for(const f of features){
      if(f?.type!=='Feature'||!polygons.includes(f.geometry?.type))fail('Choose a polygon boundary.');
      const source=attributes(f.properties);
      const raw=source.area_id&&source.revision?readObject(source.attributes):null;
      const fields=raw&&typeof raw==='object'&&!Array.isArray(raw)?attributes(raw):source;
      const mask=root.PortalCRS.transformGeoJSON({type:'Feature',geometry:{type:f.geometry.type,coordinates:f.geometry.coordinates},properties:fields},crs,'EPSG:4326');
      vertices+=root.PortalAnalysisData.vertices(mask.geometry);
      if(vertices>500000)fail(large);
      const label=String(source.name||source.NAME||source.Name||file.name.replace(/\.[^.]+$/,'')+(features.length>1?' '+(rows.length+1):'')).slice(0,100);
      const licenses=readObject(source.licenses);
      const meta={kind:'imported-boundary',crs:'EPSG:4326',sourceCRS:crs,sourceFile:file.name,
        licenses:Array.isArray(licenses)?licenses.filter(s=>typeof s==='string'):root.PortalAnalysisData.collectLicenses([mask],{})};
      if(typeof source.area_id==='string'&&source.area_id.length<=120)meta.areaId=source.area_id;
      if(Number.isSafeInteger(source.revision)&&source.revision>0)meta.revision=source.revision;
      if(typeof source.method==='string')meta.sourceMethod=source.method.slice(0,120);
      if(typeof source.source_layer==='string')meta.layer=source.source_layer.slice(0,100);
      if(['all','selected'].includes(source.record_scope))meta.recordScope=source.record_scope;
      if(Number.isSafeInteger(source.record_count)&&source.record_count>0)meta.recordCount=source.record_count;
      if(Number.isFinite(source.buffer_m)&&source.buffer_m>0)meta.distanceM=source.buffer_m;
      meta.limited=source.partial===1||source.partial===true;
      rows.push(root.PortalGISRange.value(root.PortalGISCore.validateMask(mask),label,meta));
    }
    L().validateGeoJSON(root.turf.featureCollection(rows.map(r=>r.mask)));
    return rows;
  }
  function exportFeature(layer){
    const r=layer.data.provenance.workspaceArea.range,meta=r.meta;
    const mask=layer.data.features[0];
    const props={area_id:meta.areaId||layer.id,name:layer.cfg.name,revision:meta.revision||1,
      method:meta.sourceMethod||meta.kind||'polygon',area_m2:stats(layer).area,
      source_layer:meta.layer||null,record_scope:meta.recordScope||null,record_count:meta.recordCount??null,
      buffer_m:meta.distanceM??null,partial:meta.limited?1:0,
      licenses:Array.from(new Set([...(meta.licenses||[]),...root.PortalAnalysisData.collectLicenses([mask],layer)])),
      attributes:attributes(mask.properties)};
    return {type:'Feature',geometry:mask.geometry,properties:props};
  }
  async function saveFile(layers,format,local=false){
    const list=layers.map(exportFeature);
    if(!list.length)fail('Create a study area first.');
    if(list.length>1000||list.reduce((n,f)=>n+root.PortalAnalysisData.vertices(f.geometry),0)>500000)fail(large);
    let file;
    if(format==='gpkg'){
      const {bytes}=await fileOperation({features:list});
      file=new Blob([bytes],{type:'application/geopackage+sqlite3'});
    }else{
      file=new Blob([JSON.stringify({type:'FeatureCollection',features:list})],{type:'application/geo+json'});
    }
    if(file.size>32*1024*1024)fail(large);
    const filename='study_areas.'+format;
    if(local)return root.PortalLocalFiles.writeResult(filename,file);
    const link=document.createElement('a');link.href=URL.createObjectURL(file);link.download=filename;
    document.body.append(link);link.click();link.remove();
    setTimeout(()=>URL.revokeObjectURL(link.href),60000);
  }
  function union(features){
    if(!features.length||!features.every(f=>polygons.includes(f.geometry?.type)))fail('Choose a polygon boundary.');
    if(features.length>1500)fail('Use up to 1,500 features when combining polygons.');
    return features.length===1?clone(features[0]):root.turf.union(root.turf.featureCollection(features));
  }
  function generateName(layer,method){
    return (layer.cfg.name.slice(0,67)+' · '+t(methods[method])).slice(0,100);
  }
  const methods={polygon:'Polygon outlines',buffer:'Buffer',hull:'Convex hull',extent:'Bounding box',loading:'Original loading boundary',
    union:'Combine both areas',intersection:'Keep the shared area',difference:'Subtract the second area'};
  async function generate(layer,method,scope,distance,other,signal){
    if(method==='loading'){
      const value=D().loadingRange(layer);
      if(!value)fail('Choose a layer with a loading boundary.');
      delete value.meta.areaId;delete value.meta.revision;
      return value;
    }
    if(!safeSource(layer))fail(noFeatures);
    const source=scope==='selected'?selected(layer):layer.data.features;
    if(!source.length)fail('Select features on this layer first.');
    if((method==='buffer'||method==='polygon')&&source.length>1500)fail('Use up to 1,500 features when combining polygons.');
    if(!source.every(f=>f.geometry))fail('Some records have no geometry. Select records with geometry first.');
    const previous=layer.data.provenance?.workspaceArea?.range?.meta;
    const meta={kind:method,layer:layer.cfg.name,recordCount:source.length,recordScope:scope,crs:'EPSG:4326',
      licenses:Array.from(new Set([...(previous?.licenses||[]),...root.PortalAnalysisData.collectLicenses(source,layer)])),limited:!!(previous?.limited||layer.viewLimited||layer.data.provenance?.limited||layer.data.provenance?.workspaceWorkset?.coverage==='partial')};
    const collection=root.turf.featureCollection(source);
    let feature;
    if(method==='extent'){
      const bounds=root.turf.bbox(collection,{recompute:true});
      if(!(bounds[0]<bounds[2]&&bounds[1]<bounds[3]))fail('This extent has no area. Use a buffer instead.');
      feature=root.turf.bboxPolygon(bounds);
    }else if(method==='polygon')feature=union(source);
    else if(method==='buffer'){
      const snapshot={features:source,provenance:{...meta,name:layer.cfg.name},capabilities:{geometryAnalysis:true,wholeLayer:true}};
      const result=await root.PortalGISCore.process([snapshot],'buffer',{distance,signal});
      feature=union(result.features);meta.distanceM=Number(distance);
    }else if(method==='hull'){
      feature=root.turf.convex(collection);
      if(!feature)fail('A hull needs three points that do not lie on one line. Use a buffer instead.');
    }else{
      if(!other||other===layer||!D().isArea(other)||!D().isArea(layer))fail('Choose two different study areas.');
      const pair=root.turf.featureCollection([source[0],other.data.features[0]]);
      const operation={intersection:'intersect',difference:'difference',union:'union'}[method];
      if(!operation)fail('Choose a boundary method.');
      feature=root.turf[operation](pair);
      if(!feature)fail('No area remains. Change the boundaries or operation.');
      const info=other.data.provenance.workspaceArea.range.meta;
      meta.otherArea=other.cfg.name;
      meta.licenses=Array.from(new Set([...meta.licenses,...(info.licenses||[])]));
      meta.limited||=!!info.limited;
    }
    feature.properties={};delete feature.bbox;
    return root.PortalGISRange.value(root.PortalGISCore.validateMask(feature),generateName(layer,method),meta);
  }

  const lookup=id=>L().layers.get(id);
  const control=(id,label,body)=>'<label>'+tx(label)+'<select data-sa-'+id+'>'+body+'</select></label>';
  const choice=(id,title,text)=>'<button type="button" data-sa="'+id+'" class="sa-choice"><strong>'+tx(title)+'</strong><span>'+tx(text)+'</span></button>';
  const layerOptions=layers=>layers.map(l=>option(l.id,l.cfg.name)).join('');
  const methodOptions=keys=>keys.map(k=>option(k,t(methods[k]))).join('');
  const actions=html=>'<div class="sa-actions">'+html+'</div>';
  function render(){
    if(!panel)return;
    if(project()!==activeProject){query='';activeProject=project();if(dialog?.open)close();}
    const list=saved();
    const expanded=Array.from(panel.querySelectorAll('details[open]'),d=>d.closest('[data-sa-id]').dataset.saId);
    const active=D().area(),canAnalyze=D().ready(D().current()),locked=!!root.PortalReadOnlyMode;
    const cards=list.map(l=>{
      const current=active===l,shown=onMap(l)&&l.visible;
      const id=esc(l.id),meta=l.data.provenance.workspaceArea.range.meta;
      const method=meta?.sourceMethod||meta?.kind;
      const source=[meta?.sourceFile,meta?.layer,meta?.otherArea].filter(Boolean).map(esc).join(' · ');
      const count=meta?.recordCount?tx(meta?.recordScope==='selected'?'Selected features ({n})':'All loaded features ({n})',{n:number(meta.recordCount)}):'';
      return '<article data-sa-id="'+id+'"'+(current?' class="sa-current"':'')+'>'+
        '<button type="button" data-sa="choose" class="sa-name"'+(locked?' disabled':'')+' aria-pressed="'+current+'" title="'+tx('Use this boundary')+'">'+
        '<span>'+esc(l.cfg.name)+'</span>'+(current?'<b>'+tx('Current')+'</b>':'')+'</button>'+
        '<p>'+esc(formatArea(stats(l).area))+' · '+tx(shown?'On this map':'Off this map')+'</p>'+
        actions((locked?'':action('load','Load data',true))+action('zoom','Zoom to'))+
        '<details'+(expanded.includes(l.id)?' open':'')+'><summary>'+tx('Area tools')+'</summary>'+
        '<p>'+tx('Revision {n}',{n:meta?.revision||1})+' · '+tx(Object.hasOwn(methods,method)?methods[method]:'Polygon boundary')+(meta?.distanceM?' · '+esc(meta.distanceM)+' m':'')+'</p>'+
        (source?'<p>'+source+'</p>':'')+(count?'<p>'+count+'</p>':'')+
        (meta?.limited?'<p>'+tx('Derived from partial coverage.')+'</p>':'')+
        actions(locked?action('export','Export'):action('toggle',shown?'Hide on this map':'Show on this map')+action('edit','Edit boundary')+
          (canAnalyze?action('filter','Filter records')+action('aggregate','Summarize'):'')+
          action('derive','Generate area')+action('export','Export')+action('remove','Remove from project'))+'</details></article>';
    }).join('');
    if(!list.length){
      query='';
      if(locked){panel.innerHTML='<p>'+tx('No saved study areas.')+'</p>';return;}
      panel.innerHTML='<p>'+tx('Save a boundary to reuse it for loading, selection or analysis.')+'</p>'+
        actions(action('new','Create area')+action('import','Import'));
      return;
    }
    if(!panel.querySelector('[data-sa-find]')){
      panel.innerHTML='<input type="search" data-sa-find><div data-sa-list></div><p data-sa-none hidden></p><div data-sa-footer></div>';
    }
    const input=panel.querySelector('[data-sa-find]');
    input.placeholder=t('Find a study area');input.setAttribute('aria-label',input.placeholder);
    if(input.value!==query)input.value=query;
    const container=panel.querySelector('[data-sa-list]');
    if(container.innerHTML!==cards)container.innerHTML=cards;
    panel.querySelector('[data-sa-none]').textContent=t('No matching areas.');
    panel.querySelector('[data-sa-footer]').innerHTML=actions((locked?'':action('import','Import'))+action('export-all','Export all'));
    search();
  }
  function search(){
    const match=query.trim().toLowerCase();
    let found=0;
    for(const node of panel.querySelectorAll('[data-sa-id]')){
      const name=lookup(node.dataset.saId)?.cfg.name||'';
      node.hidden=!name.toLowerCase().includes(match);
      if(!node.hidden)found++;
    }
    panel.querySelector('[data-sa-none]').hidden=!!found;
  }
  function showOnMap(layer){
    if(root.PortalReadOnlyMode)return;
    if(!onMap(layer))root.PortalAtlas.addLayer(layer.id);
    if(!layer.visible)L().setStyle(layer.id,{visible:true});
  }
  function handlePanel(event){
    const target=event.target.closest('[data-sa]');
    if(!target)return;
    const layer=lookup(target.closest('[data-sa-id]')?.dataset.saId),id=target.dataset.sa;
    if(id==='new')return open();
    if(id==='import')return open({method:'import'});
    if(id==='export-all')return open({method:'export'});
    if(!D().isArea(layer))return;
    if(id==='zoom'){
      showOnMap(layer);L().fitFeatureBounds(stats(layer).bounds,18);
      if(matchMedia('(max-width: 760px)').matches)root.PortalSidebar?.close?.();
    }
    if(id==='toggle'){
      if(!onMap(layer)||!layer.visible)showOnMap(layer);
      else if(root.PortalAtlas)root.PortalAtlas.removeLayer(layer.id);
      else L().setStyle(layer.id,{visible:false});
    }
    if(id==='load')D().open({layer,focus:'source'});
    if(id==='filter'||id==='aggregate'){
      const input=D().current();
      if(!D().ready(input))return render();
      D().chooseArea(layer.id);
      root.PortalAnalysis.open('spatial',{layerId:input.id,scope:'all',operation:id,reference:'__area__',predicate:'intersects'});
    }
    if(id==='choose')D().chooseArea(layer.id);
    if(id==='edit')D().editArea(layer);
    if(id==='derive')open({layer,method:'buffer'});
    if(id==='export')open({layer,method:'export'});
    if(id==='remove')root.PortalProjectContents.removeFromProject(layer);
    render();
  }
  function mount(node){
    if(!node||panel===node)return render();
    panel=node;panel.classList.add('sa-library');panel.setAttribute('data-i18n-ignore','');
    panel.addEventListener('click',handlePanel);
    panel.addEventListener('input',e=>{if(e.target.matches('[data-sa-find]')){query=e.target.value;search();}});
    render();
  }
  let scheduled=false;
  for(const name of ['portal-layers-changed','portal-data-context-changed','portal-atlas-changed','portal-language-changed']){
    document.addEventListener(name,()=>{if(!scheduled){scheduled=true;queueMicrotask(()=>{scheduled=false;render();});}});
  }

  let inputLayer=null,imported=[],exporting=[];
  function setMessage(s='',error=false){
    q('message').textContent=t(s);
    q('message').classList.toggle('sa-error',error);
  }
  function invalidate(){
    revision++;
    controller?.abort();controller=null;
    workerCancel?.();preview=null;busy=false;
  }
  function close(){
    invalidate();dialog?.close();
    imported=[];exporting=[];inputLayer=null;
    if(dialog)q('body').innerHTML='';
  }
  function createDialog(){
    if(dialog)return;
    dialog=document.createElement('dialog');dialog.className='sa-dialog';
    dialog.setAttribute('aria-labelledby','sa-title');dialog.setAttribute('data-i18n-ignore','');
    dialog.innerHTML='<header><h2 id="sa-title" data-sa-title></h2><button type="button" data-sa="close">×</button></header>'+
      '<div data-sa-body></div><p data-sa-message role="status" aria-live="polite"></p>';
    document.body.append(dialog);
    dialog.addEventListener('cancel',event=>{event.preventDefault();close();});
    dialog.addEventListener('click',event=>{
      const b=event.target.closest('[data-sa]');
      if(!b)return;
      const id=b.dataset.sa;
      if(id==='close')return close();
      if(busy)return;
      if(['preview','save','download','local'].includes(id))return run(id);
      if(id==='draw'){
        close();D().open({areaOnly:true,focus:'area',rangeKind:'view',goalLabel:'Create study area'});
      }else if(id==='back')open();
      else open({method:id,layer:inputLayer});
    });
    dialog.addEventListener('change',event=>{
      if(busy)return;
      const field=event.target;
      if(field.matches('[data-sa-file]'))return run('read');
      if(field.matches('[data-sa-other],[data-sa-scope]'))return resetPreview();
      if(field.matches('[data-sa-layer]'))return changeLayer();
      if(field.matches('select'))updateInputs();
    });
    dialog.addEventListener('input',event=>{
      if(!busy&&event.target.matches('[data-sa-distance]'))resetPreview();
    });
  }
  function page(title,body){
    q('title').textContent=t(title);q('body').innerHTML=body;
    dialog.querySelector('[data-sa="close"]').setAttribute('aria-label',t('Close'));
    setMessage();
    if(!dialog.open)dialog.showModal();
    dialog.scrollTop=0;
    q('body').querySelector('button,input,select')?.focus({preventScroll:true});
  }
  function open({layer=null,method=''}={}){
    createDialog();invalidate();activeProject=project();dialog.setAttribute('aria-busy','false');inputLayer=layer;imported=[];exporting=[];
    const list=sources(),areas=saved();
    screen=method==='import'||method==='export'?method:method?'derive':'home';
    if(root.PortalReadOnlyMode&&screen!=='export')return page('Study areas','<p>'+tx('This shared map is read-only.')+'</p>');
    if(screen==='home'){
      return page('Create a study area',
        choice('draw','Draw or choose a boundary','Use the current view, draw on the map, enter coordinates or choose a state or county.')+
        choice('import','Import a boundary','Open a GeoPackage or GeoJSON file on this device.')+
        (list.length?choice('derive','Generate from data','Use a layer or selected features to create a buffer, convex hull or bounding box.'):'')+
        (areas.length>=2?choice('union','Combine study areas','Merge two areas, keep their overlap or subtract one from the other.'):''));
    }
    if(screen==='export'){
      exporting=layer?[layer]:areas;
      const local=root.PortalLocalFiles?.status?.()?.connected;
      page('Export study areas','<p>'+esc(layer?layer.cfg.name:t('{count} study areas',{count:areas.length}))+'</p>'+
        control('format','File format',option('gpkg','GeoPackage (.gpkg)')+option('geojson','GeoJSON (.geojson)'))+
        '<p>'+tx('One polygon layer in EPSG:4326. Open it in GIS software or import it into another project.')+'</p>'+
        actions(action('download','Download',true)+(local?action('local','Save to Results'):'')));
      return;
    }
    if(screen==='import'){
      return page('Import a boundary',
        '<label>'+tx('GeoPackage or GeoJSON')+'<input type="file" accept=".gpkg,.geojson,.json" data-sa-file></label>'+
        '<p>'+tx('Choose a file with one polygon layer. Files stay on this device.')+'</p><p>'+tx(large)+'</p><div data-sa-import></div><div data-sa-preview></div>');
    }
    if(!list.length)return page('Generate from data','<p>'+tx(noFeatures)+'</p>'+action('back','Back'));
    page('Generate from data',control('layer','Source layer',layerOptions(list))+
      control('scope','Features to use','')+control('method','Boundary method','')+
      '<div data-sa-settings></div><div data-sa-preview></div>');
    const source=layer||(['union','intersection','difference'].includes(method)?D().area():D().current())||list[0];
    if(list.includes(source))q('layer').value=source.id;
    changeLayer(method);
  }

  const combined=method=>['union','intersection','difference'].includes(method);
  function methodsFor(layer){
    const values=[];
    if(safeSource(layer)){
      if(layer.data.features.some(f=>polygons.includes(f.geometry?.type)))values.push('polygon');
      values.push('buffer','hull','extent');
      if(D().isArea(layer)&&saved().length>1)values.push('union','intersection','difference');
    }
    if(D().loadingRange(layer))values.push('loading');
    return values;
  }
  function changeLayer(request=''){
    inputLayer=lookup(q('layer').value);
    const methods=methodsFor(inputLayer),count=selected(inputLayer).length;
    q('scope').innerHTML=option('all',t('All loaded features ({n})',{n:number(inputLayer.data?.features?.length||0)}))+
      (count?option('selected',t('Selected features ({n})',{n:number(count)})):'');
    if(count)q('scope').value='selected';
    q('method').innerHTML=methodOptions(methods);
    if(methods.includes(request))q('method').value=request;
    if(!methods.length)return setMessage(noFeatures,true);
    updateInputs();
  }
  function resetPreview(){
    preview=null;setMessage();
    q('preview').innerHTML=action('preview','Preview boundary',true);
  }
  function updateInputs(){
    if(screen==='import')return previewImport();
    if(screen!=='derive')return;
    const method=q('method').value;
    q('scope').parentElement.hidden=D().isArea(inputLayer)||method==='loading';
    const hints={
      polygon:'Keep the outlines. Overlapping polygons are merged, and gaps stay empty.',
      buffer:'Create a zone around each feature and merge overlapping zones.',
      hull:'Wrap the outermost points. The area between them is included.',
      extent:'Use the smallest north-up rectangle covering the features.',
      loading:'Reuse the boundary requested when loading this layer. It may extend beyond the records.',
      union:'Include both boundaries, even where they do not touch.',
      intersection:'Keep only the part covered by both boundaries.',
      difference:'Remove the second area from the first one.'
    };
    q('settings').innerHTML=(method==='buffer'?'<label>'+tx('Buffer distance (m)')+'<input data-sa-distance type="number" min="0.01" max="100000" step="any" value="100"></label>':'')+
      (combined(method)?control('other','Second study area',layerOptions(saved().filter(l=>l!==inputLayer))):'')+
      '<p>'+tx(hints[method])+'</p>';
    // Prefer the current boundary. If it is the first input, prefer the latest other area.
    if(combined(method)){
      const candidates=saved().filter(l=>l!==inputLayer);
      const other=candidates.find(l=>l===D().area())||candidates.at(-1);
      if(other)q('other').value=other.id;
    }
    resetPreview();
  }
  function previewImport(){
    if(!imported.length)return;
    const mode=q('feature')?.value||'0';
    if(mode==='union')return resetPreview();
    showPreview(mode==='all'?imported:[imported[Number(mode)]]);
  }
  function loaded(rows){
    imported=rows;
    q('import').innerHTML='<p>'+tx('{count} boundaries · {crs}',{count:number(rows.length),crs:rows[0].meta.sourceCRS})+'</p>'+
      (rows.length>1?control('feature','Boundaries to import',
        (rows.length<=50?option('all',t('Save each as a separate area')):'')+
        option('union',t('Merge into one area'))+rows.map((r,i)=>option(i,(i+1)+' · '+r.label)).join('')):'');
    previewImport();
  }
  function sketch(rows,bounds){
    const [w,s,e,n]=bounds,ratio=Math.cos((s+n)*Math.PI/360);
    const scale=Math.min(280/((e-w)*ratio),105/(n-s));
    const points=(x,y)=>[(150+(x-(w+e)/2)*ratio*scale).toFixed(2),(60+((s+n)/2-y)*scale).toFixed(2)].join(' ');
    let paths='';
    for(const row of rows){
      const g=row.mask.geometry;
      for(const poly of g.type==='Polygon'?[g.coordinates]:g.coordinates){
        let path='';
        for(const ring of poly){
          const step=Math.max(1,Math.ceil(ring.length/4000));
          for(let i=0;i<ring.length;i+=step)path+=(i?'L':'M')+points(ring[i][0],ring[i][1]);
          path+='Z';
        }
        paths+='<path fill-rule="evenodd" d="'+path+'"/>';
      }
    }
    return '<svg aria-hidden="true" viewBox="0 0 300 120">'+paths+'</svg>';
  }
  function showPreview(rows,valid=()=>true){
    const data=root.turf.featureCollection(rows.map(r=>r.mask));
    const bounds=root.turf.bbox(data,{recompute:true}),many=rows.length>1;
    preview={rows,valid};
    q('preview').innerHTML=sketch(rows,bounds)+'<p>'+tx(many?'Combined area before overlap removal':'Area')+' · '+esc(formatArea(root.turf.area(data)))+'</p>'+
      (rows.some(r=>r.meta.limited)?'<p>'+tx('Derived from partial coverage.')+'</p>':'')+
      (many?'<p>'+tx('{count} separate study areas',{count:rows.length})+'</p>':
        '<label>'+tx('Area name')+'<input data-sa-name maxlength="100" required value="'+esc(rows[0].label)+'"></label>')+
      actions(action('save',many?'Save all to project':'Save to project',true));
    q('preview').scrollIntoView?.({block:'nearest'});
  }
  async function buildPreview(){
    if(screen==='import'){
      const mask=union(imported.map(r=>r.mask));mask.properties={};
      const {crs,sourceCRS,sourceFile}=imported[0].meta;
      const meta={crs,sourceCRS,sourceFile,kind:'union',limited:imported.some(r=>r.meta.limited),
        licenses:Array.from(new Set(imported.flatMap(r=>r.meta.licenses)))};
      return [[root.PortalGISRange.value(root.PortalGISCore.validateMask(mask),meta.sourceFile.replace(/\.[^.]+$/,''),meta)]];
    }
    const layer=inputLayer,other=lookup(q('other')?.value);
    const data=layer.data,secondary=other?.data;
    const scope=q('scope').parentElement.hidden?'all':q('scope').value;
    const items=scope==='selected'?selected(layer):null;
    const valid=()=>{
      if(lookup(layer.id)!==layer||layer.data!==data||other&&(lookup(other.id)!==other||other.data!==secondary))return false;
      if(!items)return true;
      const now=selected(layer);
      return now.length===items.length&&now.every((f,i)=>f===items[i]);
    };
    const range=await generate(layer,q('method').value,scope,q('distance')?.value,other,controller.signal);
    if(!valid())fail(stale);
    return [[range],valid];
  }
  async function savePreview(token){
    writable();
    if(!preview?.valid())fail(stale);
    const {rows}=preview;
    const name=q('name')?.value.trim();
    if(rows.length===1&&!name)fail('Give the study area a name.');
    const created=[],old=D().area();
    try{
      for(const r of rows){
        if(token!==revision||project()!==activeProject)fail(stale);
        const result=await D().saveArea(r,name||r.label);
        if(!result)fail('Could not add the study area. Please try again.');
        created.push(result);
        if(token!==revision||project()!==activeProject)fail(stale);
        showOnMap(result);
      }
    }catch(error){
      for(const item of created)if(lookup(item.id)===item)L().remove(item.id);
      if(old&&lookup(old.id)===old)D().chooseArea(old.id);
      throw error;
    }
    query='';close();render();root.PortalProjectContents?.expand('areas');
  }
  async function run(id){
    const token=++revision;
    busy=true;controller=new AbortController();
    function disable(value){
      dialog.setAttribute('aria-busy',String(value));
      q('body').querySelectorAll('button,select,input').forEach(el=>el.disabled=value);
    }
    disable(true);setMessage('Working on this device…');
    try{
      if(id==='save')return await savePreview(token);
      if(id==='download'||id==='local'){
        if(exporting.some(l=>lookup(l.id)!==l))fail(stale);
        if(id==='local')writable();
        const result=await saveFile(exporting,q('format').value,id==='local');
        if(token===revision){
          if(result)setMessage(t('Saved to {path}',{path:result.path.join('/')}));
          else close();
        }
        return;
      }
      if(id==='read'){
        imported=[];preview=null;q('import').innerHTML='';q('preview').innerHTML='';
        const rows=await readFile(q('file').files[0],controller.signal);
        if(token===revision){setMessage();loaded(rows);}
      }
      if(id==='preview'){
        const [rows,valid]=await buildPreview();
        if(token===revision){setMessage();showPreview(rows,valid);}
      }
    }catch(error){
      if(token===revision){
        if(error.message===stale&&screen==='derive')resetPreview();
        if(id==='read')q('file').value='';
        setMessage(error.message,true);
      }
    }finally{if(token===revision){busy=false;controller=null;disable(false);}}
  }
  root.PortalStudyAreas={mount,render,open,close};
})(window);
