/* Read-only share documents contain map data, never engine authority. */
(function(root){
 'use strict';
 const MAX=64*1024*1024,URL_MAX=24000,clone=v=>JSON.parse(JSON.stringify(v));
 const privateHost=host=>host==='localhost'||host==='0.0.0.0'||host.endsWith('.localhost')||host.endsWith('.local')||/^\[(?:f[cd]|fe[89ab]|::ffff:)/i.test(host)||['::1','[::1]'].includes(host)||host.startsWith('127.')||host.startsWith('10.')||host.startsWith('192.168.')||host.startsWith('169.254.')||/^172\.(1[6-9]|2\d|3[01])\./.test(host);
 function publicURL(value){let u;try{u=new URL(value);}catch(_){throw Error('A shared source has an invalid URL.');}if(u.protocol!=='https:'||u.username||u.password||privateHost(u.hostname))throw Error('Shared maps require public HTTPS sources without credentials or local addresses.');for(const key of u.searchParams.keys())if(/(?:^key$|token|api[_-]?key|password|secret|authorization|signature|credential)/i.test(key))throw Error('A source URL contains credentials. Use a public source before sharing.');return value;}
 function metadata(value){if(!value||typeof value!=='object')return value;if(Array.isArray(value))return value.map(metadata);const copy=Object.create(null);for(const [key,item]of Object.entries(value)){if(key==='path'&&typeof item==='string'&&/^(?:[A-Za-z]:[\\/]|[\\/~]|file:|(?:Files|Projects|Results|Cache|Engine)\/)/.test(item))continue;if(['nativeSource','nativeResult','fullMetadataPath','workspaceId','nativeWorkspaceId','nativeTaskId','nativeJobId','jobId','nativeId','nodeId','engineEndpoint','engineUrl','engineToken','authToken','accessToken','absolutePath','localPath','token','authorization','Authorization','headers','credentials','password','secret','apiKey','sessionToken'].includes(key)){if(key==='nativeResult')copy.nativeResult={preview:true,fullSourceIncluded:false,totalRecords:item?.recordCount??item?.totalRecords??null};continue;}if(['url','page','sourceUrl','manifestUrl','baseUrl','snapshotUrl','displayManifestUrl'].includes(key)&&typeof item==='string'&&item)publicURL(item);copy[key]=metadata(item);}return copy;}
 function prepare(project){
  root.PortalProjectCore.validate(project);const p=clone(project),dependencies=[];for(const key of Object.keys(p))if(!['format','version','dataPolicy','name','savedAt','place','view','active','layers','models','assets','order','research','presentation'].includes(key))delete p[key];
  if(p.presentation)delete p.presentation.bookmarks;
  for(const entry of p.layers){
   const native=entry.meta?.nativeSource||entry.data?.provenance?.nativeResult;if(native){dependencies.push({name:entry.name,kind:'native-file',included:false,previewOnly:true,records:entry.data?.features?.length||0});if(entry.data){const count=native.recordCount??native.totalRecords;entry.data.provenance={...(entry.data.provenance||{}),nativeResult:{preview:true,fullSourceIncluded:false,totalRecords:Number.isSafeInteger(count)&&count>=0?count:null},geometryQuality:'bounded-native-preview',spatialEligible:false,limited:true};}}
   if(entry.meta)entry.meta=metadata(entry.meta);if(entry.connection)entry.connection=metadata(entry.connection);if(entry.import)entry.import=metadata(entry.import);if(entry.data?.provenance)entry.data.provenance=metadata(entry.data.provenance);
   if(entry.kind==='catalog'){
    if(entry.catalogId==='usbf-live'&&entry.releaseRef?.policy!=='pinned')throw Error('Pin the USBF release before sharing a reproducible map.');
    dependencies.push({name:entry.name,kind:'public-catalog',policy:entry.releaseRef?.policy||'latest',releaseId:entry.releaseRef?.releaseId||null,included:false});
   }
   for(const obj of [entry.meta,entry.connection,entry.import])if(obj)for(const key of ['url','page','sourceUrl'])if(obj[key])publicURL(obj[key]);
   for(const key of ['releaseRef'])if(entry[key])for(const name of ['snapshotUrl','displayManifestUrl'])if(entry[key][name])publicURL(entry[key][name]);
   if(entry.displayArchive?.url)publicURL(entry.displayArchive.url);
  }
  // Imported meshes are embedded. A private origin is unnecessary for rendering them.
  for(const model of p.models||[]){
   model.placement=metadata(model.placement);
   const placement=model.placement,asset=p.assets.find(a=>a.id===model.asset);
   const filename=asset?.name||placement.originalName||placement.name;
   let url=null;
   for(const candidate of [placement.sourceURL,placement.source]){
    if(typeof candidate!=='string'||!candidate.trim())continue;
    try{url=publicURL(candidate);break;}catch{}
   }
   placement.sourceURL=url;placement.source=url||filename;
  }
  if(p.view.customBasemap?.type==='xyz')publicURL(p.view.customBasemap.url.replace(/\{[zxy]\}/g,'0'));
  // User feature properties are intentionally never traversed by metadata
  // redaction: a building field named token/path is ordinary original data.
  const text=JSON.stringify(p);if(new Blob([text]).size>MAX)throw Error('This shared map exceeds 64 MiB. Hide unneeded layers or save a smaller project.');return {project:p,dependencies};
 }
 async function digest(text){return Array.from(new Uint8Array(await root.crypto.subtle.digest('SHA-256',new TextEncoder().encode(text))),v=>v.toString(16).padStart(2,'0')).join('');}
 async function envelope(project){const prepared=prepare(project);return {format:'USBF shared map',version:1,readonly:true,interfaceLanguage:root.PortalI18n?.locale||'en',createdAt:new Date().toISOString(),title:prepared.project.name,project:prepared.project,dependencies:prepared.dependencies,sha256:await digest(JSON.stringify(prepared.project))};}
 async function validate(value){if(!value||value.format!=='USBF shared map'||value.version!==1||value.readonly!==true||typeof value.sha256!=='string'||!/^[a-f0-9]{64}$/.test(value.sha256))throw Error('Choose a valid USBF shared map.');const prepared=prepare(value.project);if(await digest(JSON.stringify(value.project))!==value.sha256)throw Error('The shared map checksum does not match its contents.');return {...value,title:prepared.project.name,project:prepared.project,dependencies:prepared.dependencies};}
 function base64(bytes){let s='';for(let i=0;i<bytes.length;i+=24576)s+=String.fromCharCode(...bytes.subarray(i,i+24576));return root.btoa(s).replace(/\+/g,'-').replace(/\//g,'_').replace(/=+$/,'');}
 function unbase64(text){if(!/^[a-zA-Z0-9_-]*$/.test(text))throw Error('The shared map link is invalid.');const s=root.atob(text.replace(/-/g,'+').replace(/_/g,'/'));return Uint8Array.from(s,c=>c.charCodeAt(0));}
 async function encode(value){const bytes=new TextEncoder().encode(JSON.stringify(value));let data=bytes,prefix='j1.';if(root.CompressionStream){data=new Uint8Array(await new Response(new Blob([bytes]).stream().pipeThrough(new CompressionStream('gzip'))).arrayBuffer());prefix='g1.';}const encoded=prefix+base64(data);if(encoded.length>URL_MAX)throw Error('This map is too large for a link. Download a shared HTML file instead.');return encoded;}
 async function decode(text){if(typeof text!=='string'||text.length>URL_MAX)throw Error('The shared map link is too large.');const type=text.slice(0,3),bytes=unbase64(text.slice(3));let raw;if(type==='g1.'){if(!root.DecompressionStream)throw Error('This browser cannot open compressed share links. Use the shared HTML file.');const stream=new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip')),reader=stream.getReader(),chunks=[];let size=0;for(;;){const r=await reader.read();if(r.done)break;size+=r.value.byteLength;if(size>MAX){await reader.cancel();throw Error('The shared map decompressed beyond its size limit.');}chunks.push(r.value);}raw=new Uint8Array(size);let at=0;for(const c of chunks){raw.set(c,at);at+=c.byteLength;}}else if(type==='j1.')raw=bytes;else throw Error('The shared map link format is unsupported.');if(raw.byteLength>MAX)throw Error('The shared map is too large.');return validate(JSON.parse(new TextDecoder().decode(raw)));}
 root.PortalShareCore={prepare,envelope,validate,encode,decode,publicURL,metadata,limits:{document:MAX,url:URL_MAX}};
})(globalThis);
