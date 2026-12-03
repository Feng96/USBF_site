/* The wrapper transfers a frozen map into an opaque-origin reader frame. */
(function(root){
 'use strict';
 function shell(base,map){
  const frame=document.querySelector('#shared-frame'),status=document.querySelector('#shared-status'),title=document.querySelector('#shared-title');
  // This function is also embedded by value in each downloaded HTML file.
  if(!frame.dataset.fileDropGuard){
   frame.dataset.fileDropGuard='true';
   for(const type of ['dragenter','dragover','drop'])document.addEventListener(type,event=>{
    const transfer=event.dataTransfer;
    if(!transfer||!(Array.from(transfer.types||[]).includes('Files')||transfer.files?.length))return;
    event.preventDefault();if(type==='dragover')transfer.dropEffect='none';
    if(type==='drop'){
     const previous=status.textContent,notice=document.documentElement.lang.startsWith('zh')?'此共享地图为只读。请在自己的工作区中添加文件。':'This shared map is read-only. Open your workspace to add files.';
     status.textContent=notice;setTimeout(()=>{if(status.textContent===notice)status.textContent=previous;},4000);
    }
   });
  }
  if(!map)return;
  const translations={
   'Read-only · internet required':'只读 · 需要联网',
   'Loading shared map…':'正在加载共享地图…',
   'Read-only · changes here do not edit the publisher’s Project.':'只读查看 · 此处的操作不会修改发布者的项目。',
   'The online renderer is taking longer than expected. This shared file requires internet access.':'在线地图加载时间较长，此共享文件需要联网。'
  };
  const t=value=>document.documentElement.lang==='zh-CN'?(translations[value]||value):value;
  let statusKey='Loading shared map…';
  function statusText(value,error=false){statusKey=value;status.textContent=t(value);status.classList.toggle('error',error);}
  function language(locale){
   if(!['en','zh-CN'].includes(locale))return;
   document.documentElement.lang=locale;
   const badge=document.querySelector('header span');if(badge)badge.textContent=t('Read-only · internet required');
   status.textContent=t(statusKey);
  }
  language(map.interfaceLanguage||'en');
  const random=new Uint8Array(24);crypto.getRandomValues(random);const nonce=Array.from(random,v=>v.toString(16).padStart(2,'0')).join('');
  title.textContent=map?.title||'Shared USBF map';document.title=title.textContent+' · USBF';
  const url=new URL(base);if(!['https:','http:'].includes(url.protocol))throw Error('The map renderer URL is invalid.');url.search='?readonly=1&empty=1';url.searchParams.set('lang',map?.interfaceLanguage||'en');url.hash='reader='+nonce;
  const timer=setTimeout(()=>{statusText('The online renderer is taking longer than expected. This shared file requires internet access.');},30000);
  window.addEventListener('message',event=>{if(event.source!==frame.contentWindow||event.data?.nonce!==nonce)return;
   if(event.data.type==='usbf-reader-language')language(event.data.locale);
   if(event.data.type==='usbf-reader-ready'){statusText('Loading shared map…');frame.contentWindow.postMessage({type:'usbf-reader-map',version:1,nonce,map},'*');}
   if(event.data.type==='usbf-reader-loaded'){clearTimeout(timer);statusText('Read-only · changes here do not edit the publisher’s Project.');}
   if(event.data.type==='usbf-reader-error'){clearTimeout(timer);statusText(event.data.message,true);}
  });
  frame.setAttribute('sandbox','allow-scripts');frame.src=url.href;
 }
 root.PortalSharedShell={start:shell};
 if(root.document?.currentScript?.dataset.autoload!==undefined){
  const base=new URL('./',document.currentScript.src).href;
  shell(base);
  const mapParameter=()=>new URLSearchParams(location.hash.slice(1)).get('map'),encoded=mapParameter();
  // Each frozen map opens in its own reader frame and project state.
  window.addEventListener('hashchange',()=>{if(mapParameter()!==encoded)window.location.reload();});
  (async()=>{try{if(!encoded)throw Error('This shared map link contains no map.');const map=await PortalShareCore.decode(encoded);shell(base,map);}catch(error){document.querySelector('#shared-status').textContent=error.message;document.querySelector('#shared-status').classList.add('error');}})();
 }
})(globalThis);
