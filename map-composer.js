/* Map layouts and exports use real source features, never pretend MVT fragments are originals. */
(function () {
  'use strict';
  const $=s=>document.querySelector(s),WGS84='EPSG:4326';
  const esc=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  let lastExport=null,lastMap=null,previewURL=null,busy=false,dataController=null;
  let activeMode=null,editorView='design',previewStale=false,minimized=false,guideFrame=0,guideBound=false,guideDrawTime=0,guideProbe=null,guideLegendKey='';
  let selectionRevision=0;
  const layoutDefaults={title:'US Buildings',subtitle:'',paper:'letter',orientation:'landscape',margin:'12',resolution:'1',legend:true,scale:true,north:true,partial:false};
  let projectLayout={...layoutDefaults};
  function projectOptions(){const form=$('#composer-map-form');if(form)for(const key of Object.keys(layoutDefaults)){const el=$('#composer-'+key);projectLayout[key]=typeof layoutDefaults[key]==='boolean'?el.checked:el.value;}return {...projectLayout};}
  function applyProjectOptions(value){projectLayout=Object.fromEntries(Object.keys(layoutDefaults).map(key=>[key,value?.[key]??layoutDefaults[key]]));if($('#composer-map-form')){for(const [key,value] of Object.entries(projectLayout)){const el=$('#composer-'+key);if(typeof value==='boolean')el.checked=value;else el.value=value;}pageSummary();}clearPreview();}
  function clearPreview(){if(previewURL)URL.revokeObjectURL(previewURL);previewURL=null;lastMap=null;lastExport=null;previewStale=false;if($('#composer-preview')){$('#composer-preview').hidden=true;$('#composer-preview-image').removeAttribute('src');$('#composer-map-metadata').disabled=true;}updatePreviewState();scheduleGuide();}
  const slug=name=>String(name||'map').replace(/[^\p{L}\p{N}_-]+/gu,'-').slice(0,90)||'map';
  function save(name,content,type){const url=URL.createObjectURL(content instanceof Blob?content:new Blob([content],{type})),a=document.createElement('a');a.href=url;a.download=name;a.click();setTimeout(()=>URL.revokeObjectURL(url),30000);}
  function cell(value){let s=value===null||value===undefined?'':typeof value==='object'?JSON.stringify(value):String(value);if(typeof value==='string'&&/^[\s]*[=+\-@]/.test(s))s="'"+s;return '"'+s.replace(/"/g,'""')+'"';}
  function wkt(geometry){
    if(!geometry)return '';
    const coord=c=>c.map(x=>String(x)).join(' '),ring=c=>'('+c.map(coord).join(', ')+')';
    const dimensions=c=>{if(!Array.isArray(c)||!c.length)return 2;return typeof c[0]==='number'?c.length:dimensions(c[0]);},d=dimensions(geometry.coordinates),z=d===3?' Z':d===4?' ZM':'';if(d>4)throw Error('WKT exports support x, y and optional Z / M coordinates.');
    switch(geometry.type){
      case 'Point':return 'POINT'+z+' ('+coord(geometry.coordinates)+')';
      case 'MultiPoint':return 'MULTIPOINT'+z+' ('+geometry.coordinates.map(c=>'('+coord(c)+')').join(', ')+')';
      case 'LineString':return 'LINESTRING'+z+' '+ring(geometry.coordinates);
      case 'MultiLineString':return 'MULTILINESTRING'+z+' ('+geometry.coordinates.map(ring).join(', ')+')';
      case 'Polygon':return 'POLYGON'+z+' ('+geometry.coordinates.map(ring).join(', ')+')';
      case 'MultiPolygon':return 'MULTIPOLYGON'+z+' ('+geometry.coordinates.map(p=>'('+p.map(ring).join(', ')+')').join(', ')+')';
      case 'GeometryCollection':return 'GEOMETRYCOLLECTION ('+geometry.geometries.map(wkt).join(', ')+')';
      default:throw Error('Unsupported export geometry: '+geometry.type);
    }
  }
  function prepareExport(snapshot,options={}){
    if(!snapshot||!Array.isArray(snapshot.features)||!snapshot.provenance)throw Error('Capture an analytical source dataset before downloading.');
    if(/tile|fragment/.test(snapshot.provenance.geometryQuality||'')||/tile/.test(snapshot.provenance.scope||'')||snapshot.capabilities?.geometryAnalysis===false&&snapshot.provenance.fragmentCount!==undefined)throw Error('Tile fragments are display data. Connect a full analytical source to download original geometry.');
    const crs=PortalCRS.definition(options.crs||WGS84),format=options.format||'geojson',name=slug(options.name||snapshot.provenance.name||snapshot.provenance.layerName||'buildings');
    const metadata={...snapshot.provenance,exportedAt:new Date().toISOString(),coordinateReferenceSystem:crs,coordinateOrder:crs===WGS84?'longitude, latitude':'x, y',heightReference:'Source values are preserved. Horizontal CRS conversion does not transform vertical datums.',featureCount:snapshot.features.length};
    const fc={type:'FeatureCollection',name,provenance:metadata,features:snapshot.features};
    if(format==='geojson'&&crs!==WGS84)throw Error('RFC 7946 GeoJSON uses longitude / latitude. Choose projected JSON for another CRS.');
    const data=crs===WGS84?JSON.parse(JSON.stringify(fc)):PortalCRS.transformGeoJSON(fc,WGS84,crs);data.provenance=metadata;
    if(format==='csv'){
    const keys=Array.from(new Set(data.features.flatMap(f=>Object.keys(f.properties||{}))));
      const reserved=['_export_crs','_export_scope','_geometry_wkt'];
      if(keys.some(k=>reserved.includes(k)))throw Error('A source field collides with CSV export metadata. Use GeoJSON / projected JSON to retain every field.');
      metadata.format='CSV with WKT geometry';metadata.csvNullRepresentation='Empty cell. Use JSON for lossless distinction between null, missing and empty string.';
      const header=[...keys,...reserved],rows=data.features.map(f=>[...keys.map(k=>f.properties?.[k]),crs,metadata.scopeLabel||metadata.scope,wkt(f.geometry)]);
      return {name:name+'.csv',mime:'text/csv;charset=utf-8',body:[header,...rows].map(r=>r.map(cell).join(',')).join('\r\n'),metadata};
    }
    if(format==='projected'){
      data.crs={type:'name',properties:{name:crs}};data.format='Projected JSON; not RFC 7946 GeoJSON';metadata.format=data.format;
      return {name:name+'.projected.json',mime:'application/json',body:JSON.stringify(data),metadata};
    }
    if(format!=='geojson')throw Error('Choose GeoJSON, projected JSON or CSV.');
    metadata.format='RFC 7946 GeoJSON';return {name:name+'.geojson',mime:'application/geo+json',body:JSON.stringify(data),metadata};
  }
  function sourceText(value){if(!value)return '';const template=document.createElement('template');template.innerHTML=String(value);return template.content.textContent.replace(/\s+/g,' ').trim();}
  const raster=l=>globalThis.PortalLayers?.isRaster?PortalLayers.isRaster(l):['raster','image','raster-pmtiles'].includes(l?.cfg?.type)||l?.cfg?.sourceKind==='raster';
  function nativeState(layer){const ref=layer.cfg.nativeSource;if(!ref)return null;const selection=globalThis.PortalNativeResults?.selection(layer);return {jobId:ref.jobId,workspaceId:ref.workspaceId,sha256:ref.sha256||null,recordCount:ref.recordCount,live:Boolean(globalThis.PortalNativeResults?.live(layer)),presentation:globalThis.PortalNativeResults?.presentation?.(layer)||null,selectionId:selection?.selectionId||null,selectedCount:selection?.count||0};}
  function mapCoverage(layer){
    const p=layer.data?.provenance||layer.cfg.provenance||{},native=!!layer.cfg.nativeSource,bounded=native||p.geometryQuality==='bounded-native-preview';
    const tiles=layer.renderTiled||['pmtiles','vector','raster','raster-pmtiles'].includes(layer.cfg.type);
    const c=p.coverageContract||p.coverage||{},request=p.nativeJobStatus,workset=p.workspaceWorkset?.coverage;
    const displayLimited=bounded&&(!native||!globalThis.PortalNativeResults?.live(layer));
    const requestPartial=!tiles&&(request==='partial'||c.requestComplete===false||workset==='partial'||(!bounded&&(p.limited===true||layer.viewLimited===true||p.loadingCoverage?.completePlan===false)));
    const requestComplete=!tiles&&(request==='completed'||c.requestComplete===true||workset==='request-complete');
    const coverageNotes=[];
    if(requestPartial)coverageNotes.push('Some requested source records were not loaded.');
    if(displayLimited)coverageNotes.push('The map shows a bounded preview of a local result.');
    return {limited:requestPartial||displayLimited,coverageNotes,coverageStatus:{request:requestPartial?'partial':requestComplete?'complete':'unknown',displayLimited,providerCompleteness:c.providerCompleteness??null}};
  }
  function nativeSourceDetails(layer,entry){
    const ref=layer.cfg.nativeSource,state=nativeState(layer),p=layer.data?.provenance||layer.cfg.provenance||{},previewCount=layer.data?.features?.length||0,provenance={};
    // Printed map details describe the data and display without carrying local
    // workspace paths, pairing authority or task pointers into an artifact.
    for(const key of ['role','displayOnly','limited','recordCount','previewCount','maximumFeatures','maximumBytes','scope','coverage','nativeJobStatus','release','numericEncoding','geometryQuality','featureRole','sourceNote'])if(p[key]!==undefined)provenance[key]=p[key];
    return {...entry,source:layer.cfg.sourceUrl||layer.cfg.page||'Local native result',format:ref.format||'GeoParquet',dataRole:'native-analysis-result-reference',extent:state.live?layer.nativeMap?.bounds||null:null,analysisExtent:state.live?layer.nativeMap?.bounds||null:null,displayArchive:null,provenance,
      fullData:{format:ref.format||'GeoParquet',recordCount:ref.recordCount,sha256:ref.sha256||null,release:ref.release||null},
      display:{mode:state.live?'native-vector-tiles':'bounded-native-preview',tiled:state.live,fullResultConnected:state.live,presentation:state.presentation,analysisInput:false,selectedRecordCount:state.live?state.selectedCount:0,geometry:state.live?'Generalized view tiles; original analytical records remain in the local result.':'Saved display sample; connect the original native result for complete exploration.'},
      savedPreview:{featureCount:previewCount,limited:true,maximumFeatures:p.maximumFeatures??null,maximumBytes:p.maximumBytes??null}};
  }
  function sources(){
    const layers=globalThis.PortalLayers?Array.from(PortalLayers.layers.values()).filter(l=>l.visible):[];
    const entries=layers.map(l=>{const licenses=PortalAnalysisData.collectLicenses(l.data?.features||[],l);return {licenses,name:l.cfg.name,type:l.cfg.type,legend:globalThis.PortalLegend?.forLayer(l)||null,source:l.cfg.sourceUrl||l.cfg.page||l.cfg.url||l.cfg.sourceName||'Browser-local data',attribution:sourceText(l.cfg.attribution||l.cfg.license||'Source attribution not supplied'),release:l.renderTiled?l.displayRelease||null:l.release||null,analysisRelease:l.analysisRelease||null,displayArchive:l.renderTiled&&l.usbfConnection?.display?{url:l.usbfConnection.display.url,sha256:l.usbfConnection.display.sha256,sourceLayer:l.usbfConnection.display.source_layer,minzoom:l.usbfConnection.display.minzoom,maxzoom:l.usbfConnection.display.maxzoom}:null,extent:l.renderTiled?l.bounds||l.cfg.bounds||null:l.viewBounds||l.bounds||null,...mapCoverage(l),analysisExtent:l.analysisState?.bounds||null,style:{color:l.color,opacity:l.opacity,colorMode:l.colorMode,sourceFilter:l.sourceFilter,minArea:l.minArea,heightField:l.heightField,...(l.colorField?{colorField:l.colorField,colorStops:l.colorStops,colorUnit:l.colorUnit}:{} )},format:globalThis.PortalLayerPurpose?.format(l)||l.cfg.type,dataRole:globalThis.PortalDataWorkspace?.ready(l)?'fixed-analysis-workset':'display-reference',coverage:globalThis.PortalDataWorkspace?.coverage(l)||null,analysis:l.cfg.analysis||l.data?.analysis||null,provenance:l.data?.provenance||l.cfg.provenance||null};});
    for(let i=0;i<layers.length;i++)if(layers[i].cfg.nativeSource)entries[i]=nativeSourceDetails(layers[i],entries[i]);
    const map=portal.map,style=map.getStyle(),custom=globalThis.PortalBasemaps?.current?.();const base=style.layers.filter(l=>l.id.startsWith('base-')&&l.layout?.visibility!=='none').map(l=>custom?.id==='custom'&&custom.config?{name:custom.config.name,type:custom.config.type,attribution:String(custom.config.attribution||''),...(custom.config.type==='xyz'?{url:custom.config.url}:{})}:{name:l.id.replace('base-',''),attribution:sourceText(style.sources[l.source]?.attribution||'')});
    const models=globalThis.PortalModels,model=models?.enabled&&$('#model-visible')?.checked!==false?models.current:null;
    const collection=model?models.manifest?.collections?.find(c=>c.id===model.collection):null;
    const sample=model?models.manifest?.models?.find(item=>item.id===model.id):null;
    const localModels=portal.view3d?Array.from(globalThis.PortalLocalModels?.models?.values()||[]).filter(m=>m.visible).map(m=>({id:m.id,name:m.name,format:String(m.name||'').split('.').pop()?.toUpperCase(),source:m.sourceURL||m.name,sourceStorage:m.sourceURL?'Public model URL':'Local model file; the map includes its rendered view',anchorWGS84:m.anchor?.slice(),baseElevationMetres:m.altitude,sourceUnits:m.units,sourceUpAxis:m.up,sourceSha256:m.sourceSha256||null,scaleMultiplier:m.scale,headingDegrees:m.heading,alignment:'Horizontal bounding-box center and minimum z placed at anchor; elevation relative to the map sea-level plane',triangles:m.triangles,addedAt:m.addedAt,attribution:sourceText(m.attribution||'User-supplied 3D model: '+m.name),license:m.license||'Retain the original model source terms'})):[];
    const locator=globalThis.PortalExplorer?.metadata?.();return {layers:entries,basemaps:base,localModels,locator:locator?.visible?locator:null,model:model?{id:model.id,name:model.label,kind:model.kind,collection:model.collection,method:models.method,roofOnly:$('#model-roof-only')?.checked===true,edges:$('#model-edges')?.checked!==false,sampleSha256:sample?.sha256||null,source:collection?.url||model.provenance?.source_url||null,attribution:sourceText(collection?.attribution||model.attribution||'Experimental / reference roof model; see model source metadata')}:null};
  }
  function camera(){const map=portal.map,b=map.getBounds(),c=map.getCenter();return {center:[c.lng,c.lat],zoom:map.getZoom(),bearing:map.getBearing(),pitch:map.getPitch(),bounds:[b.getWest(),b.getSouth(),b.getEast(),b.getNorth()],displayCRS:'EPSG:3857'};}
  function authoringSignature(){
    if(!globalThis.portal?.ready)return '';
    return JSON.stringify({camera:camera(),selectionRevision,basemap:{id:portal.getBasemap(),config:globalThis.PortalBasemaps?.current?.().config||null,source:globalThis.PortalBasemaps?.sourceId||null},layers:Array.from(globalThis.PortalLayers?.layers?.values()||[]).map(l=>[l.id,l.cfg.name,l.visible,l.color,l.opacity,l.colorMode,l.sourceFilter,l.minArea,l.heightField,l.colorField,l.colorStops,l.colorUnit,l.data?.features?.length,l.viewLoading,mapCoverage(l).coverageStatus,nativeState(l)]),models:globalThis.PortalLocalModels?.serializeModelEntries?.()||[],research:globalThis.PortalModels?.enabled?[PortalModels.current?.id,PortalModels.method,$('#model-visible')?.checked,$('#model-edges')?.checked,$('#model-roof-only')?.checked]:null});
  }
  function frameSpec(kind){
    if(kind==='current')return null;
    let box;
    if(kind==='area')box=PortalDataWorkspace.range().bounds;
    else if(kind==='workset'){
      const layer=PortalDataWorkspace.current();if(!layer)throw Error('Choose an analysis workset first.');
      if(layer.cfg.nativeSource||layer.data?.provenance?.geometryQuality==='bounded-native-preview'){
        if(!globalThis.PortalNativeResults?.live(layer))throw Error('A bounded native preview cannot define the full result extent. Choose a saved study area.');
        box=layer.nativeMap?.bounds;
      }else box=layer.bounds?.flat();
    }else throw Error('Choose a map frame.');
    if(!Array.isArray(box)||box.length!==4||!box.every(Number.isFinite)||box[0]>box[2]||box[1]>box[3])throw Error('This layer has no known extent.');
    return {bounds:[box.slice(0,2),box.slice(2)]};
  }
  function updatePreviewState(){
    const el=$('#composer-preview-state');if(!el)return;
    el.textContent=!lastMap?'Generate a preview to check the final rendered map.':previewStale?'Preview is out of date. Update it to include your latest changes.':'Preview matches the captured view and layout.';
    el.classList.toggle('composer-preview-stale',Boolean(lastMap&&previewStale));
    $('#composer-preview-empty').hidden=Boolean(lastMap);$('#composer-map-metadata').disabled=!lastMap||previewStale;
  }
  function markPreviewStale(){if(lastMap&&!previewStale){previewStale=true;updatePreviewState();}}
  function guideChanged(){if(activeMode!=='map'||!$('#map-composer-dialog')?.open)return;if(lastMap&&lastMap.captureSignature!==authoringSignature())markPreviewStale();scheduleGuide();}
  function updateDockMetrics(){
    const workspace=$('.workspace');if(!workspace)return;const r=workspace.getBoundingClientRect();document.body.style.setProperty('--composer-top',Math.max(0,Math.round(r.top))+'px');document.body.style.setProperty('--composer-bottom',Math.max(0,Math.round(innerHeight-r.bottom))+'px');
    requestAnimationFrame(()=>{globalThis.portal?.map?.resize();if(activeMode==='map')globalThis.portal?.map?.triggerRepaint();});scheduleGuide();
  }
  function scheduleGuide(){if(guideFrame||activeMode!=='map'||!$('#map-composer-dialog')?.open)return;guideFrame=requestAnimationFrame(()=>{guideFrame=0;updateLiveGuide();});}
  const textIfChanged=(el,value)=>{value=String(value);if(el.textContent!==value)el.textContent=value;};
  const hiddenIfChanged=(el,value)=>{if(el.hidden!==value)el.hidden=value;};
  const styleIfChanged=(el,key,value)=>{if(el.style.getPropertyValue(key)!==value)el.style.setProperty(key,value);};
  function drawLiveMap(force=false){
    if(activeMode!=='map'||!$('#map-composer-dialog')?.open||!globalThis.portal?.ready)return;
    const now=performance.now();if(!force&&now-guideDrawTime<250)return;
    const canvas=$('#composer-live-map'),source=portal.map.getCanvas();if(!source.width||!source.height)return;
    // Copy inside MapLibre's render/idle callback, before WebGL clears its buffer.
    // Never replace a valid guide with the transparent buffer between frames.
    try{guideProbe ||= document.createElement('canvas');guideProbe.width=4;guideProbe.height=4;const probe=guideProbe.getContext('2d');probe.drawImage(source,0,0,4,4);const pixels=probe.getImageData(0,0,4,4).data;if(!pixels.some((v,i)=>i%4===3&&v>0))return;}catch(error){guideProbe=null;if(error.name!=='SecurityError')return;}
    const ratio=source.height/source.width,width=Math.max(1,Math.min(360,Math.round(800/Math.max(.01,ratio)))),height=Math.max(1,Math.round(width*ratio));
    try{if(canvas.width!==width)canvas.width=width;if(canvas.height!==height)canvas.height=height;canvas.getContext('2d').drawImage(source,0,0,width,height);hiddenIfChanged(canvas,false);hiddenIfChanged($('#composer-live-unavailable'),true);guideDrawTime=now;}catch(_){hiddenIfChanged(canvas,true);hiddenIfChanged($('#composer-live-unavailable'),false);}
  }
  function updateLiveGuide(){
    if(activeMode!=='map'||!$('#map-composer-dialog')?.open||!globalThis.portal?.ready)return;
    const options=mapOptions(),paper=paperOptions(),page=papers[paper.paper],width=paper.orientation==='landscape'?page.height:page.width,height=paper.orientation==='landscape'?page.width:page.height;
    textIfChanged($('#composer-live-title'),options.title);textIfChanged($('#composer-live-subtitle'),options.subtitle);hiddenIfChanged($('#composer-live-subtitle'),!options.subtitle);styleIfChanged($('#composer-live-paper'),'--guide-paper-ratio',width+'/'+height);if($('#composer-live-paper').dataset.orientation!==paper.orientation)$('#composer-live-paper').dataset.orientation=paper.orientation;styleIfChanged($('#composer-live-paper'),'--guide-margin',Math.max(6,Math.round(paper.margin/2))+'px');
    const canvas=$('#composer-live-map'),north=$('#composer-live-north');hiddenIfChanged(north,!options.north);styleIfChanged(north.querySelector('i'),'transform','rotate('+(-portal.map.getBearing())+'deg)');
    const scale=$('#composer-live-scale');hiddenIfChanged(scale,!options.scale);if(options.scale){const mapSize=portal.map.getContainer().getBoundingClientRect(),metres=distance(portal.map.unproject([mapSize.width*.1,mapSize.height*.8]),portal.map.unproject([mapSize.width*.3,mapSize.height*.8]));if(Number.isFinite(metres)&&metres>0){const unit=Math.pow(10,Math.floor(Math.log10(metres))),nice=[1,2,5,10].map(v=>v*unit).filter(v=>v<=metres).pop()||unit;textIfChanged(scale.querySelector('span'),(nice>=1000?nice/1000+' km':nice+' m')+(portal.map.getPitch()>1?' ≈':''));styleIfChanged(scale.querySelector('i'),'width',Math.max(12,Math.min(100,canvas.width*.2*nice/metres))+'px');}}
    const legend=$('#composer-live-legend');hiddenIfChanged(legend,!options.legend);if(options.legend&&globalThis.PortalLegend){const legends=PortalLegend.forLayers(globalThis.PortalLayers?.layers||[]),key=JSON.stringify(legends);if(key!==guideLegendKey){guideLegendKey=key;legend.innerHTML=PortalLegend.html(legends,{details:false});}}
  }
  function setEditorView(value){editorView=value==='preview'?'preview':'design';for(const b of document.querySelectorAll('[data-composer-view]'))b.setAttribute('aria-pressed',String(b.dataset.composerView===editorView));if($('#composer-design'))$('#composer-design').hidden=editorView!=='design';if($('#composer-proof'))$('#composer-proof').hidden=editorView!=='preview';updatePreviewState();scheduleGuide();}
  function ensureResume(){let el=$('#composer-resume');if(el)return el;el=document.createElement('div');el.id='composer-resume';el.hidden=true;el.innerHTML='<button type="button" data-composer-resume data-i18n>Resume map design</button><button type="button" data-composer-dismiss-resume aria-label="Dismiss map design shortcut" data-i18n-aria-label>×</button>';$('.map-surface').append(el);el.querySelector('[data-composer-resume]').onclick=()=>open('map');el.querySelector('[data-composer-dismiss-resume]').onclick=()=>{minimized=false;el.hidden=true;};return el;}
  function close(){minimized=false;const dialog=$('#map-composer-dialog');if(dialog?.open)dialog.close();if($('#composer-resume'))$('#composer-resume').hidden=true;}
  function minimize(){if(activeMode!=='map')return;minimized=true;$('#map-composer-dialog')?.close();ensureResume().hidden=false;}
  function bindAuthoring(){if(guideBound||!globalThis.portal?.ready)return;guideBound=true;for(const event of ['moveend','resize'])portal.map.on(event,guideChanged);portal.map.on('render',()=>drawLiveMap());portal.map.on('idle',()=>{drawLiveMap(true);guideChanged();});for(const event of ['portal-layers-changed','portal-style-changed','portal-models-changed','portal-basemap-changed','portal-native-engine-changed','portal-native-selection-changed','portal-native-map-mode-changed'])document.addEventListener(event,guideChanged);document.addEventListener('portal-bulk-selection-changed',()=>{selectionRevision++;guideChanged();});window.addEventListener('resize',()=>{if(activeMode==='map')updateDockMetrics();});}
  function sleep(ms){return new Promise(r=>setTimeout(r,ms));}
  async function settledMap(allowPartial){
    const map=portal.map,start=Date.now();let settled=false;
    while(Date.now()-start<18000){const views=globalThis.PortalLayers?Array.from(PortalLayers.layers.values()).filter(l=>l.visible):[];if(map.areTilesLoaded()&&!views.some(l=>l.viewLoading)){settled=true;break;}await sleep(150);}
    const failed=Array.from(globalThis.PortalLayers?.layers?.values()||[]).filter(l=>l.visible&&l.error).map(l=>l.cfg.name),warning=$('#tile-warning');
    const pending=!settled,basemapFailed=Boolean(warning&&!warning.hidden);
    if((pending||failed.length||basemapFailed)&&!allowPartial)throw Error('Some map sources are still loading or failed. Wait and retry, hide unavailable layers, or explicitly allow a partial map.');
    return {partial:pending||failed.length>0||basemapFailed,pending,failed,basemapFailed};
  }
  function wrappedLines(ctx,text,maxWidth){
    const words=String(text||'').split(/\s+/),lines=[];let line='';
    for(const word of words){if(line&&ctx.measureText(line+' '+word).width>maxWidth){lines.push(line);line=word;}else line+=(line?' ':'')+word;}if(line)lines.push(line);
    return lines;
  }
  function drawText(ctx,text,x,y,maxWidth,lineHeight,maxLines=Infinity){
    const lines=wrappedLines(ctx,text,maxWidth);for(let i=0;i<Math.min(lines.length,maxLines);i++)ctx.fillText(lines[i],x,y+i*lineHeight,maxWidth);return Math.min(lines.length,maxLines)*lineHeight;
  }
  function distance(a,b){const rad=Math.PI/180,p1=a.lat*rad,p2=b.lat*rad,d=(b.lng-a.lng)*rad,dp=(b.lat-a.lat)*rad;return 6371008.8*2*Math.atan2(Math.sqrt(Math.sin(dp/2)**2+Math.cos(p1)*Math.cos(p2)*Math.sin(d/2)**2),Math.sqrt(Math.max(0,1-(Math.sin(dp/2)**2+Math.cos(p1)*Math.cos(p2)*Math.sin(d/2)**2))));}
  function scaleBar(ctx,map,x,y,displayWidth,displayHeight,factor){
    const a=map.unproject([40,displayHeight-45]),b=map.unproject([200,displayHeight-45]),m=distance(a,b),nice=Math.pow(10,Math.floor(Math.log10(m))),metres=[1,2,5,10].map(v=>v*nice).filter(v=>v<=m).pop()||nice,pixels=metres/m*160*factor;
    if(!Number.isFinite(pixels)||pixels<1)return;
    ctx.fillStyle='#fff';ctx.fillRect(x-10,y-30,pixels+25,44);ctx.strokeStyle='#243d35';ctx.lineWidth=2;ctx.beginPath();ctx.moveTo(x,y-8);ctx.lineTo(x,y);ctx.lineTo(x+pixels,y);ctx.lineTo(x+pixels,y-8);ctx.stroke();ctx.font='12px system-ui, sans-serif';ctx.fillStyle='#243d35';ctx.fillText((metres>=1000?(metres/1000)+' km':metres+' m')+(map.getPitch()>1?' · approximate':''),x,y-12);
  }
  const papers={letter:{label:'US Letter',width:215.9,height:279.4},a4:{label:'A4',width:210,height:297},a3:{label:'A3',width:297,height:420}};
  function pageLayout(options={},imageWidth,imageHeight){
    const paper=papers[options.paper||'letter'];if(!paper)throw Error('Choose US Letter, A4 or A3 paper.');
    const orientation=options.orientation||'landscape';if(!['portrait','landscape'].includes(orientation))throw Error('Choose portrait or landscape.');
    const width=orientation==='landscape'?paper.height:paper.width,height=orientation==='landscape'?paper.width:paper.height,margin=options.margin===undefined?12:Number(options.margin);
    if(!Number.isFinite(margin)||margin<0||margin>40||width<=margin*2||height<=margin*2)throw Error('Choose a margin from 0 to 40 mm.');
    if(!Number.isSafeInteger(imageWidth)||!Number.isSafeInteger(imageHeight)||imageWidth<1||imageHeight<1||imageWidth*imageHeight>16000000)throw Error('Choose a valid generated map image.');
    const fit=Math.min((width-2*margin)/imageWidth,(height-2*margin)/imageHeight),drawWidth=imageWidth*fit,drawHeight=imageHeight*fit,points=72/25.4;
    return {paper:options.paper||'letter',label:paper.label,orientation,widthMm:width,heightMm:height,marginMm:margin,widthPt:width*points,heightPt:height*points,image:{xMm:(width-drawWidth)/2,yMm:(height-drawHeight)/2,widthMm:drawWidth,heightMm:drawHeight,widthPixels:imageWidth,heightPixels:imageHeight,dpi:25.4/fit}};
  }
  function pdfText(value){const text=String(value??''),bytes=[0xfe,0xff];for(let i=0;i<text.length;i++){const c=text.charCodeAt(i);bytes.push(c>>>8,c&255);}return '<'+bytes.map(b=>b.toString(16).padStart(2,'0')).join('')+'>';}
  function makePDFBytes(jpeg,imageWidth,imageHeight,metadata={},options={}){
    const data=jpeg instanceof Uint8Array?jpeg:new Uint8Array(jpeg);if(data.length<4||data.length>32*1024*1024||data[0]!==255||data[1]!==216||data[data.length-2]!==255||data[data.length-1]!==217)throw Error('The PDF needs a complete JPEG map image.');
    const page=pageLayout(options,imageWidth,imageHeight),encoder=new TextEncoder(),encode=s=>encoder.encode(s),chunks=[],offsets=[0];let length=0;
    const push=value=>{const b=typeof value==='string'?encode(value):value;chunks.push(b);length+=b.byteLength;},decimal=n=>Number(n.toFixed(5)).toString();
    function object(number,body,stream){offsets[number]=length;push(number+' 0 obj\n');push(body);if(stream){push('\nstream\n');push(stream);push('\nendstream');}push('\nendobj\n');}
    push(new Uint8Array([37,80,68,70,45,49,46,55,10,37,226,227,207,211,10]));
    object(1,'<< /Type /Catalog /Pages 2 0 R /Names << /EmbeddedFiles << /Names [(map-details.json) 7 0 R] >> >> /AF [7 0 R] >>');
    object(2,'<< /Type /Pages /Count 1 /Kids [3 0 R] >>');
    object(3,'<< /Type /Page /Parent 2 0 R /MediaBox [0 0 '+decimal(page.widthPt)+' '+decimal(page.heightPt)+'] /Resources << /XObject << /MapImage 4 0 R >> >> /Contents 5 0 R >>');
    object(4,'<< /Type /XObject /Subtype /Image /Width '+imageWidth+' /Height '+imageHeight+' /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length '+data.length+' >>',data);
    const k=72/25.4,i=page.image,content=encode('q\n'+decimal(i.widthMm*k)+' 0 0 '+decimal(i.heightMm*k)+' '+decimal(i.xMm*k)+' '+decimal((page.heightMm-i.yMm-i.heightMm)*k)+' cm\n/MapImage Do\nQ\n');
    object(5,'<< /Length '+content.length+' >>',content);
    const created=new Date(metadata.createdAt||Date.now());if(!Number.isFinite(created.getTime()))throw Error('The map date is invalid.');const date=created.toISOString().replace(/[-:]/g,'').replace('T','').slice(0,14)+'Z';
    object(6,'<< /Title '+pdfText(metadata.title||'US Buildings')+' /Author '+pdfText('US Buildings')+' /Subject '+pdfText('Map, sources and view details')+' /Creator '+pdfText('US Buildings')+' /CreationDate (D:'+date+') >>');
    object(7,'<< /Type /Filespec /F (map-details.json) /UF '+pdfText('map-details.json')+' /Desc '+pdfText('Map sources, view, data dates and paper settings')+' /AFRelationship /Data /EF << /F 8 0 R >> >>');
    const details=encode(JSON.stringify({...metadata,pdf:{...page,content:'Rendered map image; original data and 3D models are not embedded as editable layers'}},null,2));
    object(8,'<< /Type /EmbeddedFile /Subtype /application#2Fjson /Length '+details.length+' >>',details);
    const xref=length;push('xref\n0 9\n0000000000 65535 f \n');for(let n=1;n<=8;n++)push(String(offsets[n]).padStart(10,'0')+' 00000 n \n');push('trailer\n<< /Size 9 /Root 1 0 R /Info 6 0 R >>\nstartxref\n'+xref+'\n%%EOF\n');
    const bytes=new Uint8Array(length);let cursor=0;for(const chunk of chunks){bytes.set(chunk,cursor);cursor+=chunk.length;}return {bytes,page};
  }
  async function createPDF(mapResult,options={}){
    if(!mapResult?.blob||!mapResult.metadata)throw Error('Generate a map first.');
    if(mapResult.rawMapBlob){await import('./map-paper.js?v=1.22-coverage');return globalThis.PortalMapPaper.create(mapResult,options);}
    const bitmap=await createImageBitmap(mapResult.blob);try{const canvas=document.createElement('canvas');canvas.width=bitmap.width;canvas.height=bitmap.height;const ctx=canvas.getContext('2d');if(!ctx)throw Error('Image export is unavailable in this browser.');ctx.fillStyle='#fff';ctx.fillRect(0,0,canvas.width,canvas.height);ctx.drawImage(bitmap,0,0);const jpeg=await new Promise((resolve,reject)=>canvas.toBlob(b=>b?resolve(b):reject(Error('The PDF image could not be prepared.')),'image/jpeg',.95));const result=makePDFBytes(new Uint8Array(await jpeg.arrayBuffer()),canvas.width,canvas.height,mapResult.metadata,options);return {blob:new Blob([result.bytes],{type:'application/pdf'}),metadata:{...mapResult.metadata,pdf:result.page},page:result.page};}finally{bitmap.close();}
  }
  async function createMap(options={}){
    if(!globalThis.portal?.ready)throw Error('The map is still loading.');
    const map=portal.map,oldRatio=map.getPixelRatio(),ratio=Number(options.ratio||1);if(![1,2].includes(ratio))throw Error('Choose standard or 2× resolution.');
    const size=map.getContainer().getBoundingClientRect(),width=Math.round(size.width*ratio),mapHeight=Math.round(size.height*ratio),header=Math.round((options.subtitle?100:78)*ratio);
    const capturedCamera=camera(),metadata={displayDefinition:{meaning:'Visible map frame; not an analytical extract',frame:$('#composer-frame')?.value||'current',savedStudyArea:globalThis.PortalDataWorkspace?.area()?.data.provenance.workspaceArea.range.meta||null,analysisRecords:null},createdAt:new Date().toISOString(),title:options.title||'US Buildings',subtitle:options.subtitle||'',camera:capturedCamera,sources:sources(),coordinateReadoutCRS:PortalCRS.get(),imageResolution:ratio+'× map CSS size',placeName:$('#map-place-name')?.textContent||'',decorations:{legend:options.legend!==false,scale:options.scale!==false,north:options.north!==false}};
    if(options.scale!==false){const a=map.unproject([size.width*.05,size.height*.94]),b=map.unproject([size.width*.25,size.height*.94]);metadata.decorations.scaleSample={groundMetres:distance(a,b),widthFraction:.2,approximate:map.getPitch()>1};}
    if(!globalThis.PortalLegend)throw Error('The map color keys could not load. Reload the workspace and try again.');
    if(width<200||mapHeight<150)throw Error('Make the map larger before exporting.');let flags;
    try{
      map.setPixelRatio(ratio);map.triggerRepaint();await sleep(650);flags=await settledMap(Boolean(options.allowPartial));
      await new Promise((resolve,reject)=>{const timer=setTimeout(()=>{map.off('render',onRender);reject(Error('The map did not finish drawing.'));},5000);function onRender(){clearTimeout(timer);map.off('render',onRender);requestAnimationFrame(resolve);}map.on('render',onRender);map.triggerRepaint();});
      const current=camera();if(JSON.stringify(current)!==JSON.stringify(capturedCamera))throw Error('The map moved during capture. Keep the view still and try again.');
      metadata.sources=sources();metadata.createdAt=new Date().toISOString();metadata.capture=flags;
      const warnings=Array.from(new Set([...(flags.partial?['Some layers were unavailable when this map was saved.']:[]),...metadata.sources.layers.flatMap(l=>l.coverageNotes)] )).map(s=>globalThis.PortalI18n?.t(s)||s);
      const measure=document.createElement('canvas').getContext('2d');if(!measure)throw Error('Canvas rendering is unavailable.');const credits='Sources: '+Array.from(new Set([...metadata.sources.basemaps.map(x=>x.attribution),...metadata.sources.layers.map(x=>[x.attribution,...x.licenses].filter(Boolean).join(' · ')),...metadata.sources.localModels.map(x=>x.attribution),metadata.sources.locator?.source,metadata.sources.model?.attribution].filter(Boolean))).join(' · ');measure.font='10px system-ui, sans-serif';const creditLines=wrappedLines(measure,credits,size.width-64).length;
      measure.font='10px system-ui, sans-serif';const warningLines=warnings.reduce((n,w)=>n+wrappedLines(measure,w,size.width-64).length,0);
      const legendDescriptors=options.legend===false?[]:metadata.sources.layers.map(l=>l.legend).filter(Boolean),legendLayout=PortalLegend.plan(legendDescriptors,{width:size.width-64,fontSize:12,lineHeight:17,gap:12,minFontSize:10,measureText:(text,size,weight)=>{measure.font=(weight==='bold'?'600 ':'')+size+'px system-ui, sans-serif';return measure.measureText(text).width;}}),legendHeight=legendLayout.height,footer=Math.round((legendHeight+(creditLines+warningLines)*13+80)*ratio);if(width*(mapHeight+header+footer)>16000000)throw Error('This layout exceeds 16 million pixels. Use standard resolution, fewer visible layers or a smaller window.');
      const canvas=document.createElement('canvas');canvas.width=width;canvas.height=mapHeight+header+footer;const ctx=canvas.getContext('2d');if(!ctx)throw Error('Canvas rendering is unavailable.');ctx.fillStyle='#fff';ctx.fillRect(0,0,canvas.width,canvas.height);ctx.save();ctx.scale(ratio,ratio);
      const logicalWidth=width/ratio,logicalHeight=mapHeight/ratio;ctx.fillStyle='#203d32';ctx.font='600 25px system-ui, sans-serif';ctx.fillText(metadata.title,32,39,logicalWidth-64);if(metadata.subtitle){ctx.font='13px system-ui, sans-serif';ctx.fillStyle='#63736a';ctx.fillText(metadata.subtitle,32,65,logicalWidth-64);}ctx.restore();
      const probe=document.createElement('canvas');probe.width=4;probe.height=4;const pc=probe.getContext('2d');try{pc.drawImage(map.getCanvas(),0,0,4,4);const pixels=pc.getImageData(0,0,4,4).data;if(!pixels.some((v,i)=>i%4===3&&v>0))throw Error('The map canvas is empty. Wait for it to render and retry.');}catch(e){if(e.name==='SecurityError')throw Error('A source blocked image export. Use CORS-enabled sources or hide that layer.');throw e;}
      ctx.drawImage(map.getCanvas(),0,header,width,mapHeight);
      const rawCanvas=document.createElement('canvas');rawCanvas.width=width;rawCanvas.height=mapHeight;rawCanvas.getContext('2d').drawImage(map.getCanvas(),0,0,width,mapHeight);
      ctx.save();ctx.scale(ratio,ratio);const mapY=header/ratio;
      if(options.north!==false){const x=logicalWidth-43,y=mapY+46;ctx.fillStyle='#fffffff2';ctx.fillRect(x-20,y-28,40,65);ctx.save();ctx.translate(x,y);ctx.rotate(-map.getBearing()*Math.PI/180);ctx.fillStyle='#244b3a';ctx.beginPath();ctx.moveTo(0,-18);ctx.lineTo(-7,7);ctx.lineTo(0,3);ctx.lineTo(7,7);ctx.closePath();ctx.fill();ctx.restore();ctx.fillStyle='#244b3a';ctx.font='600 12px system-ui, sans-serif';ctx.fillText('N',x-4,y+25);}
      if(options.scale!==false)scaleBar(ctx,map,34,mapY+logicalHeight-28,size.width,size.height,1);
      const footerY=mapY+logicalHeight;ctx.fillStyle='#fff';ctx.fillRect(0,footerY,logicalWidth,footer/ratio);ctx.strokeStyle='#dce3dd';ctx.beginPath();ctx.moveTo(0,footerY);ctx.lineTo(logicalWidth,footerY);ctx.stroke();let y=footerY+24;
      PortalLegend.paintCanvas(ctx,legendLayout,32,y);
      y+=legendHeight+4;ctx.fillStyle='#617568';ctx.font='10px system-ui, sans-serif';y+=drawText(ctx,credits,32,y,logicalWidth-64,13);y+=9;ctx.fillText(new Date(metadata.createdAt).toLocaleDateString('en-US',{year:'numeric',month:'short',day:'numeric',timeZone:'UTC'})+($('#map-place-name')?.textContent?' · '+$('#map-place-name').textContent:''),32,y,logicalWidth-64);y+=18;ctx.fillStyle='#88432c';for(const warning of warnings)y+=drawText(ctx,warning,32,y,logicalWidth-64,13);ctx.restore();
      metadata.legend={version:1,included:options.legend!==false,encoding:'The same frozen layer style descriptions drive map, PNG and paper keys. Height ramps are continuous; category keys contain no counts.'};
      const captureSignature=authoringSignature();let blob;try{blob=await new Promise((resolve,reject)=>canvas.toBlob(b=>b?resolve(b):reject(Error('PNG encoding failed.')),'image/png'));}catch(e){throw Error('A source blocked image export. Use CORS-enabled sources, hide the blocked layer, and retry.');}
      if(!blob?.size)throw Error('The image is empty.');const rawMapBlob=await new Promise((resolve,reject)=>rawCanvas.toBlob(b=>b?resolve(b):reject(Error('The map image could not be prepared.')),'image/png'));return {blob,rawMapBlob,metadata,width:canvas.width,height:canvas.height,captureSignature};
    }finally{map.setPixelRatio(oldRatio);map.triggerRepaint();}
  }
  function mapOptions(){return {title:$('#composer-title').value.trim()||'US Buildings',subtitle:$('#composer-subtitle').value.trim(),ratio:Number($('#composer-resolution').value),legend:$('#composer-legend').checked,scale:$('#composer-scale').checked,north:$('#composer-north').checked,allowPartial:$('#composer-partial').checked};}
  function paperOptions(){return {paper:$('#composer-paper').value,orientation:$('#composer-orientation').value,margin:Number($('#composer-margin').value)};}
  function pageSummary(){const p=papers[$('#composer-paper').value],o=$('#composer-orientation').value;$('#composer-page-summary').textContent=p.label+' · '+o+' · '+$('#composer-margin').value+' mm margins';}
  function outputBusy(value){busy=value;for(const el of document.querySelectorAll('#composer-map-form input,#composer-map-form select,#composer-map-form textarea,[data-composer-view]'))el.disabled=value;for(const id of ['composer-preview-button','composer-update-preview','composer-download-png','composer-download-pdf','composer-print','composer-save-png-local'])if($('#'+id))$('#'+id).disabled=value||(id==='composer-save-png-local'&&!globalThis.PortalLocalFiles?.status().connected);}
  async function refreshMap(){
    lastMap=await createMap(mapOptions());previewStale=lastMap.captureSignature!==authoringSignature();if(previewURL)URL.revokeObjectURL(previewURL);previewURL=URL.createObjectURL(lastMap.blob);$('#composer-preview-image').src=previewURL;$('#composer-preview').hidden=false;$('#composer-preview-caption').textContent=lastMap.width+' × '+lastMap.height+' pixels'+(lastMap.metadata.capture.partial?' · some data unavailable':'');updatePreviewState();return lastMap;
  }
  async function mapAction(kind){
    if(busy)return;const outputProjectId=globalThis.PortalProjects?.current?.id||null;outputBusy(true);const message=$('#composer-map-message');message.className='composer-message';message.textContent=kind==='pdf'?'Preparing PDF…':'Preparing your map…';
    try{const result=await refreshMap();if(kind==='png')save(slug(result.metadata.title)+'.png',result.blob);else if(kind==='local-png'){await PortalLocalFiles.writeResult(slug(result.metadata.title)+'.png',result.blob);}else if(kind==='pdf'){const pdf=await createPDF(result,paperOptions());lastMap.metadata.pdf=pdf.page;save(slug(result.metadata.title)+'.pdf',pdf.blob);}message.textContent=kind==='local-png'?'PNG saved to Results folder.':kind==='preview'?'Preview ready.':kind==='pdf'?'PDF downloaded.':'PNG downloaded.';if(kind==='preview')setEditorView('preview');document.dispatchEvent(new CustomEvent('portal-map-output-created',{detail:{action:kind,format:kind==='pdf'?'PDF':'PNG',projectId:outputProjectId}}));}catch(err){message.textContent=err.message;message.classList.add('composer-error');}finally{outputBusy(false);}
  }
  function ensureDialog(){
    let dialog=$('#map-composer-dialog');if(dialog)return dialog;
    dialog=document.createElement('dialog');dialog.id='map-composer-dialog';dialog.className='workspace-dialog composer-dialog';dialog.setAttribute('aria-labelledby','map-composer-title');
    dialog.innerHTML=`<header class="composer-heading"><div><span class="composer-kicker" data-i18n>MAP DESIGN</span><h2 id="map-composer-title" data-i18n-system>Create map</h2></div><div class="composer-window-actions"><button type="button" data-composer-minimize aria-label="Minimize map designer" title="Minimize map designer" data-i18n-aria-label data-i18n-title>−</button><button type="button" data-close-composer aria-label="Close" data-i18n-aria-label>×</button></div></header>
    <nav class="composer-tabs" aria-label="Export" data-i18n-aria-label><button data-composer-tab="map" aria-pressed="true" data-i18n>Map</button><button data-composer-tab="download" aria-pressed="false" data-i18n>Data</button></nav>
    <section data-composer-panel="map" class="composer-content"><div class="composer-editor-switch" role="group" aria-label="Map design view" data-i18n-aria-label><button type="button" data-composer-view="design" aria-pressed="true" data-i18n>Design</button><button type="button" data-composer-view="preview" aria-pressed="false" data-i18n>Rendered preview</button></div><div id="composer-design"><p class="composer-authoring-hint" data-i18n>Pan, zoom and style the map beside this editor. Your current view becomes the map frame.</p><div class="composer-live-guide"><div class="composer-live-heading"><strong data-i18n>Live layout guide</strong><small data-i18n>Draft · not the final export</small></div><div id="composer-live-paper"><h3 id="composer-live-title"></h3><p id="composer-live-subtitle"></p><div class="composer-live-image"><canvas id="composer-live-map" aria-label="Live copy of the current map" data-i18n-aria-label></canvas><p id="composer-live-unavailable" hidden data-i18n>Live thumbnail unavailable. The map remains interactive.</p><span id="composer-live-north" aria-label="North arrow" data-i18n-aria-label><i>▲</i>N</span><span id="composer-live-scale"><span></span><i></i></span></div><div id="composer-live-legend"></div><small class="composer-live-credits" data-i18n>Complete source credits are retained in the export.</small></div><p class="composer-note" data-i18n>Generate a rendered preview to check exact output. The live guide does not download data.</p></div><form id="composer-map-form" class="composer-form"><p class="composer-scope-note" data-i18n>Map output uses the visible layers and map frame. It does not load or select analytical building records.</p><label><span data-i18n>Map frame</span><select id="composer-frame"><option value="current" data-i18n>Current visible map frame</option><option value="area" data-i18n>Frame saved study area</option><option value="workset" data-i18n>Frame analysis workset extent</option></select></label><p id="composer-frame-info" class="composer-note" data-i18n-system></p><label data-i18n>Title<input id="composer-title" maxlength="120" value="US Buildings"></label><label data-i18n>Subtitle <span class="composer-optional" data-i18n>optional</span><input id="composer-subtitle" maxlength="200" placeholder="Place, date or subject" data-i18n-placeholder></label>
    <div class="composer-row"><label data-i18n>Paper<select id="composer-paper"><option value="letter">US Letter · 8.5 × 11 in</option><option value="a4">A4</option><option value="a3">A3</option></select></label><label data-i18n>Orientation<select id="composer-orientation"><option value="landscape" data-i18n>Landscape</option><option value="portrait" data-i18n>Portrait</option></select></label></div>
    <details class="composer-options"><summary data-i18n>Appearance</summary><div class="composer-row"><label data-i18n>Image quality<select id="composer-resolution"><option value="1" data-i18n>Standard</option><option value="2" data-i18n>High · 2×</option></select></label><label data-i18n>Paper margins<select id="composer-margin"><option value="6" data-i18n>Narrow · 6 mm</option><option value="12" selected data-i18n>Standard · 12 mm</option><option value="20" data-i18n>Wide · 20 mm</option></select></label></div><div class="composer-checks"><label><input type="checkbox" id="composer-legend" checked data-i18n> Legend</label><label><input type="checkbox" id="composer-scale" checked data-i18n> Scale bar</label><label><input type="checkbox" id="composer-north" checked data-i18n> North arrow</label></div></details>
    <p class="composer-note" id="composer-page-summary" data-i18n-system></p><p class="composer-note" data-i18n>PNG keeps the current view. PDF uses readable paper text and includes complete source credits.</p>

    <details class="composer-options"><summary data-i18n>More options</summary><label class="composer-checkbox"><input type="checkbox" id="composer-partial" data-i18n> Save even if some layers are unavailable</label><div class="composer-actions"><button type="button" id="composer-print" data-i18n>Print</button><button type="button" id="composer-map-metadata" disabled data-i18n>Data details</button></div></details></form></div><div id="composer-proof" hidden><p id="composer-preview-state" class="composer-note" role="status" data-i18n-system></p><p id="composer-preview-empty" class="composer-preview-empty" data-i18n>No rendered preview yet. Generate one after adjusting the map and layout.</p><figure id="composer-preview" hidden><img alt="Your map" id="composer-preview-image" aria-label="Rendered map preview" data-i18n-aria-label><figcaption id="composer-preview-caption" data-i18n-system></figcaption></figure><div class="composer-actions"><button type="button" id="composer-update-preview" data-i18n>Update preview</button><button type="button" data-composer-back-design data-i18n>Back to design</button></div></div><p id="composer-map-message" class="composer-message" role="status" aria-live="polite" data-i18n-system></p><div class="composer-actions composer-export-actions"><button class="composer-primary" type="button" id="composer-download-pdf" data-i18n>Download PDF</button><button type="button" id="composer-download-png" data-i18n>Download PNG</button><button type="button" id="composer-save-png-local" data-i18n>Save PNG to Results</button><button type="submit" form="composer-map-form" id="composer-preview-button" data-i18n>Generate preview</button></div></section>
    <section data-composer-panel="download" class="composer-content" hidden><form id="composer-data-form" class="composer-form"><label data-i18n>Dataset<select id="composer-data-layer"></select></label><div id="composer-source-description" class="composer-scope"></div><label data-i18n>Input records<select id="composer-data-scope"><option value="layer" data-i18n>All workset records</option><option value="selection" data-i18n>Selected workset records</option><option value="area" data-i18n>Workset records in saved study area</option></select></label><label data-i18n>File type<select id="composer-data-format"><option value="geojson">GeoJSON</option><option value="csv" data-i18n>CSV table with geometry</option><option value="projected" data-i18n>JSON in another coordinate system</option></select></label><label id="composer-data-crs-field" data-i18n>Coordinates<select id="composer-data-crs"><option value="EPSG:4326">Longitude / latitude</option><option value="workspace" data-i18n>Use map settings</option><option value="EPSG:3857">Web Mercator · metres</option></select></label><p class="composer-note" data-i18n>Data export uses the same explicit record scope as statistics and geoprocessing. Map movement and display filters do not change it.</p><div id="composer-input-review" class="input-scope-review" aria-live="polite"></div><button type="button" data-composer-manage data-i18n>Manage data &amp; scope</button><div class="composer-actions"><button class="composer-primary" type="submit" id="composer-download-data" data-i18n>Download data</button><button class="composer-primary" type="submit" id="composer-save-local" data-i18n>Save data to Results</button><button type="button" id="composer-data-metadata" disabled data-i18n>Data details</button><button type="button" id="composer-original-file" hidden data-i18n>Original file</button><a id="composer-original-link" target="_blank" rel="noopener" hidden data-i18n>Original source ↗</a></div></form><p id="composer-data-message" class="composer-message" role="status" aria-live="polite" data-i18n-system></p></section>`;
    document.body.append(dialog);dialog.querySelector('[data-close-composer]').onclick=close;dialog.querySelector('[data-composer-minimize]').onclick=minimize;dialog.addEventListener('close',()=>{if(dialog.open)return;dataController?.abort();document.body.classList.remove('composer-authoring');dialog.classList.remove('is-authoring');activeMode=null;updateDockMetrics();document.dispatchEvent(new CustomEvent('portal-composer-visibility',{detail:{open:false,minimized}}));});dialog.querySelectorAll('[data-composer-tab]').forEach(b=>b.onclick=()=>tab(b.dataset.composerTab));
    dialog.querySelectorAll('[data-composer-view]').forEach(b=>b.onclick=()=>setEditorView(b.dataset.composerView));dialog.querySelector('[data-composer-back-design]').onclick=()=>setEditorView('design');$('#composer-update-preview').onclick=()=>mapAction('preview');dialog.addEventListener('keydown',e=>{if(e.key==='Escape'&&activeMode==='map'){e.preventDefault();close();}});
    for(const event of ['input','change'])$('#composer-map-form').addEventListener(event,()=>{markPreviewStale();scheduleGuide();document.dispatchEvent(new CustomEvent('portal-presentation-changed'));});
    $('#composer-map-form').onsubmit=e=>{e.preventDefault();mapAction('preview');};$('#composer-download-png').onclick=()=>mapAction('png');$('#composer-save-png-local').onclick=()=>mapAction('local-png');$('#composer-download-pdf').onclick=()=>mapAction('pdf');
    for(const id of ['composer-paper','composer-orientation','composer-margin'])$('#'+id).onchange=pageSummary;pageSummary();
    $('#composer-map-metadata').onclick=()=>{if(lastMap)save(slug(lastMap.metadata.title)+'.map.json',JSON.stringify(lastMap.metadata,null,2),'application/json');};
    $('#composer-print').onclick=async()=>{if(busy)return;const outputProjectId=globalThis.PortalProjects?.current?.id||null;const win=window.open('','_blank');if(!win){$('#composer-map-message').textContent='Allow a print window for this site, then try again.';return;}win.document.write('<p style="font:14px system-ui;padding:30px" data-i18n>Preparing your map…</p>');outputBusy(true);try{const result=await refreshMap(),pdf=await createPDF(result,paperOptions()),url=URL.createObjectURL(pdf.blob);lastMap.metadata.pdf=pdf.page;win.location.replace(url);setTimeout(()=>URL.revokeObjectURL(url),120000);document.dispatchEvent(new CustomEvent('portal-map-output-created',{detail:{action:'print',format:'PDF',projectId:outputProjectId}}));}catch(err){win.close();$('#composer-map-message').textContent=err.message;}finally{outputBusy(false);}};
    $('#composer-original-file').onclick=()=>{const l=PortalLayers.layers.get($('#composer-data-layer').value),file=l?.cfg.originalFile;if(file)save(file.name||'source-data',file,file.type);};
    $('#composer-data-layer').onchange=()=>{$('#composer-data-scope').value=PortalDataWorkspace.defaultMode(PortalLayers.layers.get($('#composer-data-layer').value))==='selection'?'selection':'layer';dataController?.abort();lastExport=null;$('#composer-data-metadata').disabled=true;updateData();};$('#composer-data-scope').onchange=updateData;dialog.querySelector('[data-composer-manage]').onclick=()=>{const l=PortalLayers.layers.get($('#composer-data-layer').value);dialog.close();PortalDataWorkspace.open({layer:l});};$('#composer-frame').onchange=()=>{try{const frame=frameSpec($('#composer-frame').value);if(frame)portal.map.fitBounds(frame.bounds,{padding:45,maxZoom:18,duration:0});$('#composer-frame-info').textContent='Only the map frame changed. Analytical input records remain unchanged.';clearPreview();}catch(e){$('#composer-frame-info').textContent=e.message;}};$('#composer-data-format').onchange=()=>{const geo=$('#composer-data-format').value==='geojson';$('#composer-data-crs-field').hidden=geo;$('#composer-data-crs').value=geo?WGS84:'workspace';};
    $('#composer-data-form').onsubmit=async e=>{
      e.preventDefault();if(dataController)return;const toFolder=e.submitter?.id==='composer-save-local';const l=PortalLayers.layers.get($('#composer-data-layer').value);if(!l)return;
      const own=new AbortController(),scope=$('#composer-data-scope').value,format=$('#composer-data-format').value,crs=format==='geojson'?WGS84:$('#composer-data-crs').value==='workspace'?PortalCRS.get():$('#composer-data-crs').value,name=l.cfg.name,sourceData=l.data,areaData=scope==='area'?PortalDataWorkspace.area()?.data:null,projectId=globalThis.PortalProjects?.current?.id||null;dataController=own;
      for(const id of ['composer-download-data','composer-save-local','composer-data-layer','composer-data-scope','composer-data-format','composer-data-crs'])$('#'+id).disabled=true;
      $('#composer-data-message').className='composer-message';$('#composer-data-message').textContent=globalThis.PortalAnalysisData?.capabilities(l).kind==='on-demand'?'Loading original buildings for this area…':'Preparing data…';
      try{
        if(raster(l))throw Error('Choose Original file below, or open the original source to download raster data.');if(!globalThis.PortalAnalysisData)throw Error('The data tools are still loading.');
        const snapshot=await PortalDataWorkspace.capture(l,{mode:scope,signal:own.signal});
        if(own.signal.aborted||PortalLayers.layers.get(l.id)!==l)return;
        lastExport=prepareExport(snapshot,{name,format,crs});if(toFolder)await PortalLocalFiles.writeResult(lastExport.name,new Blob([lastExport.body],{type:lastExport.mime}));else save(lastExport.name,lastExport.body,lastExport.mime);$('#composer-data-metadata').disabled=false;$('#composer-data-message').textContent=(toFolder?'Saved to Results folder · ':'Downloaded ')+snapshot.features.length.toLocaleString()+' records. '+(snapshot.provenance.limited?'Some buildings in this area were unavailable. ':'')+'Data details include the area, date and source.';document.dispatchEvent(new CustomEvent('portal-workflow-output',{detail:{kind:'data',phase:toFolder?'saved':'downloaded',projectId,layerId:l.id,mode:PortalDataWorkspace.normalize(scope),format,sourceData,areaData,inputContract:snapshot.provenance.inputContract,records:snapshot.features.length}}));
      }catch(err){$('#composer-data-message').textContent=err.name==='AbortError'?'Download cancelled.':err.message;$('#composer-data-message').classList.toggle('composer-error',err.name!=='AbortError');}
      finally{if(dataController===own){dataController=null;$('#composer-data-layer').disabled=false;updateData();}}
    };
    $('#composer-data-metadata').onclick=()=>{if(lastExport)save(lastExport.name+'.metadata.json',JSON.stringify(lastExport.metadata,null,2),'application/json');};return dialog;
  }
  let inputReviewRevision=0;
  function updateData(){
    const l=globalThis.PortalLayers?.layers.get($('#composer-data-layer').value),D=globalThis.PortalDataWorkspace,note=$('#composer-source-description'),a=$('#composer-original-link'),original=$('#composer-original-file');original.hidden=!l?.cfg.originalFile;
    const allowed=D?.ready(l);note.textContent=l?l.cfg.name+' · '+PortalLayerPurpose.format(l)+' · '+(allowed?D.coverage(l):'Create a fixed analysis workset before exporting records.'):'Create a fixed analysis workset in Data & scope first.';
    $('#composer-download-data').disabled=!allowed||!!dataController;$('#composer-save-local').disabled=!allowed||!!dataController||!globalThis.PortalLocalFiles?.status().connected;for(const id of ['composer-data-scope','composer-data-format','composer-data-crs'])$('#'+id).disabled=!allowed||!!dataController;
    const href=l&&(l.cfg.downloadUrl||l.cfg.sourceUrl||l.cfg.page||l.cfg.url);a.hidden=!href||!/^https:\/\//i.test(href)||/[{}]/.test(href);if(!a.hidden)a.href=href;
    const revision=++inputReviewRevision,el=$('#composer-input-review');if(!allowed){el.textContent='Create a fixed analysis workset in Data & scope first.';return;}
    D.records(l,$('#composer-data-scope').value).then(fs=>{if(revision===inputReviewRevision)el.textContent=PortalI18n.t(D.recordLabel($('#composer-data-scope').value))+' · '+fs.length.toLocaleString('en-US')+' '+PortalI18n.t('input records')+'\n'+PortalI18n.t(D.coverage(l));}).catch(e=>{if(revision===inputReviewRevision)el.textContent=e.message;});
  }
  function presentMode(name){
    const dialog=ensureDialog();minimized=false;if($('#composer-resume'))$('#composer-resume').hidden=true;
    if(dialog.open&&activeMode!==name)dialog.close();activeMode=name;
    const authoring=name==='map';document.body.classList.toggle('composer-authoring',authoring);dialog.classList.toggle('is-authoring',authoring);dialog.querySelector('[data-composer-minimize]').hidden=!authoring;
    if(!dialog.open){if(authoring)dialog.show();else dialog.showModal();}
    if(authoring){bindAuthoring();updateDockMetrics();setEditorView(editorView);}else updateDockMetrics();
    document.dispatchEvent(new CustomEvent('portal-composer-visibility',{detail:{open:true,mode:name,minimized:false}}));
  }
  function tab(name){const dialog=ensureDialog();name=name==='download'?'download':'map';if(name!=='download')dataController?.abort();dialog.querySelectorAll('[data-composer-tab]').forEach(b=>b.setAttribute('aria-pressed',String(b.dataset.composerTab===name)));dialog.querySelectorAll('[data-composer-panel]').forEach(p=>p.hidden=p.dataset.composerPanel!==name);$('#map-composer-title').textContent=name==='download'?'Download data':'Create map';if(name==='download'){const active=globalThis.PortalLayers?.active?.id,old=$('#composer-data-layer').value;$('#composer-data-layer').innerHTML=Array.from(globalThis.PortalLayers?.layers?.values()||[]).map(l=>'<option value="'+esc(l.id)+'">'+esc(l.cfg.name)+'</option>').join('');$('#composer-data-layer').value=PortalLayers.layers.has(active)?active:old;const chosen=PortalLayers.layers.get($('#composer-data-layer').value);$('#composer-data-scope').value=PortalDataWorkspace.defaultMode(chosen)==='selection'?'selection':'layer';updateData();$('#composer-data-format').onchange();}presentMode(name);}
  function open(name='map',options={}){if(name==='settings'){PortalSettings.open();return;}const existed=!!$('#composer-map-form');ensureDialog();if(!existed)applyProjectOptions(projectLayout);tab(name==='download'?'download':'map');if(name==='download'&&options.layerId&&PortalLayers.layers.has(options.layerId)){$('#composer-data-layer').value=options.layerId;if(options.scope){const mode=PortalDataWorkspace.normalize(options.scope);if(!['all','selection','area'].includes(mode))throw Error('The map view is a display extent. Choose an area and load its records for analysis.');$('#composer-data-scope').value=mode==='all'?'layer':mode;}updateData();}$('#composer-save-png-local').disabled=!globalThis.PortalLocalFiles?.status().connected;if(name!=='download'){$('#composer-frame').value='current';$('#composer-frame-info').textContent='Map output uses the visible layers and map frame. It does not load or select analytical building records.';}guideChanged();}
  globalThis.PortalComposer={projectOptions,applyProjectOptions,clearPreview,open,close,minimize,createMap,createPDF,makePDFBytes,pageLayout,prepareExport,wkt,csvCell:cell,sources,camera,frameSpec,authoringSignature,get isOpen(){return Boolean($('#map-composer-dialog')?.open);},get mode(){return activeMode;},get previewStale(){return previewStale;}};
})();
