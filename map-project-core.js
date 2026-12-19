/* Portable map files contain original records, source connections and model files. */
(function(root){
  'use strict';
  const limits=Object.freeze({file:80*1024*1024,attachments:48*1024*1024,asset:32*1024*1024,layers:24,models:3,bookmarks:200});
  const fail=s=>{throw Error(s);},object=v=>v&&typeof v==='object'&&!Array.isArray(v);
  const string=(v,max=1000)=>typeof v==='string'&&v.length<=max;
  function mapBookmarks(items){
    const between=(n,min,max)=>Number.isFinite(n)&&n>=min&&n<=max;
    const names=new Set();
    if(!Array.isArray(items)||items.length>limits.bookmarks)fail('The saved Project bookmarks are invalid.');
    for(const b of items){
      if(!object(b)||Object.keys(b).some(k=>!['name','center','zoom','pitch','bearing','view3d'].includes(k))||
        !string(b.name,120)||!b.name.trim()||b.name!==b.name.trim()||names.has(b.name.toLowerCase())||
        !Array.isArray(b.center)||b.center.length!==2||!between(b.center[0],-180,180)||!between(b.center[1],-85.05113,85.05113)||
        !between(b.zoom,2,20)||!between(b.pitch,0,60)||!between(b.bearing,-180,180)||typeof b.view3d!=='boolean')fail('The saved Project bookmarks are invalid.');
      names.add(b.name.toLowerCase());
    }
  }
  function https(v){let u;try{u=new URL(v);}catch(e){fail('A saved source has an invalid web address.');}if(u.protocol!=='https:'||u.username||u.password)fail('Saved sources need public HTTPS addresses without credentials.');return u.href;}
  // Only data fields may cross from a saved map into the renderer.
  const symbolRanges={fill:[0,1],width:[0,12],radius:[1,20],ring:[0,8],contrast:[-0.9,0.9],saturation:[-1,1]};
  function validSymbols(value){
    return object(value)&&Object.entries(value).every(([key,v])=>{
      if(key==='outline'||key==='ringColor')return typeof v==='string'&&/^#[a-f0-9]{6}$/i.test(v);
      if(key==='dash')return ['solid','dash','dot'].includes(v);
      return Object.hasOwn(symbolRanges,key)&&Number.isFinite(v)&&v>=symbolRanges[key][0]&&v<=symbolRanges[key][1];
    });
  }
  function style(v){
    if(!object(v)||!/^#[a-f0-9]{6}$/i.test(v.color)||!Number.isFinite(v.opacity)||v.opacity<0||v.opacity>1||typeof v.visible!=='boolean'||!['uniform','source','height','change','metric'].includes(v.colorMode)||!string(v.sourceFilter,500)||!Number.isFinite(v.minArea)||v.minArea<0||v.minArea>1e12||!(v.heightField===null||string(v.heightField,200)))fail('A saved layer has invalid display settings.');
    if(v.symbology!==undefined&&v.symbology!==null&&!validSymbols(v.symbology))fail('A saved layer has invalid display settings.');
    if(v.colorField!==undefined&&v.colorField!==null&&(!string(v.colorField,500)||!v.colorField)||v.colorUnit!==undefined&&!string(v.colorUnit,60))fail('A saved layer has invalid display settings.');
    if(v.colorStops!==undefined&&v.colorStops!==null&&(!Array.isArray(v.colorStops)||v.colorStops.length<2||v.colorStops.length>7||!v.colorStops.every((s,i)=>object(s)&&Number.isFinite(s.value)&&/^#[a-f0-9]{6}$/i.test(s.color)&&(!i||s.value>v.colorStops[i-1].value))||!Number.isFinite(v.colorStops.at(-1).value-v.colorStops[0].value)))fail('A saved layer has invalid display settings.');
    if(v.colorMode==='metric'&&(!v.colorField||!Array.isArray(v.colorStops)))fail('A saved layer has invalid display settings.');
  }
  const basemapIDs=['light','streets','satellite','naip','worldview','dark','topo','terrain','usgs-ortho','usgs-relief','nasa-night-2016','blank','custom'];
  const interfacePanels=['sidebar','attributes','properties','legend','search','navigation','viewMode','scope','dataWorkspace','draw','measure','selection','nativeResults','placeShortcuts','neighborhood','modelCaption','location','welcome','statusbar','mapHints'];
  function interfaceState(v){
    if(!object(v)||Object.keys(v).some(k=>!['version','density','sidebarWidth','sidebarTab','panels'].includes(k))||v.version!==1||!['comfortable','compact'].includes(v.density)||!['narrow','normal','wide'].includes(v.sidebarWidth)||(v.sidebarTab!==undefined&&!['layers','models','catalog'].includes(v.sidebarTab))||!object(v.panels)||Object.keys(v.panels).some(k=>!interfacePanels.includes(k)||!['auto','show','hide'].includes(v.panels[k])))fail('The saved interface layout is invalid.');
    return v;
  }
  function customBasemap(v){
    const common=['version','type','name','attribution'];
    if(!object(v)||v.version!==1||!['xyz','image'].includes(v.type)||!string(v.name,120)||!v.name.trim()||!string(v.attribution,4000))fail('The saved custom basemap is invalid.');
    const allowed=common.concat(v.type==='xyz'?['url','tileSize','minzoom','maxzoom','scheme']:['coordinates','asset']);
    if(Object.keys(v).some(k=>!allowed.includes(k)))fail('The saved custom basemap is invalid.');
    if(v.type==='xyz'){
      if(!string(v.url,4000)||!v.url.includes('{z}')||!v.url.includes('{x}')||!v.url.includes('{y}')||!Number.isInteger(v.minzoom)||!Number.isInteger(v.maxzoom)||v.minzoom<0||v.maxzoom>22||v.minzoom>v.maxzoom||![256,512].includes(v.tileSize)||!['xyz','tms'].includes(v.scheme))fail('The saved basemap tile connection is invalid.');
      if(v.url!==v.url.trim()||/\s/.test(v.url)||/[{}]/.test(v.url.replace(/\{[zxy]\}/g,'')))fail('The saved basemap tile connection is invalid.');const address=new URL(https(v.url.replace(/\{[zxy]\}/g,'0')));if(address.hash)fail('The saved basemap tile connection is invalid.');
    }else{
      const c=v.coordinates;
      if(!/^file-\d+$/.test(v.asset||'')||!Array.isArray(c)||c.length!==4||!c.every(p=>Array.isArray(p)&&p.length===2&&p.every(Number.isFinite)&&Math.abs(p[0])<=180&&Math.abs(p[1])<=85.05113)||c[0][0]!==c[3][0]||c[1][0]!==c[2][0]||c[0][1]!==c[1][1]||c[2][1]!==c[3][1]||c[0][0]>=c[1][0]||c[2][1]>=c[0][1])fail('The saved basemap image has invalid bounds or no original file.');
    }
    return v;
  }
  function releaseRef(v){
    if(!object(v)||Object.keys(v).some(k=>!['version','sourceId','policy','releaseId','manifestSha256','displaySha256','snapshotUrl','displayManifestUrl'].includes(k))||v.version!==1||v.sourceId!=='usbf-live'||!['latest','pinned'].includes(v.policy))fail('The data release reference is invalid.');
    if(v.policy==='pinned'&&(!/^[a-zA-Z0-9._-]{1,150}$/.test(v.releaseId||'')||!/^[a-f0-9]{64}$/.test(v.manifestSha256||'')||!/^[a-f0-9]{64}$/.test(v.displaySha256||'')))fail('The pinned data release is missing its identity or checksums.');
    for(const key of ['snapshotUrl','displayManifestUrl'])if(v[key]!==undefined)https(v[key]);return v;
  }
  function nativeSource(v){
    const allowed=['version','workspaceId','path','format','jobId','recordCount','release','sha256'];
    if(!object(v)||Object.keys(v).some(k=>!allowed.includes(k))||v.version!==1||!string(v.workspaceId,150)||!v.workspaceId||!string(v.path,500)||!/^Results\/[a-zA-Z0-9._/-]+$/.test(v.path)||v.path.split('/').some(p=>!p||p==='.'||p==='..')||v.format!=='GeoParquet'||!Number.isSafeInteger(v.recordCount)||v.recordCount<0||v.sha256!==undefined&&!/^[a-f0-9]{64}$/.test(v.sha256))fail('The saved native source reference is invalid.');return v;
  }
  function validateView(view){
    if(!object(view)||!Array.isArray(view.center)||view.center.length!==2||!view.center.every(Number.isFinite)||Math.abs(view.center[0])>180||Math.abs(view.center[1])>85.05113||!Number.isFinite(view.zoom)||view.zoom<2||view.zoom>22||!Number.isFinite(view.pitch)||view.pitch<0||view.pitch>60||!Number.isFinite(view.bearing)||Math.abs(view.bearing)>360||typeof view.view3d!=='boolean'||!basemapIDs.includes(view.basemap)||!string(view.crs,4000))fail('This map file has an invalid map position or coordinate system.');
  }
  function validateAtlas(atlas,keys,asset){
    if(!object(atlas)||atlas.version!==1||!Array.isArray(atlas.maps)||!atlas.maps.length||!Number.isInteger(atlas.active)||!atlas.maps[atlas.active])fail('The saved map tabs are invalid.');
    for(const m of atlas.maps){
      if(!object(m)||!string(m.name,100)||!m.name.trim()||!['explore','analysis','layout'].includes(m.kind)||!string(m.place,200)||!Array.isArray(m.layers)||m.layers.length>keys.size)fail('A project map is invalid.');
      validateView(m.view);layout(m.layout);
      if(m.view.basemap==='custom'){
        customBasemap(m.view.customBasemap);
        if(m.view.customBasemap.type==='image')asset(m.view.customBasemap.asset);
      }
      const seen=new Set();
      for(const entry of m.layers){
        if(!object(entry)||!keys.has(entry.key)||seen.has(entry.key))fail('A project map references missing or duplicate data.');
        style(entry.style);seen.add(entry.key);
      }
      if(m.active!==null&&!seen.has(m.active))fail('A project map has an invalid active layer.');
    }
  }
  function validate(p,options={}){
    if(!object(p)||p.format!=='USBF map'||![1,2].includes(p.version))fail('Choose a USBF map file saved by this website.');
    if(p.dataPolicy!==undefined&&!['latest','pinned'].includes(p.dataPolicy))fail('The project data policy is invalid.');
    if(p.projectInfo!==undefined){const i=p.projectInfo;if(!object(i)||!/^([a-f\d]{8}-[a-f\d]{4}-[a-f\d]{4}-[a-f\d]{4}-[a-f\d]{12})$/i.test(i.id)||!Number.isSafeInteger(i.revision)||i.revision<0||!string(i.createdAt,40)||!Number.isFinite(Date.parse(i.createdAt)))fail('The project identity or revision is invalid.');if(i.draft!==undefined&&typeof i.draft!=='boolean')fail('The project identity or revision is invalid.');if(i.origin!==undefined&&(!object(i.origin)||!string(i.origin.id,80)||!Number.isSafeInteger(i.origin.revision)||i.origin.revision<0))fail('The project source revision is invalid.');}
    if(p.presentation!==undefined){if(!object(p.presentation)||Object.keys(p.presentation).some(k=>!['legendVisible','layout','interface','guideState','outcomes','bookmarks','atlas'].includes(k))||typeof p.presentation.legendVisible!=='boolean')fail('The project map layout is invalid.');layout(p.presentation.layout);if(p.presentation.interface!==undefined)interfaceState(p.presentation.interface);if(p.presentation.bookmarks!==undefined)mapBookmarks(p.presentation.bookmarks);}
    if(!string(p.name,120)||!string(p.place,200))fail('The project name or location is invalid.');
    validateView(p.view);
    if(p.view.basemap==='custom')customBasemap(p.view.customBasemap);else if(p.view.customBasemap!==undefined)fail('A custom basemap must be selected to store its connection.');
    if(!Array.isArray(p.layers)||p.layers.length>limits.layers||!Array.isArray(p.assets)||p.assets.length>60||!Array.isArray(p.models)||p.models.length>limits.models||!Array.isArray(p.order)||p.order.length>200)fail('This map file contains too many layers or files.');
    const assets=new Set(),keys=new Set();let bytes=0;
    for(const a of p.assets){
      if(!object(a)||!/^file-\d+$/.test(a.id)||assets.has(a.id)||!string(a.name,250)||!a.name||/[\0\\/]/.test(a.name)||!string(a.type,150)||!Number.isSafeInteger(a.bytes)||a.bytes<0||a.bytes>limits.asset||!string(a.sha256,64)||!/^[a-f0-9]{64}$/i.test(a.sha256)||typeof a.base64!=='string'||a.base64.length!==4*Math.ceil(a.bytes/3)||/[^A-Za-z0-9+/=]/.test(a.base64)||a.base64.indexOf('=')!==-1&&a.base64.indexOf('=')<a.base64.length-2||/=/.test(a.base64.slice(0,-2))||!/^[A-Za-z0-9+/]*={0,2}$/.test(a.base64.slice(-2)))fail('A file stored in this map is invalid or too large.');
      bytes+=a.bytes;if(bytes>limits.attachments)fail('The files stored in this map exceed 48 MB.');const padding=a.bytes%3===1?'==':a.bytes%3===2?'=':'';if(padding?a.base64.slice(-padding.length)!==padding||a.base64.slice(0,-padding.length).includes('='):a.base64.includes('='))fail('A stored file has invalid base64 padding.');assets.add(a.id);
    }
    const asset=id=>{if(id!==null&&id!==undefined&&!assets.has(id))fail('A saved layer is missing its original file.');};
    if(p.view.basemap==='custom'&&p.view.customBasemap.type==='image')asset(p.view.customBasemap.asset);
    for(const l of p.layers){
      if(!object(l)||!/^layer-\d+$/.test(l.key)||keys.has(l.key)||!string(l.name,120)||!l.name)fail('A saved layer is invalid.');keys.add(l.key);style(l.style);asset(l.asset);if(l.releaseRef!==undefined)releaseRef(l.releaseRef);if(l.meta?.releaseRef!==undefined)releaseRef(l.meta.releaseRef);if(l.meta?.nativeSource!==undefined)nativeSource(l.meta.nativeSource);if(l.meta!==undefined&&!object(l.meta))fail('A saved layer has invalid source details.');for(const k of ['page','sourceUrl'])if(l.meta?.[k])https(l.meta[k]);
      if(l.kind==='catalog'){if(!string(l.catalogId,120)||!l.catalogId)fail('A saved catalog source is invalid.');}
      else if(l.kind==='vector'){
        if(!object(l.data)||l.data.type!=='FeatureCollection'||!Array.isArray(l.data.features)||!l.data.features.length&&!(l.data.provenance?.geometryQuality==='bounded-native-preview'&&l.data.provenance.spatialEligible===false)||l.data.features.length>50000||!object(l.meta))fail('A saved vector layer is invalid.');options.validateVector?.(l.data);
        for(const k of ['page','sourceUrl'])if(l.meta[k])https(l.meta[k]);
      }else if(l.kind==='raster'){
        if(!object(l.import)||!['geotiff','image'].includes(l.import.type)||!l.asset&&!l.import.url)fail('A saved raster is missing its source.');if(l.import.url)https(l.import.url);if(l.import.readExtentWGS84!==undefined){const b=l.import.readExtentWGS84;if(!Array.isArray(b)||b.length!==4||!b.every(Number.isFinite)||b[0]>=b[2]||b[1]>=b[3]||Math.abs(b[0])>180||Math.abs(b[2])>180||Math.abs(b[1])>85.05113||Math.abs(b[3])>85.05113)fail('A saved raster has an invalid read area.');}
      }else if(l.kind==='image-preview'){
        if(!l.asset||!Array.isArray(l.coordinates)||l.coordinates.length!==4||!l.coordinates.every(c=>Array.isArray(c)&&c.length===2&&c.every(Number.isFinite)&&Math.abs(c[0])<=180&&Math.abs(c[1])<=85.05113))fail('A saved image preview has invalid map corners.');
      }else if(l.kind==='connection'){
        if(!object(l.connection)||!['pmtiles','raster-pmtiles','raster','vector'].includes(l.connection.type)||!l.asset&&!l.connection.url)fail('A saved connection is invalid.');if(l.connection.url)https(l.connection.url);if(l.connection.tilejson!==undefined&&(typeof l.connection.tilejson!=='boolean'||l.connection.type!=='vector'))fail('A saved connection is invalid.');if(l.connection.type==='vector'&&!string(l.connection.sourceLayer,200))fail('A vector tile source needs a layer name.');
      }else fail('This map uses a layer type that cannot be opened here.');
    }
    if(p.presentation?.atlas!==undefined)validateAtlas(p.presentation.atlas,keys,asset);
    if(p.presentation?.guideState!==undefined){if(!root.PortalTaskGuidesCore?.validate)fail('The task guide tools are still loading.');root.PortalTaskGuidesCore.validate(p.presentation.guideState,{layerKeys:keys});}
    if(p.presentation?.outcomes!==undefined){if(!root.PortalWorkspaceActivityCore?.validate)fail('The result tools are still loading.');root.PortalWorkspaceActivityCore.validate(p.presentation.outcomes,{layerKeys:keys});}
    for(const o of p.order)if(!Array.isArray(o)||o.length!==2||!keys.has(o[0])||!['fill','line','circle','fill-extrusion','raster','publication-grid'].includes(o[1])&&!/^annotation(?:-\d+)?$/.test(o[1]))fail('The saved layer order is invalid.');
    if(p.active!==null&&!keys.has(p.active))fail('The saved active layer is missing.');
    for(const m of p.models){if(!object(m)||!m.asset||!object(m.placement)||m.placement.geometryBaked===true||typeof m.visible!=='boolean')fail('A saved model is missing its original geometry or location.');asset(m.asset);options.validatePlacement?.(m.placement);}
    if(p.research!==null&&(!object(p.research)||!string(p.research.id,150)||!string(p.research.method,150)||typeof p.research.roofOnly!=='boolean'||typeof p.research.edges!=='boolean'||typeof p.research.visible!=='boolean'))fail('The saved research model is invalid.');
    return p;
  }
  function layout(v){
    if(!object(v)||Object.keys(v).some(k=>!['title','subtitle','paper','orientation','margin','resolution','legend','scale','north','partial'].includes(k))||!string(v.title,120)||!string(v.subtitle,200)||!['letter','a4','a3'].includes(v.paper)||!['landscape','portrait'].includes(v.orientation)||!['6','12','20'].includes(String(v.margin))||!['1','2'].includes(String(v.resolution))||!['legend','scale','north','partial'].every(k=>typeof v[k]==='boolean'))fail('The project map layout is invalid.');
    return v;
  }
  async function digest(bytes){return Array.from(new Uint8Array(await root.crypto.subtle.digest('SHA-256',bytes)),n=>n.toString(16).padStart(2,'0')).join('');}
  async function encodeAsset(file,id){
    if(file.size>limits.asset)fail(file.name+' is too large to include in a map. Connect it with a web link or save a smaller file.');
    const b=new Uint8Array(await file.arrayBuffer());let binary='';for(let i=0;i<b.length;i+=24576)binary+=String.fromCharCode(...b.subarray(i,i+24576));
    return {id,name:file.name||'source-data',type:file.type||'application/octet-stream',bytes:b.length,sha256:await digest(b),base64:root.btoa(binary)};
  }
  async function decodeAssets(p){
    const files=new Map();for(const a of p.assets){const text=root.atob(a.base64),bytes=Uint8Array.from(text,c=>c.charCodeAt(0));if(bytes.length!==a.bytes||await digest(bytes)!==a.sha256)fail(a.name+' does not match its saved contents. Choose an undamaged map file.');files.set(a.id,new root.File([bytes],a.name,{type:a.type}));}return files;
  }
  root.PortalProjectCore={limits,validate,layout,style,https,customBasemap,interfaceState,releaseRef,nativeSource,encodeAsset,decodeAssets,digest};
})(globalThis);
