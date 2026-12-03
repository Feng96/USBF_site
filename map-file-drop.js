/* Desktop file drops use the same review form and guarded Project opener as file pickers. */
(function(root){
 'use strict';
 const translations={
  'Drop a data file or USBF Project':'拖入数据文件或 USBF 项目',
  'Review import settings before adding a data layer.':'添加数据图层前可先检查导入设置。',
  'Drop one file at a time. For a Shapefile, use one ZIP archive.':'每次请拖入一个文件。导入 Shapefile 时，请使用一个 ZIP 压缩包。',
  'Drop a file rather than a folder.':'请拖入文件，文件夹无法直接导入。',
  'Drop one ZIP containing the Shapefile and its companion files.':'请将 Shapefile 及配套文件放入同一个 ZIP 压缩包后拖入。',
  'This file type is not supported. Check the formats in Add data → Local file.':'此文件类型暂不支持。可在“添加数据 → 本地文件”查看支持的格式。',
  'Drop files on the map or use Add data.':'请将文件拖到地图上，或使用“添加数据”。',
  'This shared map is read-only. Open your workspace to add files.':'此共享地图为只读。请在自己的工作区中添加文件。',
  'Wait for the map to finish opening, then drop the file again.':'请等待地图打开，然后重新拖入文件。',
  'Finish the current file action before dropping another file.':'请先完成当前文件操作，再拖入下一个文件。',
  'Choose the file in Local file to review its import settings.':'请在“本地文件”中选择文件并检查导入设置。',
  'Saved this JSON as a USBF Project?':'这个 JSON 是已保存的 USBF 项目吗？',
  'Open as Project':'作为项目打开'
 };
 if(root.PortalTranslations?.['zh-CN'])Object.assign(root.PortalTranslations['zh-CN'],translations);
 const t=key=>root.PortalI18n?.t(key)||(document.documentElement.lang.startsWith('zh')?translations[key]:null)||key;
 const map=document.getElementById('map');
 const readOnly=!!root.PortalReadOnlyMode;
 if(!map)return;
 let depth=0,overlay=null,pending=false,idleTimer;
 function filesIn(transfer){
  return !!transfer&&(Array.from(transfer.types||[]).includes('Files')||Array.from(transfer.items||[]).some(item=>item.kind==='file')||transfer.files?.length>0);
 }
 function notice(message){
  if(root.portal?.toast){root.portal.toast(t(message));return;}
  const status=document.getElementById('status-message');
  if(status){const previous=status.textContent,value=t(message);status.textContent=value;
   setTimeout(()=>{if(status.textContent===value)status.textContent=previous;},4000);}
 }
 function hide(){clearTimeout(idleTimer);depth=0;if(overlay)overlay.hidden=true;}
 function show(){
  if(readOnly||!root.portal?.ready)return;
  if(!overlay){
   overlay=document.createElement('div');overlay.className='map-file-drop';overlay.setAttribute('aria-hidden','true');
   const label=document.createElement('div');label.append(document.createElement('strong'),document.createElement('small'));
   overlay.append(label);map.append(overlay);
  }
  overlay.querySelector('strong').textContent=t('Drop a data file or USBF Project');
  overlay.querySelector('small').textContent=t('Review import settings before adding a data layer.');
  overlay.hidden=false;
  // An external drag canceled by the operating system can end without a DOM dragleave.
  clearTimeout(idleTimer);idleTimer=setTimeout(hide,1800);
 }
 const localDrop=target=>!!target?.closest?.('#data-local-form .file-drop');
 const inputTarget=target=>!readOnly&&!localDrop(target)&&target instanceof HTMLInputElement&&target.type==='file';
 async function openProject(file){
  if(!root.PortalProjects||root.PortalProjects.busy){notice('Finish the current file action before dropping another file.');return;}
  const dataDialog=document.getElementById('data-dialog');if(dataDialog?.open)dataDialog.close();
  root.PortalProjects.open();await root.PortalProjects.openFile(file);
 }
 async function jsonKind(file){
  // Standard Project exports start with format; GeoJSON usually starts with type.
  // For a reordered large JSON header the review form lets the owner choose.
  const header=await file.slice(0,8192).text();
  if(/^\s*\{\s*"format"\s*:\s*"USBF map"\s*[,}]/.test(header))return 'project';
  if(/^\s*\{\s*"type"\s*:\s*"(?:FeatureCollection|Feature)"\s*[,}]/.test(header))return 'data';
  if(file.size<=8192){
   try{const value=JSON.parse(header);return value?.format==='USBF map'?'project':'data';}catch{return 'data';}
  }
  return 'choose';
 }
 function review(file,ambiguous){
  root.PortalImport.open('file');
  const input=document.getElementById('data-file');
  try{
   const transfer=new DataTransfer();transfer.items.add(file);input.files=transfer.files;
   if(input.files.length!==1)throw Error();
   input.dispatchEvent(new Event('change',{bubbles:true}));
  }catch{notice('Choose the file in Local file to review its import settings.');input?.focus();return;}
  if(ambiguous){
   const choice=document.createElement('div'),button=document.createElement('button'),selected=input.files[0];
   choice.className='map-file-drop-choice';choice.append(document.createTextNode(t('Saved this JSON as a USBF Project?')+' '));
   button.type='button';button.textContent=t('Open as Project');choice.append(button);
   button.onclick=()=>{if(input.files[0]===selected)void openProject(selected);};
   document.getElementById('import-file-summary').append(choice);
  }
 }
 async function receive(file){
  if(!root.portal?.ready||!root.PortalImport){notice('Wait for the map to finish opening, then drop the file again.');return;}
  if(pending){notice('Finish the current file action before dropping another file.');return;}
  pending=true;
  try{
   const name=file.name.toLowerCase();
   if(name.endsWith('.usbf.json')){await openProject(file);return;}
   root.PortalImport.init();
   const accept=document.getElementById('data-file').accept.toLowerCase().split(',').map(s=>s.trim());
   if(!accept.some(ext=>ext.startsWith('.')&&name.endsWith(ext))){
    notice(/\.(?:shp|shx|dbf|prj)$/.test(name)?'Drop one ZIP containing the Shapefile and its companion files.':'This file type is not supported. Check the formats in Add data → Local file.');return;
   }
   const kind=name.endsWith('.json')&&!name.endsWith('.geojson')?await jsonKind(file):'data';
   if(kind==='project')await openProject(file);else review(file,kind==='choose');
  }catch{notice('Choose the file in Local file to review its import settings.');}finally{pending=false;}
 }
 document.addEventListener('dragenter',event=>{
  if(!filesIn(event.dataTransfer)||inputTarget(event.target))return;
  event.preventDefault();if(map?.contains(event.target)&&!readOnly){depth++;show();}
 });
 document.addEventListener('dragover',event=>{
  if(!filesIn(event.dataTransfer)||inputTarget(event.target))return;
  event.preventDefault();const overMap=!!map?.contains(event.target);
  event.dataTransfer.dropEffect=!readOnly&&(overMap||localDrop(event.target))?'copy':'none';
  if(overMap&&!readOnly)show();else hide();
 });
 document.addEventListener('dragleave',event=>{
  if(map?.contains(event.target)&&--depth<=0)hide();
 });
 document.addEventListener('drop',event=>{
  hide();const transfer=event.dataTransfer;if(!filesIn(transfer)||inputTarget(event.target))return;
  event.preventDefault();
  if(readOnly){notice('This shared map is read-only. Open your workspace to add files.');return;}
  if(!map.contains(event.target)&&!localDrop(event.target)){notice('Drop files on the map or use Add data.');return;}
  const files=Array.from(transfer.files);
  if(Array.from(transfer.items||[]).some(item=>item.webkitGetAsEntry?.()?.isDirectory)){notice('Drop a file rather than a folder.');return;}
  if(files.length!==1){notice('Drop one file at a time. For a Shapefile, use one ZIP archive.');return;}
  void receive(files[0]);
 },true);
 root.addEventListener('blur',hide);document.addEventListener('dragend',hide);
 document.addEventListener('keydown',event=>{if(event.key==='Escape')hide();});
})(globalThis);
