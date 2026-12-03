/* Exact source-manifest snapshots and explicit latest/pinned connection policy. */
(function(root){
 'use strict';
 const clone=v=>JSON.parse(JSON.stringify(v)),object=v=>!!v&&typeof v==='object'&&!Array.isArray(v),hex=v=>typeof v==='string'&&/^[a-f0-9]{64}$/.test(v);
 const SITE='https://feng96.github.io/USBF_site/',PUBLIC='https://data.source.coop/opengeos/us-buildings/',sourceId='usbf-live',catalogURL='data/releases.json';
 const fail=text=>{throw Error(text);},cache=new Map(),spatialAssets=new Map();let catalogPromise;
 function validateRef(value){
  if(!object(value)||Object.keys(value).some(k=>!['version','sourceId','policy','releaseId','manifestSha256','displaySha256','snapshotUrl','displayManifestUrl'].includes(k))||value.version!==1||value.sourceId!==sourceId||!['latest','pinned'].includes(value.policy))fail('The data release reference is invalid.');
  if(value.policy==='pinned'&&(!/^[a-zA-Z0-9._-]{1,150}$/.test(value.releaseId||'')||!hex(value.manifestSha256)||!hex(value.displaySha256)))fail('The pinned data release is missing its identity or checksums.');
  return clone(value);
 }
 function coherent(raw,display,manifestHash){
  const r=display?.source_release;
  if(!raw||!display||display.source_manifest_sha256!==manifestHash||r?.name!==raw.release||r.updated!==raw.updated_utc||r.buildings!==raw.buildings||r.tiles!==raw.tiles||display.input_buildings!==raw.buildings||display.partial_display===true||display.benchmark===true)fail('The display map and original records do not belong to the same data release.');
  return true;
 }
 function bounds(value){if(!Array.isArray(value)||value.length!==4||!value.every(Number.isFinite)||value[0]>=value[2]||value[1]>=value[3]||Math.abs(value[0])>180||Math.abs(value[2])>180||Math.abs(value[1])>90||Math.abs(value[3])>90)fail('Choose a valid data loading boundary.');return value;}
 const intersects=(a,b)=>a[0]<=b[2]&&a[2]>=b[0]&&a[1]<=b[3]&&a[3]>=b[1];
 async function digest(bytes){return Array.from(new Uint8Array(await root.crypto.subtle.digest('SHA-256',bytes)),v=>v.toString(16).padStart(2,'0')).join('');}
 function publicURL(value){const url=new URL(value,root.document?.baseURI||'https://feng96.github.io/USBF_site/');if(url.protocol!=='https:'&&url.origin!==new URL(root.document?.baseURI||'https://feng96.github.io').origin||url.username||url.password)fail('Release dependencies need public addresses without credentials.');return url.href;}
 async function read(url,{signal,hash,text=false}={}){const timeout=AbortSignal.timeout(30000),response=await root.fetch(publicURL(url),{credentials:'omit',cache:'no-cache',signal:signal?AbortSignal.any([signal,timeout]):timeout});if(!response.ok)fail('A required data release dependency is unavailable (HTTP '+response.status+').');const bytes=await response.arrayBuffer();if(bytes.byteLength>20*1024*1024)fail('The release manifest is too large.');const sha256=await digest(bytes);if(hash&&sha256!==hash)fail('A pinned data release dependency changed. The current map was kept.');const content=new TextDecoder().decode(bytes);return {value:text?content:JSON.parse(content),sha256};}
 async function registry(){if(!catalogPromise)catalogPromise=read(catalogURL).then(({value})=>{if(value.schema!==1||!Array.isArray(value.releases)||value.releases.length>1000)fail('The data release catalog is invalid.');return value;}).catch(error=>{catalogPromise=null;throw error;});return catalogPromise;}
 async function catalog(){return (await registry()).releases;}
 async function latestIndexedOriginal(){
  const data=await registry();
  const indexes=(Array.isArray(data.analysisIndexes)?data.analysisIndexes:[]).filter(index=>index&&(!index.sourceId||index.sourceId===sourceId)&&hex(index.sourceManifestSha256));
  const releases=data.releases.filter(entry=>entry.sourceId===sourceId&&entry.original?.geometryIndex&&hex(entry.original.sha256)).map(entry=>entry.release);
  const latest=[...indexes,...releases].filter(row=>row&&Number.isFinite(Date.parse(row.updated))&&Number.isSafeInteger(row.buildings)&&row.buildings>=0)
   .sort((a,b)=>Date.parse(b.updated)-Date.parse(a.updated))[0];
  return latest?{updated:latest.updated,buildings:latest.buildings}:null;
 }
 async function spatialAsset(ref,signal){
  if(!ref||!hex(ref.sha256)||!/^data\/releases\/spatial\/(?:bounds|groups)-[a-f0-9]{16}\.json$/.test(ref.url)||!ref.url.endsWith(ref.sha256.slice(0,16)+'.json'))fail('Invalid original-data spatial index reference.');
  if(spatialAssets.has(ref.sha256))return spatialAssets.get(ref.sha256);
  const {value}=await read(ref.url,{hash:ref.sha256,signal});
  spatialAssets.set(ref.sha256,value);
  if(spatialAssets.size>16)spatialAssets.delete(spatialAssets.keys().next().value);
  return value;
 }
 async function loadSpatialBounds(manifest,entry,signal){
  const index=await spatialAsset(entry.bounds,signal);
  if(index.schema!==1||index.crs!=='EPSG:4326'||index.sourceManifestSha256!==entry.sourceManifestSha256||!Array.isArray(index.files)||index.files.length!==manifest.count||!Array.isArray(index.groups)||index.groups.length>1000)fail('The original-data spatial index does not match its publication.');
  const keyed=new Map(index.files.map(item=>[item[0],item]));
  // A publisher may update a mutable manifest without changing its timestamp.
  // Never apply even one cached envelope to a different shard.
  if(!manifest.tiles.every(tile=>{const item=keyed.get(tile.path);return item?.[1]===tile.sha256&&item[2]===tile.rows;}))return manifest;
  for(const tile of manifest.tiles){
   const [, , ,box,group]=keyed.get(tile.path);
   if(box!==null&&!root.PortalUSBF.validBox(box)||group!==null&&(!Number.isInteger(group)||group<0||group>=index.groups.length))fail('Invalid building file bounds or group reference.');
   if(box){tile.geometry_bbox=box.slice();tile.geometry_bounds_complete=true;}
   if(group!==null)tile.spatialGroup=group;
  }
  manifest.spatialGroups=index.groups;
  manifest.spatialManifestSha256=entry.sourceManifestSha256;
  manifest.geometryIndexSha256=entry.bounds.sha256;
  manifest.geometryBoundsGuaranteed=manifest.tiles.every(tile=>tile.geometry_bounds_complete===true);
  manifest.signature+='|'+entry.bounds.sha256;
  return manifest;
 }
 async function enrichTiles(manifest,tiles,{signal}={}){
  if(!manifest.spatialGroups)return;
  for(const group of new Set(tiles.filter(t=>!t.rowGroupsVerified&&t.spatialGroup!=null).map(t=>t.spatialGroup))){
   const chunk=await spatialAsset(manifest.spatialGroups[group],signal);
   if(chunk.schema!==1||chunk.sourceManifestSha256!==manifest.spatialManifestSha256||!object(chunk.files))fail('The building row index belongs to a different publication.');
   for(const tile of tiles.filter(t=>t.spatialGroup===group)){
    const file=chunk.files[tile.path],rows=Array.isArray(file)?file:file?.ranges;
    if(!Array.isArray(rows)||!rows.length||rows.length>10000)fail('The building row index is incomplete.');
    let offset=0;
    const ranges=rows.map(([end,box])=>{
     if(!Number.isSafeInteger(end)||end<=offset||end>tile.rows||box!==null&&!root.PortalUSBF.validBox(box))fail('The building row index has an invalid range.');
     const row={rowStart:offset,rowEnd:end,geometry_bounds_complete:box!==null,...(box?{geometry_bbox:box.slice()}:{})};
     offset=end;return row;
    });
    if(offset!==tile.rows)fail('The building row index does not cover the original file.');
    if(file?.occupancy){
     if(!Array.isArray(file.occupancy)||file.occupancy.length>10000)fail('Invalid geometry coverage grid.');
     let start=0;
     for(const [end,box,bits] of file.occupancy){
      if(!Number.isSafeInteger(end)||end<=start||end>tile.rows||!(box===null&&bits===null||root.PortalUSBF.validBox(box)&&typeof bits==='string'&&bits.length===2732))fail('Invalid geometry coverage grid.');
      start=end;
     }
     if(start!==tile.rows)fail('The geometry coverage grid does not cover the original file.');
     tile.groupCoverage=file.occupancy;
    }
    tile.rowGroups=ranges;tile.rowGroupsVerified=true;
   }
  }
 }
 function source(entry,manifest,ref){return {kind:'usbf',id:sourceId,manifestUrl:ref.policy==='pinned'?(ref.snapshotUrl||new URL(entry.original.url,SITE).href):entry.original.sourceUrl,baseUrl:entry.original.baseUrl,geometryBoundsGuaranteed:manifest.geometryBoundsGuaranteed===true?true:null,candidateIndex:manifest.geometryIndexSha256?'verified-full-geometry-bbox':'published-file-bbox',releaseId:ref.releaseId,manifestSha256:ref.manifestSha256,releaseRef:clone(ref),crs:entry.crs||'EPSG:4326',licenses:clone(entry.rights?.components||[]),rights:clone(entry.rights||{}),files:manifest.tiles.map(tile=>({...clone(tile),...(tile.geometry_bounds_complete?{bbox:tile.geometry_bbox.slice()}:{}),url:entry.original.baseUrl+encodeURIComponent(tile.path)+'?v='+tile.sha256}))};}
 function applyGeometryIndex(manifest,index,manifestHash,indexHash){
  if(index?.schema!==1||index.crs!=='EPSG:4326'||index.sourceManifestSha256!==manifestHash||!Array.isArray(index.files)||index.files.length!==manifest.tiles.length)fail('The geometry index does not match the saved source release.');
  const files=new Map();for(const item of index.files){if(!object(item)||files.has(item.path))fail('The geometry index contains duplicate entries.');files.set(item.path,item);}
  for(const file of manifest.tiles){const item=files.get(file.path);if(!item||item.sha256!==file.sha256||item.rows!==file.rows||typeof item.geometry_bounds_complete!=='boolean')fail('A geometry index entry does not match the original file.');delete file.geometry_bbox;delete file.rowGroups;delete file.rowGroupsVerified;file.geometry_bounds_complete=false;if(item.geometry_bounds_complete){const box=item.geometry_bbox;if(!root.PortalUSBF.validBox(box))fail('The geometry index contains invalid bounds.');file.geometry_bbox=box.slice();file.geometry_bounds_complete=true;}if(item.rowGroups!==undefined){if(!Array.isArray(item.rowGroups)||!item.rowGroups.length||item.rowGroups.length>10000)fail('The geometry row-group index is invalid.');let next=0;for(const group of item.rowGroups){if(!object(group)||group.rowStart!==next||!Number.isSafeInteger(group.rowEnd)||group.rowEnd<=next||group.rowEnd>file.rows||typeof group.geometry_bounds_complete!=='boolean'||group.geometry_bounds_complete&&!root.PortalUSBF.validBox(group.geometry_bbox))fail('The geometry row-group index has missing or invalid original row ranges.');next=group.rowEnd;}if(next!==file.rows)fail('The geometry row-group index does not cover the original file.');file.rowGroups=clone(item.rowGroups);file.rowGroupsVerified=true;}}
  manifest.geometryBoundsGuaranteed=manifest.tiles.every(file=>file.geometry_bounds_complete===true);manifest.geometryIndexSha256=indexHash;manifest.signature+='|'+indexHash;return manifest;
 }
 async function fromEntry(entry,{signal}={}){
  const key=entry.id+'|'+entry.original.sha256+'|'+(entry.original.geometryIndex?.sha256||'');if(cache.has(key))return clone(await cache.get(key));
  const pending=(async()=>{const [raw,display,schema,rights]=await Promise.all([read(entry.original.url,{signal,hash:entry.original.sha256}),read(entry.display.url,{signal,hash:entry.display.sha256}),entry.schema?read(entry.schema.url,{signal,hash:entry.schema.sha256}):null,entry.rights?.snapshotUrl?read(entry.rights.snapshotUrl,{signal,hash:entry.rights.sha256,text:true}):null]);coherent(raw.value,display.value,raw.sha256);if(schema&&(schema.value.crs!==raw.value.crs||raw.value.files.find(f=>f.path==='schema.json')?.sha256!==schema.sha256)||rights&&raw.value.files.find(f=>f.path==='LICENSES.md')?.sha256!==rights.sha256)fail('Release documentation does not match the original publication.');const manifest=root.PortalUSBF.parseManifest(raw.value),map=root.PortalUSBF.parseDisplay(display.value);for(const file of manifest.tiles)file.baseUrl=entry.original.baseUrl;if(entry.original.geometryIndex){const index=await read(entry.original.geometryIndex.url,{signal,hash:entry.original.geometryIndex.sha256});applyGeometryIndex(manifest,index.value,raw.sha256,index.sha256);}const ref={version:1,sourceId,policy:'pinned',releaseId:entry.id,manifestSha256:raw.sha256,displaySha256:display.sha256,snapshotUrl:new URL(entry.original.url,SITE).href,displayManifestUrl:new URL(entry.display.url,SITE).href};return {ref,manifest,display:map,entry:clone(entry),schema:schema?.value||null,rightsText:rights?.value||null,source:source(entry,manifest,ref)};})();cache.set(key,pending);try{return clone(await pending);}catch(error){cache.delete(key);throw error;}
 }
 async function resolve(value,{signal,pin=false,originalsOnly=false}={}){
  const layer=value?.cfg?value:null,requested=layer?.cfg.releaseRef||value?.releaseRef||value;
  if(requested?.sourceId&&requested.sourceId!==sourceId||layer&&layer.cfg.driver!=='usbf'&&layer.cfg.id!==sourceId)fail('This source has no reproducible USBF release reference. Save a fixed workset to preserve its records.');
  const releases=await catalog();
  if(requested?.policy==='pinned'){
   const ref=validateRef(requested),entry=releases.find(r=>r.id===ref.releaseId&&r.sourceId===sourceId);if(!entry)fail('The pinned data release is not available in this site.');if(entry.original.sha256!==ref.manifestSha256||entry.display.sha256!==ref.displaySha256)fail('The pinned data release checksums do not match the catalog.');return fromEntry(entry,{signal});
  }
  const shown=layer?.displayRelease||layer?.analysisRelease||layer?.release,archive=layer?.usbfConnection?.display;
  const matching=shown&&releases.find(r=>r.sourceId===sourceId&&r.release.updated===shown.updated&&r.release.buildings===shown.buildings&&(!archive||r.display.archiveSha256===archive.sha256));
  if(pin&&matching)return fromEntry(matching,{signal});
  const originalURL=PUBLIC+'USBF_v1/manifest.json';
  const readOriginal=async()=>{
   try{return await read(originalURL,{signal});}
   catch(error){
    if(signal?.aborted)throw error;
    if(error.name==='TypeError'||error.name==='TimeoutError'||/unavailable \(HTTP/.test(error.message))fail('Could not reach the USBF original records. Check your connection and try again.');
    throw error;
   }
  };
  // Latest analysis follows the original GeoParquet even when preview tiles are
  // published on a different day. A Project pin always verifies the pair.
  const needDisplay=pin||!originalsOnly;
  const [raw,display]=await Promise.all([readOriginal(),needDisplay?read(PUBLIC+'USBF_display/manifest.json',{signal}):null]);
  if(needDisplay)coherent(raw.value,display.value,raw.sha256);
  const existing=releases.find(r=>r.original.sha256===raw.sha256&&(!display||r.display.sha256===display.sha256));
  if(existing){const result=await fromEntry(existing,{signal});if(!pin){result.ref.policy='latest';result.source.releaseRef.policy='latest';result.source.manifestUrl=existing.original.sourceUrl;}return result;}
  // A new upstream release remains usable as latest, but cannot pretend that a
  // mutable URL has become a permanent snapshot merely by recording its hash.
  if(pin)fail('This source release has not been archived by the site yet. Save a fixed workset, or explicitly follow the latest source.');
  const manifest=await enrichManifest(root.PortalUSBF.parseManifest(raw.value),{signal,manifestHash:raw.sha256});
  const entry={id:'usbf-live-'+raw.sha256.slice(0,12),sourceId,original:{sourceUrl:originalURL,baseUrl:PUBLIC+'USBF_v1/'},crs:'EPSG:4326',rights:{components:[],statement:'Component terms are not archived for this newer publication. Retain per-record notices and review its current source documentation before redistribution.',licenseUrl:PUBLIC+'USBF_v1/LICENSES.md',persistentIdentifier:null}};
  const ref={version:1,sourceId,policy:'latest',releaseId:entry.id,manifestSha256:raw.sha256,...(display?{displaySha256:display.sha256}:{})};
  return {ref,manifest,display:display?root.PortalUSBF.parseDisplay(display.value):null,entry,source:source(entry,manifest,ref)};
 }
 async function pin(layer,options={}){const result=await resolve(layer,{...options,pin:true});if(layer?.cfg){layer.cfg.releaseRef=clone(result.ref);if(layer.clearCache)layer.clearCache();else layer.cancelAnalysis?.();layer.releaseRef=clone(result.ref);root.document?.dispatchEvent(new root.CustomEvent('portal-release-changed',{detail:{layerId:layer.id,ref:clone(result.ref)}}));}return result;}
 async function enrichManifest(manifest,{signal,manifestHash}={}){
  const meta=await registry();
  const spatial=meta.analysisIndexes?.find(e=>e.updated===manifest.updated&&e.buildings===manifest.buildings&&e.tiles===manifest.count&&(!manifestHash||e.sourceManifestSha256===manifestHash));
  if(spatial)return loadSpatialBounds(manifest,spatial,signal);
  const entry=meta.releases.find(e=>e.original?.geometryIndex&&e.release?.updated===manifest.updated&&e.release?.buildings===manifest.buildings&&e.release?.tiles===manifest.count);if(!entry)return manifest;
  const known=await fromEntry(entry,{signal}),signature=m=>JSON.stringify(m.tiles.map(t=>[t.path,t.sha256,t.bytes,t.rows,t.bbox]));if(signature(known.manifest)!==signature(manifest))return manifest;
  for(let i=0;i<manifest.tiles.length;i++){const item=known.manifest.tiles[i];delete manifest.tiles[i].geometry_bbox;delete manifest.tiles[i].rowGroups;delete manifest.tiles[i].rowGroupsVerified;manifest.tiles[i].geometry_bounds_complete=false;if(item.geometry_bounds_complete){manifest.tiles[i].geometry_bbox=item.geometry_bbox.slice();manifest.tiles[i].geometry_bounds_complete=true;}if(item.rowGroupsVerified){manifest.tiles[i].rowGroups=clone(item.rowGroups);manifest.tiles[i].rowGroupsVerified=true;}}
  manifest.geometryBoundsGuaranteed=known.manifest.geometryBoundsGuaranteed;manifest.geometryIndexSha256=known.manifest.geometryIndexSha256;manifest.signature+='|'+known.manifest.geometryIndexSha256;return manifest;
 }
 async function sourcesForBounds(value,box,options={}){
  bounds(box);
  const result=await resolve(value,{...options,originalsOnly:true});
  if(options.expectedManifestSha256&&result.ref.manifestSha256!==options.expectedManifestSha256){
   const error=Error('The original records changed after the browser attempt. Review the publication date and plan the area again.');
   error.code='ORIGINAL_RELEASE_CHANGED';throw error;
  }
  const files=result.source.files.filter(file=>intersects(file.geometry_bounds_complete===true&&root.PortalUSBF.validBox(file.geometry_bbox)?file.geometry_bbox:file.bbox,box));
  const source={...result.source,files,updated:result.manifest.updated};
  const estimate={files:files.length,sourceRows:files.reduce((n,f)=>n+f.rows,0),sourceBytes:files.reduce((n,f)=>n+f.bytes,0),exact:false,meaning:'Source rows and bytes in intersecting shards; exact matching record count is determined by processing.'};
  return {ref:result.ref,source,estimate};
 }
 const api={validateRef,coherent,applyGeometryIndex,enrichManifest,enrichTiles,bounds,digest,resolve,pin,sourcesForBounds,verify:resolve,ref:layer=>clone(layer?.cfg?.releaseRef||{version:1,sourceId,policy:'latest'}),catalog,latestIndexedOriginal,clear(){cache.clear();spatialAssets.clear();catalogPromise=null;}};
 root.PortalReleases=api;
})(globalThis);
