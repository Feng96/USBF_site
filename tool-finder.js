/* The finder locates toolbar commands. Their original buttons own all actions and permissions. */
(function(root){
  'use strict';
  if(root.PortalReadOnlyMode)return;
  const ui=text=>root.PortalI18n?.t(text)||text;
  const menus='#workspace-tool-groups .toolbar-dropdown';
  const common=['[data-add-data]','[data-action="table"]','[data-modal="basemap"]','[data-tool="measure"]','[data-layer-action="statistics"]','[data-project-open]'];
  const keywords=[
    ['[data-map-coordinates]',['copy coordinates','latitude','longitude','UTM','经纬度','复制坐标']],
    ['[data-action="table"]',['attribute table','records','spreadsheet','查看建筑属性','属性表']],
    ['[data-gis-action="buffer"]',['distance around','radius','proximity','缓冲区','半径','周围']],
    ['[data-gis-action="merge"]',['combine files','merge files','合并图层','合并文件']],
    ['[data-gis-action="extract-mask"]',['extract by boundary','polygon mask','按边界提取','按掩膜提取']],
    ['[data-layer-action="statistics"]',['count records','building count','height statistics','统计建筑数量','记录数','高度统计']],
    ['[data-gis-select="box"]',['select buildings','rectangle selection','矩形选择','框选建筑']],
    ['[data-project-open]',['project','save project','open project','保存项目','打开项目']],
    ['[data-add-data]',['load buildings','import file','add dataset','导入文件','添加建筑数据']],
    ['[data-modal="basemap"]',['background map','imagery','底图','影像']],
    ['[data-open-bookmarks]',['save place','return to place','bookmark','收藏地点','保存视图']]
  ];
  let dialog,input,list,status,toolbarObserver,entries=[],results=[],active=-1,invoker=null,help=null,frame=0;
  const normalized=text=>String(text||'').normalize('NFKC').toLowerCase().replace(/[^\p{L}\p{N}]+/gu,' ').trim();
  const textOf=node=>node?.textContent.trim()||'';
  function collect(){
    const dictionary=root.PortalTranslations?.['zh-CN']||{},english=new Map();
    for(const [source,translated] of Object.entries(dictionary)){
      if(typeof translated!=='string')continue;
      const names=english.get(translated)||[];
      names.push(source);english.set(translated,names);
    }
    const variants=label=>[label,dictionary[label]||'',...(english.get(label)||[])];
    const rows=[],layerActions=new Map();
    for(const menu of document.querySelectorAll(menus)){
      const heading=menu.querySelector(':scope > summary'),popup=menu.querySelector('.toolbar-popover');
      const group=textOf(heading.querySelector('[data-i18n]')||heading);
      for(const button of popup.querySelectorAll('button')){
        const hidden=button.closest('[hidden],[aria-hidden="true"]');
        if(hidden&&popup.contains(hidden))continue;
        const label=textOf(button);if(!label)continue;
        const original=button.dataset.layerActionLabel||label;
        const aliases=keywords.filter(([selector])=>button.matches(selector)).flatMap(([,terms])=>terms);
        const words=[...new Set([...variants(label),...variants(original),...aliases])].map(normalized).filter(Boolean);
        const index=normalized([...words,...variants(group)].join(' '));
        const layerAction=button.dataset.layerAction;
        const existing=layerAction&&layerActions.get(layerAction);
        if(existing){
          existing.words.push(...words);existing.index+=' '+index;
          if(disabled(existing.button)&&!disabled(button))Object.assign(existing,{button,label,group,layerId:button.dataset.layerId});
          continue;
        }
        const row={button,label,group,words,index,layerAction,layerId:button.dataset.layerId};
        rows.push(row);
        if(layerAction)layerActions.set(layerAction,row);
      }
    }
    return rows;
  }
  function ranked(query){
    if(!query)return common.map(selector=>entries.find(row=>row.button.matches(selector))).filter(Boolean);
    const tokens=query.split(' '),matching=[];
    for(const row of entries){
      if(!tokens.every(word=>row.index.includes(word)))continue;
      const score=row.words.includes(query)?0:row.words.some(name=>name.startsWith(query))?1:row.words.some(name=>name.includes(query))?2:3;
      matching.push({row,score});
    }
    return matching.sort((a,b)=>a.score-b.score).map(item=>item.row);
  }
  function disabled(button){return button.disabled||button.getAttribute('aria-disabled')==='true';}
  function reason(button){return button.title||ui('Unavailable for the current input.');}
  function highlight(index,scroll=false){
    active=index;
    [...list.children].forEach((item,i)=>item.setAttribute('aria-selected',String(i===active)));
    const selected=list.children[active];
    if(!selected){input.removeAttribute('aria-activedescendant');return;}
    input.setAttribute('aria-activedescendant',selected.id);
    if(scroll)selected.scrollIntoView({block:'nearest'});
  }
  function render(keep=null){
    const query=normalized(input.value);
    results=ranked(query);
    list.replaceChildren();
    for(const [index,row] of results.entries()){
      const option=document.createElement('li');
      option.id='tool-finder-option-'+index;option.dataset.index=index;
      option.setAttribute('role','option');
      const off=disabled(row.button);
      option.setAttribute('aria-disabled',String(off));
      const label=document.createElement('span');label.textContent=row.label;label.className='finder-name';
      const group=document.createElement('small');group.textContent=row.group;group.className='finder-group';
      option.append(label,group);
      if(off){const why=document.createElement('small');why.textContent=reason(row.button);why.className='finder-reason';option.append(why);}
      list.append(option);
    }
    status.textContent=!query?ui('Common tools'):results.length?ui('Matching tools')+' · '+results.length:ui('No tools match. Try another name or action.');
    input.setAttribute('aria-expanded',String(!!results.length));
    const previous=keep?results.findIndex(row=>row.button===keep.button||row.layerAction&&row.layerAction===keep.layerAction&&row.layerId===keep.layerId):-1;
    highlight(results.length?Math.max(previous,0):-1);
  }
  function refresh(){
    if(!dialog?.open||frame)return;
    frame=root.requestAnimationFrame(()=>{
      frame=0;if(!dialog.open)return;
      const keep=results[active];
      entries=collect();render(keep);
    });
  }
  function activate(index){
    const row=results[index];
    if(!row)return;
    let button=row.button;
    if(!button.isConnected){
      const replacement=collect().find(item=>item.layerAction&&item.layerAction===row.layerAction&&item.layerId===row.layerId);
      if(!replacement){refresh();return;}
      button=replacement.button;
    }
    if(disabled(button)){status.textContent=reason(button);return;}
    const parentHelp=help;
    dialog.close('launch');
    if(parentHelp?.open)parentHelp.close();
    button.click();
  }
  function ensure(){
    if(dialog)return;
    dialog=document.createElement('dialog');
    dialog.id='tool-finder-dialog';dialog.setAttribute('aria-labelledby','tool-finder-title');
    dialog.innerHTML=`<header><h2 id="tool-finder-title" data-i18n>Find a tool</h2><button type="button" data-finder-close aria-label="Close" data-i18n-aria-label>×</button></header>
      <div class="finder-body"><label class="sr-only" for="tool-finder-input" data-i18n>Search tools by name or action</label>
      <input type="search" id="tool-finder-input" role="combobox" aria-autocomplete="list" aria-controls="tool-finder-results" autocomplete="off" spellcheck="false" placeholder="Search tools by name or action" data-i18n-placeholder>
      <p id="tool-finder-status" role="status"></p><ul id="tool-finder-results" role="listbox" aria-label="Matching tools" data-i18n-aria-label></ul></div>`;
    document.body.append(dialog);
    input=dialog.querySelector('input');list=dialog.querySelector('ul');status=dialog.querySelector('[role=status]');
    dialog.querySelector('[data-finder-close]').onclick=()=>dialog.close();
    input.addEventListener('input',()=>{render();list.scrollTop=0;});
    dialog.addEventListener('keydown',event=>{
      if(event.key==='Escape'&&!event.isComposing){
        event.preventDefault();event.stopPropagation();dialog.close();
      }
    });
    input.addEventListener('keydown',event=>{
      if(event.isComposing)return;
      if(event.key==='Enter'){event.preventDefault();activate(active);return;}
      if(!results.length||!['ArrowDown','ArrowUp'].includes(event.key))return;
      event.preventDefault();
      highlight((active+(event.key==='ArrowDown'?1:-1)+results.length)%results.length,true);
    });
    list.addEventListener('mousedown',event=>event.preventDefault());
    list.addEventListener('click',event=>{const row=event.target.closest('[data-index]');if(row)activate(Number(row.dataset.index));});
    toolbarObserver=new MutationObserver(refresh);
    dialog.addEventListener('close',()=>{
      if(dialog.open)return;
      toolbarObserver.disconnect();
      if(dialog.returnValue!=='launch'){
        const target=invoker&&invoker!==document.body&&invoker.isConnected&&invoker.getClientRects().length?invoker:document.querySelector('#workspace-tools-toggle');
        target?.focus({preventScroll:true});
      }
      invoker=null;help=null;
    });
  }
  function open(source){
    if(document.body.classList.contains('map-unavailable'))return;
    ensure();
    if(dialog.open){input.focus();return;}
    const modal=document.querySelector('dialog[open]');
    if(modal&&!modal.querySelector('.launch-help'))return;
    help=modal;invoker=source||document.activeElement;
    root.PortalLayerActions?.refresh();
    entries=collect();
    input.value='';list.scrollTop=0;render();dialog.returnValue='';
    dialog.showModal();input.focus();
    toolbarObserver.observe(document.querySelector('#workspace-tool-groups'),{
      subtree:true,childList:true,characterData:true,attributes:true,attributeFilter:['title','disabled','aria-disabled','hidden']
    });
  }
  function setUpToolbar(){
    const groups=document.querySelector('#workspace-tool-groups'),toggle=document.querySelector('#workspace-tools-toggle');
    const button=groups?.querySelector('[data-find-tool]');
    if(!button||!toggle)return;
    button.setAttribute('aria-keyshortcuts','Control+k Meta+k');
    const small=root.matchMedia('(max-width:700px)');
    // The same button sits beside the open GIS toggle on phones, leaving the menu rows intact.
    function place(){if(small.matches)toggle.after(button);else groups.append(button);}
    function title(){button.title=ui('Find a tool')+' (Ctrl+K / ⌘K)';}
    small.addEventListener('change',place);
    document.addEventListener('portal-language-changed',title);
    place();title();
  }
  if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',setUpToolbar,{once:true});
  else setUpToolbar();
  document.addEventListener('click',event=>{
    const button=event.target.closest('[data-find-tool]');
    if(button)open(button);
  });
  document.addEventListener('keydown',event=>{
    if(event.defaultPrevented||event.isComposing||event.altKey||event.shiftKey||!(event.ctrlKey||event.metaKey)||event.key.toLowerCase()!=='k')return;
    if(document.body.classList.contains('map-unavailable')||event.target.closest('input,textarea,select,[contenteditable="true"]'))return;
    const openDialog=document.querySelector('dialog[open]');
    if(openDialog&&!openDialog.querySelector('.launch-help'))return;
    event.preventDefault();open();
  });
  document.addEventListener('portal-language-changed',refresh);
})(globalThis);
