/* Public USDA tiles via USGS and licensed WorldView via a paired engine. */
(function(root){
 'use strict';
 const id='worldview',sourceId='base-worldview',t=label=>root.PortalI18n?.t(label)||label;
 const current=()=>root.PortalBasemaps.current().id;
 const engine=()=>root.PortalNativeEngine?.status();
 const configured=s=>!root.PortalReadOnlyMode&&s?.connected&&s.information?.capabilities?.worldview===true;
 const identity=s=>JSON.stringify([s.endpoint,s.information.workspace?.id||s.information.workspaceId]);
 let map,dialog,notice,registered=false,checking=null,session=null,sample=null,reason='',active=0;
 const waiting=[];
 function enabled(){
  if(!session)return false;
  const s=engine();
  return configured(s)&&identity(s)===session;
 }
 function cancel(){checking?.abort();checking=null;}
 function errorLabel(status){
  if(status===403)return 'Maxar denied access. Check the WorldView imagery permissions for your account.';
  if(status===429)return 'Maxar request limit reached. Wait before retrying.';
  if(status===412)return 'The local engine has no Maxar API key configured.';
  if(status===401)return setupMessage();
  if(status===504)return 'WorldView timed out. Retry or choose NAIP.';
  return 'Could not load WorldView. Check the local engine and its network connection.';
 }
 function setupMessage(){
  const s=engine();
  if(root.PortalReadOnlyMode)return 'Shared maps do not include access to licensed WorldView imagery.';
  if(!s?.connected)return 'Connect a local engine with WorldView support to use licensed Maxar imagery.';
  if(!Object.hasOwn(s.information?.capabilities||{},'worldview'))return 'Update USBF Engine to use WorldView or choose NAIP.';
  if(!configured(s))return 'The local engine has no Maxar API key configured.';
  return 'Select WorldView to use your licensed imagery in this tab.';
 }
 function updateNotice(){
  if(!notice)return;
  const selected=current(),b=map.getBounds();
  const [west,south,east,north]=root.PortalBasemaps.definitions.naip.bounds;
  const outside=selected==='naip'&&(b.getEast()<west||b.getWest()>east||b.getNorth()<south||b.getSouth()>north);
  const needsAccess=selected===id&&!enabled();
  notice.hidden=!outside&&!needsAccess;
  if(notice.hidden)return;
  notice.querySelector('span').textContent=t(outside?'NAIP covers the contiguous U.S. Move the map or choose another basemap.':reason||setupMessage());
  const button=notice.querySelector('button');
  button.hidden=!!root.PortalReadOnlyMode;
  button.textContent=t(outside?'Change basemap':configured(engine())?'Connect WorldView':'View options');
  button.onclick=outside?()=>root.PortalBasemaps.open('builtin'):()=>root.PortalBasemaps.choose(id,button);
 }
 function closePickers(){
  for(const name of ['basemap-dialog','data-dialog'])document.getElementById(name)?.close();
 }
 function explain(label){
  if(!dialog){
   dialog=document.createElement('dialog');
   dialog.id='worldview-dialog';dialog.setAttribute('aria-labelledby','worldview-title');
   dialog.innerHTML='<header><h2 id="worldview-title">Maxar WorldView</h2><button type="button" data-worldview-close>×</button></header>'+
    '<p role="status"></p><p class="wv-help"></p><a href="https://github.com/Feng96/USBF_site/blob/main/native-engine/README.md#optional-maxar-worldview-basemap" target="_blank" rel="noopener noreferrer"></a>'+
    '<footer><button data-worldview-engine type="button"></button><button data-worldview-naip type="button"></button></footer>';
   document.body.append(dialog);
   dialog.querySelector('[data-worldview-close]').onclick=()=>dialog.close();
   dialog.querySelector('[data-worldview-naip]').onclick=()=>{dialog.close();closePickers();root.PortalBasemaps.set('naip');};
   dialog.querySelector('[data-worldview-engine]').onclick=()=>{dialog.close();closePickers();root.PortalDeviceSettings.open('engine');};
  }
  dialog.querySelector('[data-worldview-close]').ariaLabel=t('Close');
  dialog.querySelector('[role=status]').textContent=t(label);
  dialog.querySelector('.wv-help').textContent=t('Pair USBF Engine with this tab. In the desktop app, open WorldView and enter your Maxar API key. Then choose WorldView on the map. Imagery requests may count against your Maxar plan.');
  dialog.querySelector('a').textContent=t('WorldView setup instructions');
  dialog.querySelector('[data-worldview-engine]').textContent=t('Local engine settings');
  dialog.querySelector('[data-worldview-naip]').textContent=t('Use NAIP instead');
  if(!dialog.open)dialog.showModal();
 }
 // Probe a tile already in the view. Reuse it on the first render.
 function centerTile(){
  const {lng,lat}=map.getCenter(),z=Math.max(0,Math.min(21,Math.floor(map.getZoom()+1))),n=2**z;
  const index=v=>Math.min(n-1,Math.max(0,Math.floor(v*n)));
  return [z,index((lng+180)/360),index((1-Math.asinh(Math.tan(lat*Math.PI/180))/Math.PI)/2)];
 }
 async function connect(button){
  cancel();
  if(enabled())return true;
  if(root.PortalReadOnlyMode)return false;
  if(!engine()?.paired){explain(setupMessage());return false;}
  const own=new AbortController(),owner=button?.closest('dialog');
  checking=own;
  const stop=()=>own.abort();
  owner?.addEventListener('close',stop,{once:true});
  const label=button?.querySelector('small')||button,old=label?.textContent;
  if(button){button.disabled=true;label.textContent=t('Checking WorldView access…');}
  try{
   // The user may have just enabled or disabled access in the desktop window.
   await root.PortalNativeEngine.refresh();
   if(own.signal.aborted)return false;
   const s=engine();
   if(!configured(s)){explain(setupMessage());return false;}
   const coords=centerTile();
   const data=await root.PortalNativeEngine.worldviewTile(...coords,own.signal);
   const now=engine();
   if(own.signal.aborted||!configured(now)||identity(s)!==identity(now))return false;
   if(!data?.byteLength)throw Error('Empty image');
   reason='';session=identity(now);sample={key:coords.join('/'),data};return true;
  }catch(error){
   if(!own.signal.aborted)explain(errorLabel(error.status));
   return false;
  }finally{
   if(checking===own)checking=null;
   owner?.removeEventListener('close',stop);
   if(button){button.disabled=false;label.textContent=old;}
  }
 }
 function disconnect(message){
  cancel();session=null;sample=null;reason=message;
  if(map.getLayer(sourceId)){
   map.setLayoutProperty(sourceId,'visibility','none');
   map.getSource(sourceId)?.setTiles([root.PortalBasemaps.definitions.worldview.url]);
  }
  root.PortalAtlas?.stopCompare();
  updateNotice();
 }
 // Bound outstanding local requests across the main and comparison maps.
 async function tile(request,controller){
  const parts=/^usbf-worldview:\/\/tiles\/(\d+)\/(\d+)\/(\d+)\.png$/.exec(request.url);
  if(!parts||!enabled())throw Error('WorldView access unavailable.');
  const coords=parts.slice(1).map(Number),key=coords.join('/'),signal=controller.signal,owner=session;
  if(sample?.key===key){const data=sample.data;sample=null;return {data};}
  if(active>=6)await new Promise(resolve=>waiting.push(resolve));
  active++;
  try{
   if(signal.aborted||owner!==session||!enabled())throw new DOMException('Canceled','AbortError');
   const data=await root.PortalNativeEngine.worldviewTile(...coords,signal);
   if(owner!==session||!enabled())throw new DOMException('Canceled','AbortError');
   return {data};
  }catch(error){
   if(!signal.aborted&&owner===session&&[401,403,412,429].includes(error.status))disconnect(errorLabel(error.status));
   throw error;
  }finally{active--;waiting.shift()?.();}
 }
 // USGS renders individual images on demand. Limit the load on the service and
 // retry a transient missing image without reloading the rest of the viewport.
 let aerialActive=0;
 const aerialQueue=[];
 function naipURL(url){
  const parts=/^usbf-naip:\/\/tiles\/(\d+)\/(\d+)\/(\d+)$/.exec(url);
  if(!parts)throw Error('Invalid NAIP tile.');
  const [z,x,y]=parts.slice(1).map(Number),n=2**z,source=root.PortalBasemaps.definitions.naip;
  if(z>source.maxZoom||x>=n||y>=n)throw Error('Invalid NAIP tile.');
  const limit=20037508.342789244,step=2*limit/n;
  const bbox=[x*step-limit,limit-(y+1)*step,(x+1)*step-limit,limit-y*step];
  return source.endpoint.replace('{bbox-epsg-3857}',bbox.join(','));
 }
 async function aerial(request,controller){
  const url=naipURL(request.url),signal=controller.signal;
  if(aerialActive>=4)await new Promise(resolve=>aerialQueue.push(resolve));
  aerialActive++;
  try{
   for(let attempt=0;attempt<3;attempt++){
    if(signal.aborted)throw new DOMException('Canceled','AbortError');
    const own=new AbortController(),stop=()=>own.abort(),timeout=setTimeout(stop,15000);
    signal.addEventListener('abort',stop,{once:true});
    let permanent=false;
    try{
     const result=await fetch(url,{signal:own.signal,credentials:'omit',referrerPolicy:'no-referrer'});
     if(!result.ok||!/^image\/(png|jpeg)/i.test(result.headers.get('content-type')||'')){
      permanent=result.status>=400&&result.status<500&&![408,429].includes(result.status);
      throw Error('USGS NAIP returned no image.');
     }
     const data=await result.arrayBuffer();
     if(!data.byteLength)throw Error('Empty NAIP tile.');
     return {data};
    }catch(error){
     if(signal.aborted||permanent||attempt===2)throw error;
    }finally{clearTimeout(timeout);signal.removeEventListener('abort',stop);}
    await new Promise(resolve=>setTimeout(resolve,300*3**attempt+Math.random()*160));
   }
  }finally{aerialActive--;aerialQueue.shift()?.();}
 }
 function register(){
  if(registered)return;
  root.maplibregl.addProtocol('usbf-naip',aerial);
  root.maplibregl.addProtocol('usbf-worldview',tile);registered=true;
 }
 function attach(value){
  if(map)return;
  map=value;
  notice=document.createElement('div');notice.id='imagery-notice';notice.hidden=true;
  notice.innerHTML='<span></span><button type="button"></button>';notice.setAttribute('role','status');
  document.querySelector('.map-surface').append(notice);
  map.on('moveend',()=>{if(current()==='naip')updateNotice();});
  document.addEventListener('portal-native-engine-changed',()=>{
   if(session&&!enabled())disconnect('');
   else{reason='';updateNotice();}
  });
  document.addEventListener('portal-basemap-changed',updateNotice);
  document.addEventListener('portal-language-changed',updateNotice);
 }
 root.PortalImagery={register,attach,connect,cancel,enabled};
})(globalThis);
