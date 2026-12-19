/* Display-only edits. Preview changes the renderer, never the source or camera.
   Map styles and the saved Project change only when the user clicks Apply. */
(function(root){
  'use strict';
  const t=(key,values)=>root.PortalI18n?.t(key,values)||key;
  const shapes=new WeakMap(),styled=new WeakSet();
  const palette=['#247465','#366fb1','#7854ae','#bd4874','#d67a29','#e7c448','#263f46','#ffffff'];
  const ramps=[
    ['Green to violet',['#d5e5ca','#6ba98d','#287c80','#56519b']],
    ['Blues',['#eff3ff','#9ecae1','#3182bd','#08519c']],
    ['Yellow to red',['#ffffb2','#fecc5c','#fd8d3c','#bd0026']],
    ['Viridis',['#440154','#31688e','#35b779','#fde725']]
  ];
  const dashPatterns={solid:[1,0],dash:[4,2],dot:[1,2]};
  const lineWidth=layer=>layer.syncNativeStyle?1.1:1.2;
  const ringWidth=layer=>layer.syncNativeStyle?0:1;
  const inMap=layer=>root.PortalLayers?.layers.get(layer.id)===layer&&root.PortalAtlas?.contains(layer.id)!==false;
  const atlasID=()=>root.PortalAtlas?.current()?.id;
  let dialog,edit;
  function geometry(layer){
    if(root.PortalLayers.isRaster(layer))return {raster:true};
    const cfg=layer.cfg,data=layer.data,features=data?.features;
    if(features?.length){
      const old=shapes.get(data);
      if(old?.features===features&&old.count===features.length)return old.value;
      const value={};
      function include(g){
        if(!g)return;
        if(g.type==='GeometryCollection')g.geometries.forEach(include);
        else if(g.type.endsWith('Polygon'))value.polygon=true;
        else if(g.type.endsWith('LineString'))value.line=true;
        else if(g.type.endsWith('Point'))value.point=true;
      }
      for(const f of features){
        include(f.geometry);
        if(value.polygon&&value.point&&value.line)break;
      }
      if(Object.keys(value).length){
        shapes.set(data,{features,count:features.length,value});
        return value;
      }
    }
    if(cfg.driver==='usbf'||cfg.dataRole==='buildings'||cfg.category==='Independent footprints'||
       cfg.type==='viewport'||/^vida-/.test(cfg.id)||cfg.sourceLayer==='building')return {polygon:true};
    // Generic vector tiles may contain more than one kind of geometry.
    return {polygon:true,line:true,point:true};
  }

  // Used by the active renderer and the optional second map in Compare.
  function paint(layer,type){
    const s=layer.symbology||{},opacity=layer.opacity;
    if(type==='raster')return {'raster-opacity':opacity,'raster-contrast':s.contrast??0,'raster-saturation':s.saturation??0};
    const native=!!layer.syncNativeStyle;
    const highlight=(normal,selected)=>native?['case',['==',['get','selected'],true],selected,normal]:normal;
    const color=root.PortalLegend.colorExpression(layer);
    if(type==='fill'||type==='fill-extrusion'){
      return {[type+'-color']:highlight(color,'#8952b3'),[type+'-opacity']:opacity*(s.fill??1)};
    }
    if(type==='line'){
      return {'line-color':highlight(s.outline||color,'#8b3db8'),'line-width':highlight(s.width??lineWidth(layer),Math.max(2.5,(s.width||0)+1)),
        'line-dasharray':dashPatterns[s.dash||'solid'].slice(),'line-opacity':opacity};
    }
    if(type==='circle'){
      return {'circle-color':highlight(color,'#8952b3'),'circle-opacity':opacity,'circle-radius':s.radius??5,
        'circle-stroke-width':s.ring??ringWidth(layer),'circle-stroke-color':s.ringColor||'#ffffff','circle-stroke-opacity':opacity};
    }
    return {};
  }
  function render(layer,style){
    const map=root.portal?.map;
    if(!map)return;
    const l=style?{...layer,...style}:layer;
    for(const id of layer.renderIds){
      const type=map.getLayer(id)?.type;
      if(!type)continue;
      if(l.syncNativeStyle&&id===l.id+'-clusters'){
        map.setPaintProperty(id,'circle-opacity',l.opacity);
        map.setPaintProperty(id,'circle-color',['case',['>',['coalesce',['get','selectedCount'],0],0],'#8952b3',l.color]);
      }else if(l.syncNativeStyle&&id===l.id+'-cell-labels'){
        map.setPaintProperty(id,'text-opacity',l.opacity);
      }else{
        for(const [key,value] of Object.entries(paint(l,type))){
          // A missing dash property means a continuous line in MapLibre.
          if(key==='line-dasharray'&&value[1]===0){
            if(map.getPaintProperty(id,key)!=null)map.setPaintProperty(id,key,null);
          }else map.setPaintProperty(id,key,value);
        }
      }
    }
  }
  function apply(layer){
    if(layer.symbology||styled.has(layer)){
      render(layer);
      if(layer.symbology)styled.add(layer);else styled.delete(layer);
    }
  }
  function el(tag,cls,text){
    const node=document.createElement(tag);
    if(cls)node.className=cls;
    if(text!=null)node.textContent=text;
    return node;
  }
  function action(label,cls,callback){
    const node=el('button',cls,t(label));
    node.type='button';
    node.addEventListener('click',callback);
    return node;
  }
  function title(node,text){
    node.title=text;
    node.setAttribute('aria-label',text);
    return node;
  }
  function swatch(node,layer,kind){
    const s=layer.symbology||{},shape=kind.raster?'image':kind.polygon?'polygon':kind.line?'line':'point';
    const icon=el('i','symbol-swatch symbol-'+shape);
    icon.setAttribute('aria-hidden','true');
    icon.style.opacity=String(layer.opacity);
    if(kind.raster)icon.style.filter='saturate('+(1+(s.saturation??0))+') contrast('+(1+(s.contrast??0))+')';
    else{
      let color=layer.color;
      if(layer.colorMode!=='uniform'){
        const key=root.PortalLegend.forLayer(layer),colors=(key.stops.length?key.stops:key.entries).map(row=>row.color);
        if(colors.length>1)color='linear-gradient(110deg,'+colors.join(',')+')';
      }
      const stroke=shape==='point'?s.ringColor||'#ffffff':s.outline||layer.color;
      const width=shape==='point'?s.ring??ringWidth(layer):s.width??lineWidth(layer);
      if(shape==='point')icon.style.width=icon.style.height=Math.min(22,Math.max(6,2*(s.radius??5)))+'px';
      icon.style.borderColor=stroke;
      icon.style.borderWidth=Math.min(width,5)+'px';
      if(shape!=='point')icon.style.borderStyle=({dash:'dashed',dot:'dotted'})[s.dash]||'solid';
      if(shape!=='line'){
        const sample=el('i');
        sample.style.background=color;
        sample.style.opacity=shape==='polygon'?String(s.fill??1):'1';
        icon.append(sample);
      }
    }
    node.replaceChildren(icon);
  }
  function button(layer){
    const b=action('','layer-symbol-button',event=>{event.stopPropagation();open(layer,b);});
    b.dataset.layerSymbols=layer.id;
    b.setAttribute('aria-haspopup','dialog');
    b.disabled=!!root.PortalReadOnlyMode;
    title(b,t('Edit symbology')+' · '+layer.cfg.name);
    swatch(b,layer,geometry(layer));
    return b;
  }
  function syncButtons(){
    for(const b of document.querySelectorAll('[data-layer-symbols]')){
      const layer=root.PortalLayers?.layers.get(b.dataset.layerSymbols);
      if(layer){
        title(b,t('Edit symbology')+' · '+layer.cfg.name);
        swatch(b,layer,geometry(layer));
      }
    }
  }
  function current(){
    return !!edit&&atlasID()===edit.mapId&&inMap(edit.layer);
  }
  function preview(){
    if(!current()){finish(false);return;}
    const {layer,draft,kind}=edit;
    swatch(dialog.querySelector('.symbols-preview'),{...layer,...draft},kind);
    if(!edit.frame)edit.frame=requestAnimationFrame(()=>{
      if(!edit)return;
      edit.frame=0;
      if(current()){
        styled.add(edit.layer);
        render(edit.layer,edit.draft);
      }
    });
  }
  function finish(save){
    if(!edit)return;
    const {layer,draft,frame}=edit,valid=current();
    edit=null;
    if(frame)cancelAnimationFrame(frame);
    if(dialog.open)dialog.close();
    if(!valid)return;
    if(save){
      if(!Object.keys(draft.symbology).length)draft.symbology=null;
      styled.add(layer);
      root.PortalLayers.setStyle(layer.id,draft);
    }else if(styled.has(layer)){
      render(layer);
      if(!layer.symbology)styled.delete(layer);
    }
  }

  function range(label,key,value,min,max,step,unit='px'){
    const row=el('label','symbols-range'),field=el('input'),output=el('output');
    field.type='range';
    field.min=min;field.max=max;field.step=step;field.value=value;
    field.dataset.symbol=key;
    const display=()=>{output.textContent=field.value+unit;};
    field.oninput=()=>{
      const n=Number(field.value)/(unit==='%'?100:1);
      if(key==='opacity')edit.draft.opacity=n;
      else edit.draft.symbology[key]=n;
      if(key==='fill')dialog.querySelector('[data-symbol=hollow]').checked=n===0;
      display();preview();
    };
    display();
    row.append(el('span','',t(label)),field,output);
    return row;
  }
  function colorInput(label,key,color){
    const input=title(el('input','symbols-color'),t(label));
    input.type='color';
    input.value=color;
    input.dataset.symbol=key;
    input.oninput=()=>{
      if(key==='color')edit.draft.color=input.value;
      else edit.draft.symbology[key]=input.value;
      syncColors();preview();
    };
    return input;
  }
  function syncColors(){
    const {draft}=edit;
    for(const b of dialog.querySelectorAll('[data-symbol-color]'))b.setAttribute('aria-pressed',String(draft.color===b.dataset.symbolColor));
    const outline=dialog.querySelector('[data-symbol=outline]');
    if(outline){
      outline.value=draft.symbology.outline||draft.color;
      dialog.querySelector('[data-symbol=match]').setAttribute('aria-pressed',String(!draft.symbology.outline));
    }
  }
  function uniform(body){
    const bar=el('div','symbols-palette');
    const input=colorInput('Choose custom color','color',edit.draft.color);
    for(const color of palette){
      const choice=title(action('','',()=>{input.value=color;input.oninput();}),t('Color')+' '+color);
      choice.dataset.symbolColor=color;
      choice.style.backgroundColor=color;
      bar.append(choice);
    }
    bar.append(input);
    body.append(bar);
  }
  function gradients(body){
    const bar=el('div','symbols-ramps'),{draft}=edit;
    const stops=draft.colorStops,min=stops[0].value,max=stops.at(-1).value;
    function update(){
      for(const [i,b] of Array.from(bar.querySelectorAll('[data-symbol-ramp]')).entries()){
        b.setAttribute('aria-pressed',String(draft.colorStops.map(p=>p.color).join()===ramps[i][1].join()));
      }
    }
    for(const [name,colors] of ramps){
      const b=title(action('','',()=>{
        draft.colorStops=colors.map((color,i)=>({color,value:i===colors.length-1?max:min+(max-min)*(i/(colors.length-1))}));
        update();preview();
      }),t(name));
      b.dataset.symbolRamp=name;
      b.style.background='linear-gradient(90deg,'+colors.join(',')+')';
      bar.append(b);
    }
    update();
    const bounds=el('div','symbols-bounds');
    for(const n of [min,max])bounds.append(el('span','',n.toLocaleString(undefined,{maximumSignificantDigits:4})+' '+(draft.colorUnit||'')));
    body.append(bar,bounds);
  }
  function colors(body){
    const {layer,draft}=edit,legend=root.PortalLegend;
    const field=el('select'),row=el('label','symbols-row');
    field.dataset.symbol='mode';
    row.append(el('span','',t('Color by')),field);
    const add=(label,value)=>field.add(new Option(t(label),value));
    add('Single color','uniform');
    if(legend.sourceField(layer))add('Footprint source','source');
    const fields=layer.nativeMap?.displayFields||layer.fields||[];
    if(fields.includes('modified'))add('Recorded changes','change');
    if(layer.heightField&&(!layer.nativeMap||fields.includes(layer.heightField)))add('Building height','height');
    const numeric=legend.metricFields(layer).filter(f=>f&&f.length<=500);
    if(numeric.length){
      const group=el('optgroup');
      group.label=t('Numeric field');
      numeric.forEach((f,i)=>group.append(new Option(f,'metric-'+i)));
      field.append(group);
    }
    field.value=draft.colorMode==='metric'?'metric-'+numeric.indexOf(draft.colorField):draft.colorMode;
    if(field.selectedIndex<0)field.value='uniform';
    field.onchange=()=>{
      const value=field.value;
      if(value.startsWith('metric-')){
        const name=numeric[Number(value.slice(7))];
        const style=legend.metricStyle({...layer,colorField:name,colorStops:null,colorUnit:legend.metricUnit(layer,name)});
        if(style)Object.assign(draft,style);else draft.colorMode='uniform';
      }else draft.colorMode=value;
      build();preview();
      dialog.querySelector('[data-symbol=mode]')?.focus({preventScroll:true});
    };
    if(field.options.length>1)body.append(row);
    if(field.value==='uniform')uniform(body);
    else if(field.value.startsWith('metric-'))gradients(body);
    else{
      const key=legend.forLayer({...layer,...draft}),list=el('div','symbols-key');
      for(const item of key.stops.length?key.stops:key.entries){
        const swatch=el('i');swatch.style.backgroundColor=item.color;
        const label=el('span'),status={modified:'Modified records',unchanged:'Unchanged records',unknown:'No recorded status'};
        label.append(swatch,key.stops.length?item.label+' m':key.mode==='change'?t(status[item.key]):item.label);
        list.append(label);
      }
      body.append(list);
    }
  }
  function outline(body){
    const {draft,layer,kind}=edit,s=draft.symbology;
    const row=el('div','symbols-row');
    const label='Outline';
    row.append(el('span','',t(label)));
    const match=action('Match color','symbols-match',()=>{delete s.outline;syncColors();preview();});
    match.dataset.symbol='match';
    if(kind.polygon){
      const toggle=el('label','symbols-hollow'),hollow=el('input');
      hollow.type='checkbox';
      hollow.dataset.symbol='hollow';
      hollow.checked=s.fill===0;
      hollow.onchange=()=>{
        if(hollow.checked){
          edit.previousFill=s.fill||1;s.fill=0;
          if(s.width===0)s.width=lineWidth(layer);
        }else s.fill=edit.previousFill||1;
        dialog.querySelector('[data-symbol=fill]').value=String(s.fill*100);
        dialog.querySelector('[data-symbol=fill]').oninput();
        if(hollow.checked){
          dialog.querySelector('[data-symbol=width]').value=String(s.width??lineWidth(layer));
          dialog.querySelector('[data-symbol=width]').oninput();
        }
      };
      toggle.append(hollow,t('Outline only'));
      row.append(toggle,match,colorInput(label,'outline',s.outline||draft.color));
      body.append(row);
    }
    const style=el('div','symbols-patterns');
    for(const [value,label] of [['solid','Solid'],['dash','Dashed'],['dot','Dotted']]){
      const b=action('','',()=>{
        s.dash=value;
        for(const item of style.children)item.setAttribute('aria-pressed',String(item.dataset.symbolDash===value));
        preview();
      });
      b.setAttribute('aria-pressed',String((s.dash||'solid')===value));
      b.dataset.symbolDash=value;
      b.append(el('i'),t(label));
      style.append(b);
    }
    body.append(range(kind.polygon?'Outline width':'Line width','width',s.width??lineWidth(layer),0,12,0.1),style);
  }
  function build(){
    const {layer,draft,kind}=edit,s=draft.symbology;
    const body=dialog.querySelector('.symbols-body');
    body.replaceChildren();
    if(!layer.visible)body.append(el('p','symbols-note',t('This layer is hidden. Show it on the map to see changes.')));
    if(!kind.raster)colors(body);
    body.append(range('Opacity','opacity',Math.round(draft.opacity*100),0,100,1,'%'));
    if(kind.polygon)body.append(range('Fill opacity','fill',Math.round((s.fill??1)*100),0,100,1,'%'));
    if(kind.polygon||kind.line)outline(body);
    if(kind.point){
      const row=el('div','symbols-row');
      row.append(el('span','',t('Point outline')),colorInput('Point outline','ringColor',s.ringColor||'#ffffff'));
      body.append(range('Point radius','radius',s.radius??5,1,20,0.5),row,range('Point outline width','ring',s.ring??ringWidth(layer),0,8,0.5));
    }
    if(kind.raster){
      body.append(range('Contrast','contrast',Math.round((s.contrast??0)*100),-90,90,1,'%'),
        range('Saturation','saturation',Math.round((s.saturation??0)*100),-100,100,1,'%'));
      if(layer.rasterResource){
        body.append(action('Apply and open raster settings','symbols-more',()=>{finish(true);root.PortalImport.styleRaster(layer);}));
      }
    }
    syncColors();
    if(dialog.open)position();
  }
  function position(){
    dialog.style.top=Math.max(12,Math.min(innerHeight-dialog.offsetHeight-12,edit.top))+'px';
  }
  function reset(){
    const {layer}=edit;
    const source=root.PortalLayers.catalog.find(item=>item.id===layer.cfg.id);
    edit.draft={color:source?.color||layer.cfg.color||'#4b78a1',opacity:0.75,symbology:{},colorMode:'uniform',colorField:null,colorStops:null,colorUnit:''};
    build();preview();
  }
  function create(){
    dialog=el('dialog');
    dialog.id='layer-symbols';
    dialog.setAttribute('aria-labelledby','symbols-title');
    dialog.setAttribute('aria-describedby','symbols-layer');
    dialog.setAttribute('closedby','any');
    dialog.addEventListener('cancel',event=>{event.preventDefault();finish(false);});
    dialog.addEventListener('close',()=>{if(!dialog.open)finish(false);});
    document.body.append(dialog);
  }
  function open(layer,anchor){
    if(!layer||root.PortalReadOnlyMode||!inMap(layer))return false;
    if(edit)finish(false);
    if(!dialog)create();
    const {color,colorMode,colorField,colorStops,colorUnit,opacity,symbology}=layer;
    edit={layer,mapId:atlasID(),kind:geometry(layer),draft:{color,colorMode,colorField,colorUnit,opacity,colorStops:structuredClone(colorStops),symbology:{...symbology}}};
    const head=el('header'),sample=el('span','symbols-preview'),copy=el('div');
    const heading=el('h2','',t('Symbology'));heading.id='symbols-title';
    const name=el('span','',layer.cfg.name);name.id='symbols-layer';name.title=layer.cfg.name;
    copy.append(heading,name);
    head.append(sample,copy,title(action('×','symbols-close',()=>finish(false)),t('Close')));
    const footer=el('footer');
    footer.append(action('Reset style','symbols-reset',reset),action('Cancel','symbols-cancel',()=>finish(false)),action('Apply','symbols-apply',()=>finish(true)));
    dialog.replaceChildren(head,el('div','symbols-body'),footer);
    swatch(sample,layer,edit.kind);
    build();
    dialog.showModal();
    edit.top=(anchor?.getBoundingClientRect()?.top??80)-16;
    position();
    return true;
  }
  root.addEventListener('resize',()=>{if(edit&&dialog.open)position();});
  document.addEventListener('portal-style-changed',syncButtons);
  document.addEventListener('portal-language-changed',syncButtons);
  for(const name of ['portal-atlas-changed','portal-layers-changed']){
    document.addEventListener(name,()=>{if(edit&&!current())finish(false);});
  }
  root.PortalSymbols={apply,paint,button,open};
})(globalThis);
