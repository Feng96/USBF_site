/* Paired loopback client. Credentials stay in this tab and never enter Projects. */
(function(root){
'use strict';
const DEFAULT='http://127.0.0.1:52763',KEY='usbf-native-session-v1';
const clone=v=>JSON.parse(JSON.stringify(v));
function endpoint(value=DEFAULT){let u;try{u=new URL(value);}catch(_){throw Error('Enter the local engine address shown by the desktop program.');}if(u.protocol!=='http:'||u.hostname!=='127.0.0.1'||u.username||u.password||u.search||u.hash||u.pathname!=='/'||u.port&&!/^\d+$/.test(u.port))throw Error('The local engine must use http://127.0.0.1 and its local port.');return u.origin;}
function safePath(path){if(typeof path!=='string'||!path.startsWith('/v1/')||/[\r\n#]/.test(path)||path.split('?')[0].split('/').some(v=>{try{return decodeURIComponent(v)==='..';}catch(_){return true;}})||path.startsWith('//'))throw Error('Invalid local engine request.');return path;}
root.PortalNativeCore={endpoint,safePath,defaultEndpoint:DEFAULT};
if(!root.document)return;
if(root.PortalReadOnlyMode){const unavailable=()=>{throw Error('Local engine access is disabled in a read-only shared map.');};root.PortalNativeEngine={defaultEndpoint:DEFAULT,endpoint,status:()=>({paired:false,connected:false,readonly:true,information:null,error:''}),...Object.fromEntries(['health','pair','refresh','plan','create','jobs','job','cancel','resume','preview','table','files','importGeoJSON','download','requestUninstall','resultMap','resultTile','worldviewTile','resultFeature','queryResult','selectResult','maintenance','configureResources','cleanNativeCache','diagnostics','projectExport','projectImport','projectRelink','projectPackageDownload','summary','comparisonSummary','createMatching','matchingPage','matchingSelection','downloadMatches','chart','cancelChart'].map(k=>[k,unavailable])),unpair(){},compareWorkspace:async()=>({matched:null}),fileInfo:async()=>({available:false,reason:'Local engine access is disabled in a read-only shared map.'})};return;}
const webKitConnectionHint='This secure site could not reach USBF Engine. Check the desktop program and its address. Safari can block this local connection.';
function desktopWebKitOnPublicHTTPS(){
 const agent=root.navigator?.userAgent||'',location=root.location;
 return supported&&location?.protocol==='https:'&&location.hostname!=='localhost'&&!/^(?:127\.|\[::1\]$)/.test(location.hostname)&&/AppleWebKit\//.test(agent)&&!/(?:Chrome|Chromium|Edg|OPR)\//.test(agent);
}
const supported=!/Android|iPhone|iPad|iPod/i.test(root.navigator?.userAgent||'');
let base=DEFAULT,token=null,info=null,healthInfo=null,error='',poll=null,refreshing=null,refreshGeneration=-1,generation=0;
try{const saved=JSON.parse(sessionStorage.getItem(KEY)||'null');if(saved&&typeof saved.token==='string'&&saved.token.length<=512){base=endpoint(saved.endpoint);token=saved.token;}}catch(_){}
const status=()=>({supported,endpoint:base,paired:!!token,connected:!!token&&!!info,health:healthInfo?clone(healthInfo):null,information:info?clone(info):null,error,browserRecovery:error===webKitConnectionHint?'webkit-loopback':null});
function emit(){document.dispatchEvent(new CustomEvent('portal-native-engine-changed',{detail:status()}));}
function persist(){try{if(token)sessionStorage.setItem(KEY,JSON.stringify({endpoint:base,token}));else sessionStorage.removeItem(KEY);}catch(_){} }
async function networkFailure(){
 let permission='unknown';
 if(root.navigator?.permissions?.query){
  for(const name of ['loopback-network','local-network-access']){
   try{
    permission=(await root.navigator.permissions.query({name})).state;
    if(name==='loopback-network'&&permission==='denied')return Error('Access to apps on this device is blocked. Open the site permissions, allow Loopback network access, then retry.');
    if(name==='loopback-network'&&permission==='prompt')return Error('When the browser asks, allow this site to connect to apps on this device. Keep USBF Engine running and retry.');
    break;
   }catch(_){/* Older browsers use the combined local network permission. */}
  }
 }
 if(permission==='denied')return Error('Local network access is blocked. Open this site\'s browser permissions, allow local network access, keep USBF Engine running and retry.');
 if(permission==='prompt')return Error('Allow local network access when the browser asks. If you blocked it, open this site\'s browser permissions to allow it. Keep USBF Engine running and retry.');
 if(desktopWebKitOnPublicHTTPS())return Error(webKitConnectionHint);
 return Error('Could not connect to USBF Engine. Start the desktop program and check its local address. If your browser asks for local network access, allow it; if you blocked it, enable it in this site\'s browser permissions.');
}
async function request(path,{method='GET',body,signal,publicRequest=false,response='json',timeout=15000}={}){
 safePath(path);if(!publicRequest&&!token)throw Error('Connect and pair the local engine first.');
 const requestBase=base,requestToken=token;
 const own=new AbortController(),stop=()=>own.abort(signal?.reason);signal?.addEventListener('abort',stop,{once:true});if(signal?.aborted)stop();const timer=setTimeout(()=>own.abort(),timeout);
 try{const headers={Accept:response==='json'?'application/json':'*/*'};if(!publicRequest)headers.Authorization='Bearer '+requestToken;if(body!==undefined)headers['Content-Type']='application/json';
  const r=await fetch(requestBase+path,{method,headers,body:body===undefined?undefined:JSON.stringify(body),mode:'cors',credentials:'omit',redirect:'error',cache:'no-store',signal:own.signal});
  if(!r.ok){let message='Local engine returned HTTP '+r.status;try{const value=await r.json();message=value.message||value.error?.message||value.error||message;}catch(_){}if(r.status===401&&!publicRequest&&token===requestToken&&base===requestBase){generation++;token=null;info=null;error=String(message);persist();emit();}const failure=Error(String(message));failure.status=r.status;throw failure;}
 if(response==='response')return r;if(response==='blob')return r.blob();if(response==='arrayBuffer')return await r.arrayBuffer();if(r.status===204)return null;return r.json();
 }catch(e){if(e.name==='AbortError'&&!signal?.aborted)throw Error('The local engine did not respond. Start the desktop program and allow the browser connection.');if(e.name==='NotAllowedError'||e.name==='TypeError'&&/failed to fetch|networkerror|load failed|network request failed/i.test(e.message||''))throw await networkFailure();throw e;}finally{clearTimeout(timer);signal?.removeEventListener('abort',stop);}
}
async function health(address=base){if(!supported)throw Error('The local engine requires a desktop computer. Continue in this browser on this device.');const next=endpoint(address),previous=base;if(next!==base){generation++;base=next;token=null;info=null;healthInfo=null;persist();}const version=generation;try{const value=await request('/v1/health',{publicRequest:true});if(value?.service!=='USBF Local Engine'||value.apiVersion!==1)throw Error('This local service is not a supported USBF engine.');if(version!==generation)throw new DOMException('Engine connection changed.','AbortError');healthInfo=value;error='';emit();return clone(value);}catch(e){if(version===generation){if(previous!==base)healthInfo=null;info=null;error=e.message;emit();}throw e;}}
async function pair(code,address=base){await health(address);if(typeof code!=='string'||code.trim().length<4||code.trim().length>64)throw Error('Enter the pairing code shown by the desktop program.');const version=generation,value=await request('/v1/pair',{method:'POST',body:{code:code.trim()},publicRequest:true});if(typeof value?.token!=='string'||!value.token||value.token.length>512)throw Error('The engine returned an invalid pairing response.');if(version!==generation)throw Error('Engine connection changed. Pair again with the current desktop program.');generation++;token=value.token;info=null;persist();await refresh();startPolling();return status();}
async function refresh(){const version=generation;if(refreshing&&refreshGeneration===version)return refreshing;if(!token)return status();refreshGeneration=version;const pending=(async()=>{try{const value=await request('/v1/status',{timeout:60000});if(!value||typeof value!=='object')throw Error('The local engine status is invalid.');if(version!==generation)return status();info=value;error='';emit();return status();}catch(e){if(version===generation){info=null;error=e.message;emit();}throw e;}finally{if(refreshing===pending)refreshing=null;}})();refreshing=pending;return pending;}
async function unpair(){const revocation=token?request('/v1/unpair',{method:'POST',body:{},timeout:5000}).then(()=>true,e=>e.status===401):Promise.resolve(true);generation++;token=null;info=null;error='';persist();if(poll)clearInterval(poll);poll=null;emit();return {revoked:await revocation,localForgotten:true};}
function startPolling(){if(poll)return;poll=setInterval(()=>{if(token&&!document.hidden)refresh().catch(()=>{});},10000);}
const jobPath=id=>'/v1/jobs/'+encodeURIComponent(String(id));
async function download(id,format='parquet',{selectionId=null}={}){
 const ext={parquet:'parquet',geojson:'geojson',csv:'csv',metadata:'json'}[format]||'bin',route=jobPath(id)+((['geojson','csv'].includes(format)||format==='parquet'&&!!selectionId)&&info?.capabilities?.resultQuery?'/export?format=':'/download?format=')+encodeURIComponent(format)+(selectionId?'&selectionId='+encodeURIComponent(selectionId):'');
 return saveDownload(route,'usbf-result-'+id+'.'+ext);
}
async function saveDownload(path,filename){
 const handle=typeof root.showSaveFilePicker==='function'?await root.showSaveFilePicker({suggestedName:filename}):null;
 const r=await request(path,{response:'response',timeout:300000}),length=Number(r.headers.get('content-length')||0),type=r.headers.get('content-type')||'application/octet-stream';
 if(handle){let stream;try{stream=await handle.createWritable();if(r.body)await r.body.pipeTo(stream);else{await stream.write(await r.blob());await stream.close();}}catch(e){if(stream)await stream.abort().catch(()=>{});if(r.body)await r.body.cancel().catch(()=>{});throw e;}return;}
 if(length>64*1024*1024){if(r.body)await r.body.cancel().catch(()=>{});throw Error('This result is too large for a browser download. Open it from the local Results folder.');}let blob;if(r.body){const reader=r.body.getReader(),chunks=[];let total=0;for(;;){const item=await reader.read();if(item.done)break;total+=item.value.byteLength;if(total>64*1024*1024){await reader.cancel();throw Error('Open this large result from the local Results folder.');}chunks.push(item.value);}blob=new Blob(chunks,{type});}else blob=await r.blob();if(blob.size>64*1024*1024)throw Error('Open this large result from the local Results folder.');const u=URL.createObjectURL(blob),a=document.createElement('a');a.href=u;a.download=filename;a.click();setTimeout(()=>URL.revokeObjectURL(u),30000);return {bytes:blob.size,type};
}
async function compareWorkspace(){const expected=info?.workspace?.id||info?.workspaceId;if(!expected||!root.PortalLocalFiles?.status().connected)return {matched:null};try{const file=await PortalLocalFiles.getFile(['Engine','workspace-id.json']),value=JSON.parse(await file.text()),actual=value.id||value.workspaceId;return {matched:actual===expected,engineId:expected,folderId:actual||null};}catch(_){return {matched:null,reason:'No matching engine workspace marker was found in the selected folder.'};}}
async function fileInfo(ref){const wanted=ref?.path;if(typeof wanted!=='string'||wanted.startsWith('/')||wanted.split('/').some(p=>p==='..'||p==='.'||!p)||wanted.includes('\\'))return {available:false,reason:'Invalid native result path.'};const current=info?.workspace?.id||info?.workspaceId;if(!token||!info)return {available:false,reason:'The local engine is not connected.'};if(ref.workspaceId&&ref.workspaceId!==current)return {available:false,reason:'This Project references another local workspace.'};try{const value=await request('/v1/files/stat?path='+encodeURIComponent(wanted));if(value.path&&value.path!==wanted)return {available:false,reason:'The engine returned another result path.'};if(!value.exists)return {available:false,reason:'The native result file is missing.',...value};if(ref.sha256&&value.sha256!==ref.sha256)return {available:false,reason:'The native result changed or its saved checksum cannot be verified.',...value};return {available:true,workspaceId:current,...value};}catch(e){return {available:false,reason:e.message};}}
const resultPath=id=>jobPath(id);
root.PortalNativeEngine={defaultEndpoint:DEFAULT,endpoint,status,health,pair,unpair,refresh,compareWorkspace,fileInfo,
 worldviewTile:(z,x,y,signal)=>{
  if(![z,x,y].every(Number.isInteger)||z<0||z>21||x<0||y<0||x>=2**z||y>=2**z)throw Error('Invalid WorldView tile.');
  return request('/v1/imagery/worldview/'+z+'/'+x+'/'+y+'.png',{response:'arrayBuffer',signal,timeout:20000});
 },
 plan:(spec,options={})=>request('/v1/plan',{method:'POST',body:spec,...options}),
 create:(spec,options={})=>request('/v1/jobs',{method:'POST',body:spec,...options}),
 jobs:(options={})=>request('/v1/jobs',options),job:(id,options={})=>request(jobPath(id),options),
 cancel:id=>request(jobPath(id)+'/cancel',{method:'POST',body:{}}),resume:id=>request(jobPath(id)+'/resume',{method:'POST',body:{}}),
 preview:(id,limit=2000)=>request(jobPath(id)+'/preview?limit='+Math.min(2000,Math.max(1,limit))),
 table:(id,offset=0,limit=100)=>request(jobPath(id)+'/table?offset='+Math.max(0,offset)+'&limit='+Math.min(1000,Math.max(1,limit))),
 summary:(id,body={},options={})=>request(jobPath(id)+'/summary',{method:'POST',body,timeout:120000,...options}),
 comparisonSummary:(id,body={},options={})=>request(jobPath(id)+'/comparison-summary',{method:'POST',body,timeout:120000,...options}),
 chart:(id,body={},options={})=>request(jobPath(id)+'/chart',{method:'POST',body,timeout:120000,...options}),
 cancelChart:(id,requestId)=>request(jobPath(id)+'/chart-cancel',{method:'POST',body:{requestId}}),
 createMatching:(body,options={})=>request('/v1/matches',{method:'POST',body,timeout:120000,...options}),
 matchingPage:(id,body={},options={})=>request(jobPath(id)+'/matches',{method:'POST',body,timeout:120000,...options}),
 matchingSelection:(id,body={},options={})=>request(jobPath(id)+'/match-selection',{method:'POST',body,timeout:120000,...options}),
 downloadMatches:(id,format='csv')=>saveDownload(jobPath(id)+'/match-export?format='+encodeURIComponent(format),'building-matches-'+id+'.'+(format==='json'?'json':'csv')),

 resultMap:(id,options={})=>request(resultPath(id)+'/map',{timeout:120000,...options}),
 resultTile:(id,z,x,y,{selectionId=null,signal}={})=>request(resultPath(id)+'/tiles/'+[z,x,y].join('/')+'.pbf'+(selectionId?'?selectionId='+encodeURIComponent(selectionId):''),{response:'arrayBuffer',signal,timeout:120000}),
 resultFeature:(id,row,options={})=>request(resultPath(id)+'/features/'+encodeURIComponent(String(row).split(':').at(-1)),{timeout:60000,...options}),
 queryResult:(id,query={},options={})=>request(resultPath(id)+'/query',{method:'POST',body:query,timeout:120000,...options}),
 selectResult:(id,spec={},options={})=>request(resultPath(id)+'/selection',{method:'POST',body:spec,timeout:120000,...options}),
 projectExport:project=>request('/v1/projects/export',{method:'POST',body:{project},timeout:300000}),
 projectImport:path=>request('/v1/projects/import',{method:'POST',body:{path},timeout:300000}),
 projectRelink:body=>request('/v1/projects/relink',{method:'POST',body,timeout:300000}),
 projectPackageDownload:path=>saveDownload('/v1/projects/package?path='+encodeURIComponent(path),'usbf-project.usbf.zip'),
 maintenance:()=>request('/v1/maintenance'),
 configureResources:settings=>request('/v1/maintenance/settings',{method:'POST',body:settings}),
 cleanNativeCache:options=>request('/v1/maintenance/cleanup',{method:'POST',body:options||{},timeout:120000}),
 diagnostics:()=>request('/v1/diagnostics'),
 files:(path='Files')=>request('/v1/files?path='+encodeURIComponent(path)),
 importGeoJSON:(name,data)=>request('/v1/files/import',{method:'POST',body:{name,data},timeout:60000}),
 requestUninstall:()=>{if(!info?.capabilities?.uninstallRequest)throw Error('Uninstall from the desktop program. Project and result files are kept.');return request('/v1/uninstall-request',{method:'POST',body:{confirm:true}});},download};
document.addEventListener('visibilitychange',()=>{if(!document.hidden&&token)refresh().catch(()=>{});});if(token&&supported){startPolling();refresh().catch(()=>{});}
})(globalThis);
