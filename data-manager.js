/* Public sources and browser-local imports. No uploaded files or credentials. */
(function () {
  'use strict';
  const $ = s => document.querySelector(s);
  const base = 'https://data.source.coop/vida/google-microsoft-osm-open-buildings/pmtiles/';
  const vidaPage = 'https://source.coop/vida/google-microsoft-osm-open-buildings';
  const catalog = [
    {id:'vida-usa',name:'VIDA Buildings · United States',type:'pmtiles',url:base+'by_country/country_iso=USA/USA.pmtiles',sourceLayer:'USA',color:'#287f76',description:'Combined footprints for the US. Start here for a national building layer.',scope:'United States · PMTiles',attribution:'VIDA / Google / Microsoft / OpenStreetMap · ODbL',page:vidaPage,license:'ODbL 1.0',recommended:true},
    {id:'vida-world',name:'VIDA Buildings · Global',type:'pmtiles',url:base+'goog_msft_osm.pmtiles',sourceLayer:'goog_msft_osm_building_footprints',color:'#a16b35',description:'The merged global product in one layer. Overlaps the US layer; use one at a time for comparison.',scope:'Global · PMTiles',attribution:'VIDA / Google / Microsoft / OpenStreetMap · ODbL',page:vidaPage,license:'ODbL 1.0'},
    {id:'usgs-imagery',name:'USGS Orthoimagery',type:'raster',url:'https://basemap.nationalmap.gov/arcgis/rest/services/USGSImageryOnly/MapServer/tile/{z}/{y}/{x}',maxzoom:16,color:'#77785b',description:'The National Map imagery; largely NAIP in the contiguous US. Acquisition dates vary by location.',scope:'United States · imagery tiles',attribution:'USDA, USGS The National Map: Orthoimagery',page:'https://basemap.nationalmap.gov/arcgis/rest/services/USGSImageryOnly/MapServer',license:'See source terms',bounds:[[-125,24],[-66,50]]}
    ,{id:'training-heights',name:'3DBAG sample footprints & heights',type:'geojson',color:'#698aaa',description:'Twenty Dutch training-reference footprints with heights derived from their original roof meshes. A real LoD1 preview, separate from US coverage.',scope:'Netherlands · 20 training samples',attribution:'3DBAG / 3DGI · CC BY 4.0; display heights derived from frozen training roofs',page:'https://docs.3dbag.nl/en/copyright/',license:'CC BY 4.0',load:async()=>{const r=await fetch('./data/models/manifest.json');if(!r.ok)throw Error('Sample index could not load.');const d=await r.json();return {type:'FeatureCollection',features:d.models.filter(m=>m.collection==='training-reference').map(m=>({type:'Feature',id:m.id,geometry:m.footprint,properties:{model_id:m.id,source:'3DBAG training reference',city:m.city,country_iso:'NLD',height_m:m.height_m,height_basis:m.height_basis,data_role:'training_reference',license:'CC BY 4.0'}}))};}}
  ];
  catalog[0].category='VIDA combined & subsets';catalog[1].category='VIDA combined & subsets';
  catalog.push(...['microsoft','osm'].map((source,i)=>({...catalog[0],id:'vida-'+source+'-usa',name:'VIDA US · '+(i?'OpenStreetMap':'Microsoft')+' subset',recommended:false,color:i?'#448a72':'#4e83b5',fixedSource:source,description:'Only '+(i?'OpenStreetMap':'Microsoft')+'-labelled features retained in VIDA’s US merged release. This is a filtered subset, not the complete independent original dataset.'})));
  catalog.push(...PortalPublicSources.catalog);
  const imperviousLayer='Fractional-Impervious-Surface-Native_conus_year_data';
  const imperviousService='https://www.mrlc.gov/geoserver/mrlc_'+imperviousLayer+'/wms';
  catalog.push({
    id:'nlcd-impervious-2025',name:'Annual NLCD · Fractional Impervious Surface (2025)',
    type:'raster',service:'wms',category:'Built environment',color:'#a56078',
    url:imperviousService+'?service=WMS&version=1.1.1&request=GetMap&layers='+imperviousLayer+'&styles=&time=2025-01-01&srs=EPSG:3857&bbox={bbox-epsg-3857}&width=256&height=256&format=image/png&transparent=true',
    bounds:[[-125,24],[-66,50]],tileBounds:[-125,24,-66,50],maxzoom:13,rasterResampling:'nearest',
    scope:'Contiguous United States · 2025 · 30 m',provider:'U.S. Geological Survey',
    searchTerms:'USGS MRLC 不透水地表 硬化地表 不透水面 屋顶 铺装 道路',
    description:'Annual NLCD Collection 1.2 mapped the share of each 30 m cell covered by rooftops, roads and other constructed surfaces in 2025.',
    legendCaption:'Impervious surface · % per 30 m cell',sourceNote:'Compare buildings with surrounding paved land. Each pixel describes a 30 m cell.',
    page:'https://www.usgs.gov/centers/eros/science/annual-nlcd-fractional-impervious-surface',
    sourceUrl:'https://www.mrlc.gov/data/type/fractional-impervious-surface',
    links:[['Original raster data','https://doi.org/10.5066/P94UXNTS']],license:'CC0 1.0 Universal',
    attribution:'U.S. Geological Survey · Annual NLCD Collection 1.2 / MRLC'
  });
  catalog[0].recommended=false;catalog.unshift(PortalUSBF.entry);
  let catalogQuery='';
  const isTiled=l=>l.renderTiled===true||['pmtiles','vector'].includes(l.cfg.type);
  const isRaster=l=>['raster','image','raster-pmtiles'].includes(l.cfg.type)||l.cfg.sourceKind==='raster';
  let api, map, protocol, seq=0, selected=null, active=null, tab='catalog',generation=0,focusRevision=0,focused=null;
  const layers=new Map(), pending=new Map();
  const text = v => {const n=document.createElement('span');n.textContent=String(v);return n.innerHTML.replace(/"/g,'&quot;').replace(/'/g,'&#39;');};
  const uid = () => 'user-data-'+(++seq);
  function message(s,error=false){const el=$('#data-message');el.textContent=s;el.hidden=!s;el.classList.toggle('error',error);}
  function renderBasemapChoices(){
    $('#add-basemap-choices').innerHTML=window.PortalBasemaps.choicesMarkup();
  }
  function sourceTab(t){
    tab=t;
    for(const b of document.querySelectorAll('[data-source-tab]')){
      const active=b.dataset.sourceTab===t;
      b.setAttribute('aria-selected',String(active));b.tabIndex=active?0:-1;
      document.getElementById(b.getAttribute('aria-controls')).hidden=!active;
    }
    if(t==='basemaps')renderBasemapChoices();
    message('');
  }
  function open(t='catalog') {sourceTab(t);if(!$('#data-dialog').open)$('#data-dialog').showModal();renderCatalog();}
  function renderCatalog(){
    const group=c=>c.category||(c.id==='training-heights'?'Research samples':'Reference imagery');
    const matches=(c,category=c.category||'')=>[c.id,c.name,c.provider,c.description,c.scope,c.searchTerms,category,window.PortalI18n?.t(category)].join(' ').toLowerCase().includes(catalogQuery);
    const categories=['Our USBF data','Independent footprints','VIDA combined & subsets','Government data','Built environment','Reference imagery','Research samples'],cards=[];
    function intent(config){
      const layer={cfg:config},purpose=window.PortalLayerPurpose?.describe(layer,{catalog:true});
      const format=purpose?.format||config.type;
      if(config.category==='Built environment'&&isRaster(layer))return {format,kind:'image',label:'Thematic map',action:'Add map overlay',note:config.sourceNote};
      if(isRaster(layer))return {format,kind:'image',label:'Reference imagery',action:'Add imagery',note:'Use this image to see what surrounds the buildings.'};
      if(config.type==='geojson'&&purpose?.kind==='ready')return {format,kind:'ready',label:'Building records included',action:'Add records',note:'After adding this file, open its table to see one row per building.'};
      const source=window.PortalDataSources?.describe(layer);
      const loadable=source?.originalAvailable&&(source.browserLoad||source.nativeLoad);
      const note=loadable
        ? (source.browserLoad?'Choose an area to load records for statistics or download.':'Choose an area to load records with the desktop engine.')
        : 'To count or filter these buildings, import an original data file from the provider.';
      return {format,kind:'preview',label:'Map preview',action:'Add map preview',note,original:loadable?source.format:null};
    }
    const projectIds=new Set(Array.from(layers.values(),l=>l.cfg.id));
    const addedIds=new Set(Array.from(layers.values()).filter(l=>window.PortalAtlas?.contains(l.id)!==false).map(l=>l.cfg.id));
    const actionLabel=(id,action)=>pending.has(id)?'Adding…':addedIds.has(id)?'Added':projectIds.has(id)?'Add to map':action;
    const disabled=id=>pending.has(id)||addedIds.has(id)?' disabled':'';
    for(const category of categories){const entries=catalog.filter(c=>group(c)===category&&matches(c,category));if(!entries.length)continue;
      cards.push('<h3 class="catalog-category" data-i18n>'+text(category)+'</h3>');
      for(const c of entries){
        const purpose=intent(c),id=text(c.id);
        const analysis=purpose.original?'<span class="layer-purpose-badge purpose-ready" data-i18n>Analysis data</span><span class="layer-format" data-i18n-ignore>'+text(purpose.original)+'</span>':'';
        const load=purpose.original&&!window.PortalReadOnlyMode?'<button type="button" class="source-add source-load" id="catalog-load-'+id+'" data-catalog-load="'+id+'" aria-labelledby="catalog-load-'+id+' catalog-name-'+id+'" aria-describedby="catalog-note-'+id+'"'+(pending.has(c.id)?' disabled':'')+' data-i18n>Choose area &amp; load records</button>':'';
        cards.push('<article class="source-card'+(load?' source-with-records':'')+'"><div class="source-card-icon" aria-hidden="true" style="--source-color:'+c.color+'">'+(purpose.kind==='image'?'▧':'▱')+'</div><div class="source-card-copy"><div class="source-card-label">'+text(c.scope)+(c.recommended?' <span data-i18n>Recommended</span>':'')+'</div><h3 id="catalog-name-'+id+'" data-i18n-ignore>'+text(c.name)+'</h3>'+
          '<div class="layer-purpose" data-purpose-kind="'+purpose.kind+'"><div class="layer-purpose-badges"><span class="layer-purpose-badge purpose-'+purpose.kind+'" data-i18n>'+purpose.label+'</span><span class="layer-format" data-i18n-ignore>'+text(purpose.format)+'</span>'+analysis+'</div><p id="catalog-note-'+id+'" data-i18n>'+text(purpose.note)+'</p></div>'+
          '<p>'+text(c.description)+'</p><small class="source-license">'+text(c.license)+'</small><a href="'+c.page+'" target="_blank" rel="noopener" data-i18n>Source &amp; license ↗</a>'+(c.links||[]).map(([name,url])=>' · <a href="'+url+'" target="_blank" rel="noopener">'+text(name)+' ↗</a>').join('')+'</div>'+
          '<button class="source-add" id="catalog-action-'+id+'" data-catalog-add="'+id+'" aria-labelledby="catalog-action-'+id+' catalog-name-'+id+'" aria-describedby="catalog-note-'+id+'"'+disabled(c.id)+' data-i18n>'+actionLabel(c.id,purpose.action)+'</button>'+load+'</article>');
      }
    }
    $('#data-catalog-cards').innerHTML=cards.join('')||'<p class="source-intro" data-i18n>No matching map layers.</p>';
    $('#catalog-resources').innerHTML=PortalPublicSources.resources.filter(c=>matches(c)).map(c=>'<article class="source-card source-resource"><div class="source-card-copy"><div class="source-card-label">'+text(c.scope)+'</div><h3>'+text(c.name)+'</h3><p>'+text(c.description)+'</p><a href="'+c.page+'" target="_blank" rel="noopener" data-i18n>Source &amp; downloads ↗</a></div><span class="resource-badge" data-i18n>Downloads</span></article>').join('');
    $('#sidebar-catalog').innerHTML=categories.map(category=>'<h3 class="catalog-category" data-i18n>'+text(category)+'</h3>'+catalog.filter(c=>group(c)===category).map(c=>'<button class="catalog-entry" data-catalog-add="'+text(c.id)+'"'+disabled(c.id)+'><span class="catalog-swatch" style="background:'+c.color+'"></span><span><strong data-i18n-ignore>'+text(c.name)+'</strong><small>'+text(c.scope)+' · <span data-i18n>'+actionLabel(c.id,intent(c).action)+'</span></small></span></button>').join('')).join('');
  }
  function releaseText(l){const release=l.renderTiled?l.displayRelease:l.release;return release?release.name+' · '+new Date(release.updated).toISOString().replace('T',' ').slice(0,16)+' UTC · '+(window.PortalI18n?.t(l.cfg.releaseRef?.policy==='pinned'?'Pinned release':'Checks every 5 min')||''):'';}
  function metricControls(l){const fields=window.PortalLegend?.metricFields?.(l)||[];if(!fields.length)return '';return '<label class="added-name"><span data-i18n>Numeric field</span><select style="max-width:100%" data-added-metric="'+l.id+'"><option value="" data-i18n>'+('Uniform')+'</option>'+fields.map(field=>'<option data-i18n-ignore value="'+text(field)+'" '+(l.colorMode==='metric'&&l.colorField===field?'selected':'')+'>'+text(field)+'</option>').join('')+'</select></label>';}
  const contentExpanded={display:true,analysis:true};
  const contentSections=[
    {id:'display',title:'Map previews',note:'Pan and zoom to see buildings on the map.',button:'Browse data catalog',attribute:'data-add-data'},
    {id:'analysis',title:'Analysis data',note:'Choose an area to load records for tables, statistics and downloads.',button:'Choose area &amp; load records',attribute:'data-layer-load'}
  ];
  function filterSections(){
    const query=$('#layer-filter').value.toLowerCase();
    for(const section of document.querySelectorAll('[data-layer-content-section]')){
      const rows=Array.from(section.querySelectorAll('[data-added-row]')),matched=rows.filter(row=>!row.hidden).length;
      section.querySelector('[data-layer-section-count]').textContent=query?matched+' / '+rows.length:String(rows.length);
      section.querySelector('[data-layer-section-no-match]').hidden=!query||!rows.length||matched>0;
      section.open=query?true:contentExpanded[section.dataset.layerContentSection];
    }
  }
  function revealLayer(id){
    const layer=layers.get(id);if(!layer)return null;
    const atlas=window.PortalAtlas;
    if(atlas&&!atlas.contains(id)&&!atlas.addLayer(id,atlas.current().id))return null;
    window.PortalProjectContents?.expand('map');
    window.PortalInterface?.revealPanel('sidebar');window.PortalSidebar?.open('layers');
    const filter=$('#layer-filter');if(filter.value){filter.value='';filter.dispatchEvent(new Event('input'));}
    const group=window.PortalLayerPurpose?.section(layer)||'display';contentExpanded[group]=true;const section=$('[data-layer-content-section="'+group+'"]');if(section)section.open=true;
    if(!layer.visible)setStyle(layer.id,{visible:true});active=layer.id;refresh();
    const row=$('[data-added-row="'+layer.id+'"]');row?.scrollIntoView({block:'nearest'});row?.querySelector('[data-layer-activate]')?.focus({preventScroll:true});return layer;
  }
  function contentMarkup(entries){
    const rank=new Map(entries.map((l,i)=>[l.id,i]));
    return (entries.length?'<p class="layer-content-order-note" data-i18n>Both groups can appear on the same map. Use the checkboxes to show or hide layers.</p>':'')+contentSections.map(section=>{
      const rows=entries.filter(l=>(window.PortalLayerPurpose?.section(l)||'display')===section.id);
      const hasRecords=section.id==='analysis'&&rows.some(l=>!window.PortalDataWorkspace?.isArea(l));
      const prompt=hasRecords?'Moving the map keeps these records fixed.':section.note;
      const showActions=!window.PortalReadOnlyMode&&(!rows.length||section.id==='analysis'&&!hasRecords);
      const guide=section.id==='analysis'?'<button type="button" class="text-button" data-layer-count-guide data-i18n>Count records step by step</button>':'';
      const actions=showActions?'<div class="layer-section-empty"><button type="button" '+section.attribute+' data-i18n>'+section.button+'</button>'+guide+'</div>':'';
      return '<details class="layer-content-section" data-layer-content-section="'+section.id+'" '+(contentExpanded[section.id]?'open':'')+'><summary><span id="layer-content-'+section.id+'" data-i18n>'+section.title+'</span><span class="layer-section-count" data-layer-section-count>'+rows.length+'</span></summary><p class="layer-section-note" data-i18n>'+prompt+'</p><div class="layer-section-rows">'+actions+rows.map(l=>layerRow(l,rank.get(l.id),entries.length)).join('')+'<p class="layer-section-no-match" data-layer-section-no-match hidden data-i18n>No matching layers in this section.</p></div></details>';
    }).join('');
  }
  document.addEventListener('toggle',e=>{const section=e.target;if(section.matches?.('[data-layer-content-section]')&&!$('#layer-filter')?.value)contentExpanded[section.dataset.layerContentSection]=section.open;},true);
  document.addEventListener('click',e=>{
    const jump=e.target.closest('[data-layer-jump]');
    if(!jump)return;
    const section=$('[data-layer-content-section="'+jump.dataset.layerJump+'"]');
    if(!section)return;
    section.open=true;
    const heading=section.querySelector('summary');
    heading.focus({preventScroll:true});
    const panel=$('#layers-panel'),nav=jump.closest('.layer-group-nav');
    const padding=parseFloat(getComputedStyle(panel).paddingTop)||0;
    const top=panel.getBoundingClientRect().top+padding+nav.getBoundingClientRect().height+4;
    panel.scrollTop+=heading.getBoundingClientRect().top-top;
  });
  document.addEventListener('click',e=>{
    if(window.PortalReadOnlyMode)return;
    if(e.target.closest('[data-layer-count-guide]'))return window.PortalTaskGuides?.open('count');
    const button=e.target.closest('[data-catalog-load],[data-layer-load]');
    if(!button)return;
    const id=button.dataset.catalogLoad;
    const activeLayer=layers.get(active);
    const layer=id?Array.from(layers.values()).find(l=>l.cfg.id===id):activeLayer;
    const source=window.PortalDataSources?.describe(id?catalog.find(c=>c.id===id):layer);
    const preview=layer&&source?.kind==='provider'&&source.originalAvailable;
    const options=preview?{layer,prepareRecords:true}:{sourceId:'catalog:'+(id||'usbf-live')};
    if(id)$('#data-dialog').close();
    window.PortalDataWorkspace.open({...options,focus:id||preview?'area':'source',execution:source?.nativeLoad&&!source.browserLoad?'native':'browser'});
  });
  function layerRow(l,index,total){return '<article class="added-row layer-row" data-added-row="'+l.id+'"><div class="added-main"><input type="checkbox" data-added-toggle="'+l.id+'" aria-label="Show '+text(l.cfg.name)+'" '+(l.visible?'checked':'')+'><span class="catalog-swatch" style="background:'+l.color+'"></span><button class="layer-activate '+(active===l.id?'active':'')+'" data-layer-activate="'+l.id+'" data-i18n-ignore>'+text(l.cfg.name)+'</button><button data-added-remove="'+l.id+'" title="Remove layer" aria-label="Remove '+text(l.cfg.name)+'" data-i18n-title>×</button></div>'+'<p class="layer-stack-position"><span data-i18n>Map order</span> <b data-layer-stack-position="'+l.id+'">'+(index+1)+'</b></p>'+(window.PortalLayerPurpose?.markup(l)||'')+'<details class="layer-details"><summary data-i18n>Layer settings</summary><p data-i18n-system class="added-state '+(l.error?'error':'')+'">'+text(l.viewNote||(l.error?'Tile request failed. Check the source or retry.':l.loaded?'Connected · '+l.cfg.type.toUpperCase():'Loading map tiles…'))+'</p><div class="added-actions"><button data-added-zoom="'+l.id+'" data-i18n>Zoom to layer</button>'+(l.error?'<button data-added-retry="'+l.id+'" data-i18n>Retry</button>':'')+'<button data-added-info="'+l.id+'" data-i18n>Details</button>'+(l.rasterResource?'<button data-raster-style="'+l.id+'" data-i18n>Raster style</button>':'')+''+(l.checkUpdates?'<button data-i18n data-added-update="'+l.id+'" '+(l.checkingRelease?'disabled':'')+'>'+(l.checkingRelease?'Refreshing…':'Refresh data')+'</button>':'')+'</div><div class="layer-order-actions"><button data-layer-up="'+l.id+'" '+(index===0?'disabled':'')+' aria-label="Move '+text(l.cfg.name)+' up" data-i18n>Move up</button><button data-layer-down="'+l.id+'" '+(index===total-1?'disabled':'')+' aria-label="Move '+text(l.cfg.name)+' down" data-i18n>Move down</button></div><label class="added-name" data-i18n>Name<input data-added-name="'+l.id+'" maxlength="100" value="'+text(l.cfg.name)+'"></label><label class="added-color" data-i18n>Color<input type="color" data-added-color="'+l.id+'" value="'+l.color+'"></label>'+metricControls(l)+(releaseText(l)?'<p class="added-release">'+text(releaseText(l))+'</p>':'')+(l.releaseWarning?'<p data-i18n-system class="added-state error">'+text(l.releaseWarning)+'</p>':'')+'<label class="added-opacity" data-i18n>Opacity<input type="range" min="0" max="100" value="'+Math.round(l.opacity*100)+'" data-added-opacity="'+l.id+'" aria-label="'+text(l.cfg.name)+' opacity"><output>'+Math.round(l.opacity*100)+'%</output></label></details></article>';}
  function refresh(){
    if(!map)return;syncOrder();
    const entries=Array.from(layers.values()).filter(l=>window.PortalAtlas?.contains(l.id)!==false).reverse();
    if(!entries.some(l=>l.id===active))active=entries[0]?.id||null;
    $('.layer-group-nav').hidden=!entries.length;
    if(!$('#layer-filter').value)for(const section of document.querySelectorAll('[data-layer-content-section]'))contentExpanded[section.dataset.layerContentSection]=section.open;
    $('#added-layers').innerHTML=contentMarkup(entries);
    if(window.PortalLayerActions)for(const l of entries){const row=$('[data-added-row="'+l.id+'"]');row.querySelector('.added-actions').innerHTML=PortalLayerActions.markupProfile(l,{surface:'sidebar'});row.querySelector('.layer-order-actions').innerHTML=PortalLayerActions.markup(l,{ids:['up','down'],legacyAdded:true});const removeButton=row.querySelector('[data-added-remove]');removeButton.dataset.layerAction='remove';removeButton.dataset.layerId=l.id;
      if(window.PortalAtlas){removeButton.title=window.PortalI18n?.t('Remove from map')||'Remove from map';removeButton.setAttribute('aria-label',removeButton.title+' · '+l.cfg.name);}
    }
    const demo=['footprints','original','height','lod2'].filter(k=>$('#layer-'+k).checked).length;
    $('#layer-count').textContent=entries.length+demo;
    $('#data-workspace-label').textContent=entries.length?entries.length+' added '+(entries.length===1?'layer':'layers'):(demo?'Synthetic demo layers':'No data layers added');
    $('#data-badge b').textContent=entries.length?'ADDED DATA':demo?'SYNTHETIC DEMO':'ADD A DATA LAYER';
    $('#map-data-context').textContent=entries.length?'Added data':demo?'Synthetic demo':'Reference map';
    const visible=entries.filter(x=>x.visible);
    if(visible.length){$('#legend-card').hidden=false;PortalLegend.render(visible,$('.legend-body'));if(demo)$('.legend-body').insertAdjacentHTML('beforeend','<p data-i18n>Synthetic demo overlays also visible</p>');}
    else if(!demo)$('#legend-card').hidden=true;
    const filter=$('#layer-filter');if(filter.value)filter.dispatchEvent(new Event('input'));filterSections();
    renderCatalog();document.dispatchEvent(new CustomEvent('portal-layers-changed'));
  }
  function attributePreview(value){const raw=value===null?'Not provided':typeof value==='object'?JSON.stringify(value):String(value),shortened=raw.length>1800;return text(shortened?raw.slice(0,1800)+'…':raw)+(shortened?'<small class="feature-notice" data-i18n>Preview shortened. Download the data for the full value.</small>':'');}
  function https(raw){let u;try{u=new URL(raw);}catch(e){throw Error('Enter a complete HTTPS URL.');}if(u.protocol!=='https:'||u.username||u.password)throw Error('Use a public HTTPS URL without embedded credentials.');return u.href;}
  function timeout(p){let timer;return Promise.race([p,new Promise((_,reject)=>{timer=setTimeout(()=>reject(Error('The source did not respond within 30 seconds. Please retry.')),30000);})]).finally(()=>clearTimeout(timer));}
  async function readJSON(url){const controller=new AbortController(),timer=setTimeout(()=>controller.abort(),30000);try{
    const res=await fetch(url,{signal:controller.signal,credentials:'omit'});if(!res.ok)throw Error('Source returned HTTP '+res.status+'.');
    const limit=20*1024*1024;if(Number(res.headers.get('content-length'))>limit)throw Error('GeoJSON exceeds 20 MB. Use tiled data for larger layers.');
    const reader=res.body.getReader(),parts=[];let length=0;
    while(true){const {value,done}=await reader.read();if(done)break;length+=value.length;if(length>limit){await reader.cancel();throw Error('GeoJSON exceeds 20 MB. Use tiled data for larger layers.');}parts.push(value);}
    return JSON.parse(await new Blob(parts).text());
  }finally{clearTimeout(timer);}}
  function geojson(data){
    if(data&&data.type==='Feature')data={type:'FeatureCollection',features:[data]};
    const nativePreview=data?.provenance?.geometryQuality==='bounded-native-preview'&&data.provenance.spatialEligible===false;
    if(!data||data.type!=='FeatureCollection'||!Array.isArray(data.features)||!data.features.length&&!nativePreview)throw Error('Choose a nonempty GeoJSON FeatureCollection or Feature.');
    if(!data.features.length&&nativePreview)return {data,bounds:null};
    if(data.features.length>50000)throw Error('Use PMTiles for more than 50,000 features.');
    const bounds=[[180,90],[-180,-90]];let positions=0;
    function coord(c,depth){if(!Array.isArray(c)||!c.length)throw Error('Invalid GeoJSON coordinates.');if(depth){c.forEach(x=>coord(x,depth-1));return;}if(c.length<2||!c.every(Number.isFinite)||Math.abs(c[0])>180||Math.abs(c[1])>90)throw Error('GeoJSON must use WGS84 longitude / latitude.');bounds[0][0]=Math.min(bounds[0][0],c[0]);bounds[0][1]=Math.min(bounds[0][1],c[1]);bounds[1][0]=Math.max(bounds[1][0],c[0]);bounds[1][1]=Math.max(bounds[1][1],c[1]);if(++positions>1000000)throw Error('Too many coordinates; use tiled data.');}
    function shape(g){const c=g.coordinates,line=p=>{if(!Array.isArray(p)||p.length<2)throw Error('A line needs at least two positions.');},ring=p=>{if(!Array.isArray(p)||p.length<4||!Array.isArray(p[0])||!Array.isArray(p[p.length-1])||p[0].length!==p[p.length-1].length||p[0].some((v,i)=>v!==p[p.length-1][i]))throw Error('A polygon ring needs at least four positions with matching start and end coordinates.');};if(g.type==='LineString')line(c);if(g.type==='MultiLineString')c.forEach(line);if(g.type==='Polygon')c.forEach(ring);if(g.type==='MultiPolygon')c.forEach(p=>p.forEach(ring));}
    function geom(g){if(!g)return;const depth={Point:0,MultiPoint:1,LineString:1,MultiLineString:2,Polygon:2,MultiPolygon:3};if(g.type==='GeometryCollection'){if(!Array.isArray(g.geometries))throw Error('Invalid geometry collection.');g.geometries.forEach(geom);}else if(Object.hasOwn(depth,g.type)){coord(g.coordinates,depth[g.type]);shape(g);}else throw Error('Unsupported GeoJSON geometry.');}
    data.features.forEach(f=>{if(!f||f.type!=='Feature')throw Error('Invalid GeoJSON feature.');if(f.properties!==undefined&&f.properties!==null&&(typeof f.properties!=='object'||Array.isArray(f.properties)))throw Error('Feature attributes must be an object or null.');if(f.id!==undefined&&!(typeof f.id==='string'||typeof f.id==='number'&&Number.isFinite(f.id)))throw Error('Feature identifiers must be text or finite numbers.');geom(f.geometry);});if(!positions&&!nativePreview)throw Error('No geometry to display.');
    return {data,bounds:positions?bounds:null};
  }
  async function add(cfg,options={}) {
    if(!map){message('The map is still loading. Please try again shortly.',true);return;}
    const key=cfg.id||cfg.url;if(pending.has(key))return;
    function reuse(l,warning){
      const atlas=window.PortalAtlas;
      if(options.restore||!atlas||atlas.contains(l.id)){message(warning);return;}
      if(!atlas.addLayer(l.id,atlas.current().id))return;
      $('#data-dialog').close();
      $('#tab-layers').click();
      window.PortalProjectContents?.expand('map');
      $('#status-message').textContent='Added '+l.cfg.name;
      return l;
    }
    const existing=!options.allowDuplicate&&Array.from(layers.values()).find(l=>cfg.id?l.cfg.id===cfg.id:l.cfg.url===cfg.url&&l.cfg.sourceLayer===cfg.sourceLayer);
    if(existing)return reuse(existing,'This layer is already in the map.');
    const request=Symbol(key),startGeneration=generation;pending.set(key,request);renderCatalog();message('Connecting to '+cfg.name+'…');let l;
    try{
      const id=uid();l={id,cfg:{...cfg},color:cfg.color||'#4b78a1',opacity:options.opacity??.75,visible:options.visible!==false,renderIds:[],fields:[],bounds:cfg.bounds,loaded:false,error:false,filters:{},colorMode:options.colorMode||'uniform',colorField:options.colorField??cfg.colorField??null,colorStops:options.colorStops??cfg.colorStops??null,colorUnit:options.colorUnit??cfg.colorUnit??'',sourceFilter:options.sourceFilter||'',minArea:options.minArea||0,heightField:cfg.allowHeight===false?null:options.heightField||cfg.heightField||null};l.setData=data=>{const display=PortalSourceFeatures.prepare(l,data);map.getSource(l.id)?.setData(display);return display;};let source;
      if(cfg.type==='pmtiles'){
        if(!window.pmtiles)throw Error('PMTiles support could not load. Reload the page.');
        const archive=cfg.localArchive||new pmtiles.PMTiles(https(cfg.url)),url=archive.source.getKey();const [header,meta]=await timeout(Promise.all([archive.getHeader(),archive.getMetadata()]));
        if(![1,2,3,4,5].includes(header.tileType))throw Error('This archive has an unsupported PMTiles tile type.');
        const names=(meta.vector_layers||[]).map(v=>v.id);let sourceLayer=cfg.sourceLayer||names[0];
        if(header.tileType===1&&!cfg.sourceLayer&&names.length>1)throw Error('This archive has multiple source layers. Enter one of: '+names.slice(0,12).join(', ')+(names.length>12?'…':''));
        if(header.tileType===1&&(!sourceLayer||!names.includes(sourceLayer)))throw Error('Source layer not found. Available: '+names.slice(0,12).join(', '));
        const same=!options.allowDuplicate&&Array.from(layers.values()).find(x=>x.cfg.url===url&&x.cfg.sourceLayer===sourceLayer&&x.cfg.fixedSource===cfg.fixedSource);
        if(same)return reuse(same,'This source layer is already in the map.');
        l.fields=Object.keys((meta.vector_layers||[]).find(x=>x.id===sourceLayer)?.fields||{});l.cfg.sourceLayer=sourceLayer;l.bounds=[[header.minLon,header.minLat],[header.maxLon,header.maxLat]];protocol.add(archive);l.cfg.analysisQuality='render-tiles';l.cfg.sourceKind=header.tileType===1?'vector':'raster';if(header.tileType!==1){l.cfg.type='raster-pmtiles';l.cfg.sourceLayer=undefined;}if(cfg.localArchive)l.stop=()=>protocol.tiles.delete(url);
        source={type:header.tileType===1?'vector':'raster',url:'pmtiles://'+url,attribution:text(cfg.attribution||'User-added PMTiles'),...(header.tileType===1?{}:{tileSize:Number(meta.tileSize)||256})};
      }else if(cfg.type==='vector'){
        if(!cfg.sourceLayer)throw Error('Enter the vector tile source-layer name.');https(cfg.url);if(!cfg.tilejson&&!['{z}','{x}','{y}'].every(k=>cfg.url.includes(k)))throw Error('Vector XYZ URL must contain {z}, {x} and {y}.');l.fields=cfg.fields||[];source=cfg.tilejson?{type:'vector',url:cfg.url,attribution:text(cfg.attribution||'User-supplied vector tiles')}:{type:'vector',tiles:[cfg.url],minzoom:0,maxzoom:cfg.maxzoom??19,attribution:text(cfg.attribution||'User-supplied vector tiles')};
      }else if(cfg.type==='viewport'){
        l.data=PortalPublicSources.empty();l.fields=cfg.fields||[];source={type:'geojson',data:PortalSourceFeatures.prepare(l,l.data),attribution:text(cfg.attribution||'User-supplied vector tiles')};
        if(cfg.driver==='usbf'){
          const connection=await PortalUSBF.prepare(l),display=connection.display;
          if(display){
            if(!window.pmtiles)throw Error('Map tiles could not load. Reload the page.');
            const archive=new pmtiles.PMTiles(display.url),[header,metadata]=await timeout(Promise.all([archive.getHeader(),archive.getMetadata()]));
            if(header.tileType!==1||!(metadata.vector_layers||[]).some(layer=>layer.id===display.source_layer))throw Error('The building map has no supported footprint layer.');
            protocol.add(archive);l.cfg.sourceLayer=display.source_layer;l.cfg.sourceKind='vector';
            source={type:'vector',url:'pmtiles://'+display.url,attribution:text(cfg.attribution||'USBF / opengeos')};
          }
        }
      }else if(cfg.type==='geojson'){
        const valid=geojson(cfg.data||(cfg.load?await cfg.load():await readJSON(https(cfg.url))));l.data=valid.data;l.fields=Array.from(new Set(l.data.features.flatMap(f=>Object.keys(f.properties||{}))));l.bounds=valid.bounds;if(l.data.analysis?.operation||l.data.provenance?.geometryQuality==='derived-source-geometry'){l.cfg.allowHeight=false;l.heightField=null;}source={type:'geojson',data:PortalSourceFeatures.prepare(l,l.data),attribution:text(cfg.attribution||'User-added GeoJSON')};
      }else if(cfg.type==='image'){
        if(!Array.isArray(cfg.coordinates)||cfg.coordinates.length!==4||!cfg.coordinates.every(p=>Array.isArray(p)&&p.length===2&&p.every(Number.isFinite)&&Math.abs(p[0])<=180&&Math.abs(p[1])<=85.05113))throw Error('Raster corners must use valid Web Mercator display bounds.');
        source={type:'image',url:cfg.imageURL,coordinates:cfg.coordinates};l.cfg.sourceKind='raster';l.cfg.analysisQuality='display-raster';l.viewNote=cfg.sourceNote||'Georeferenced raster preview';l.stop=()=>cfg.cleanup?.();
      }else if(cfg.type==='raster'){
        https(cfg.url);if(cfg.service==='wms'?!cfg.url.includes('{bbox-epsg-3857}'):!['{z}','{x}','{y}'].every(k=>cfg.url.includes(k)))throw Error('XYZ needs {z}, {x}, {y}; WMS needs {bbox-epsg-3857}.');
        source={type:'raster',tiles:[cfg.url],tileSize:256,maxzoom:cfg.maxzoom??19,...(cfg.tileBounds?{bounds:cfg.tileBounds}:{}),attribution:text(cfg.attribution||'User-added raster tiles')};
      }else throw Error('Unsupported data type.');
      if(startGeneration!==generation)throw Error('The map changed before this layer finished opening.');
      map.addSource(id,source);layers.set(id,l);active=id;
      const before=isRaster(l)?(map.getStyle().layers.find(x=>!x.id.startsWith('base-')&&x.id!=='background')||{}).id:'measure-line';
      function insert(spec){map.addLayer({...spec,id:id+'-'+spec.type,source:id,...(l.cfg.driver==='usbf'&&l.cfg.type==='viewport'&&!l.renderTiled?{minzoom:14}:{}),layout:{visibility:l.visible?'visible':'none'},...(isTiled(l)?{'source-layer':l.cfg.sourceLayer}:{})},before);l.renderIds.push(id+'-'+spec.type);if(spec.filter)l.filters[id+'-'+spec.type]=spec.filter;}
      if(isRaster(l))insert({type:'raster',paint:{'raster-opacity':l.opacity,...(cfg.rasterResampling?{'raster-resampling':cfg.rasterResampling}:{})}});
      else{
        insert({type:'fill',filter:['==',['geometry-type'],'Polygon'],paint:{'fill-color':l.color,'fill-opacity':l.opacity}});
        insert({type:'line',filter:['in',['geometry-type'],['literal',['Polygon','LineString']]],paint:{'line-color':l.color,'line-width':1.2,'line-opacity':l.opacity}});
        insert({type:'circle',filter:['==',['geometry-type'],'Point'],paint:{'circle-color':l.color,'circle-radius':5,'circle-opacity':l.opacity,'circle-stroke-width':1,'circle-stroke-color':'#ffffff'}});
      }
      if(l.colorMode==='metric'){const style=window.PortalLegend?.metricStyle?.(l);if(style)Object.assign(l,style);else l.colorMode='uniform';}if(!isRaster(l)){l.heightField=l.cfg.allowHeight===false?null:l.heightField||['height_m','height','render_height'].find(f=>l.fields.includes(f))||null;if(l.heightField){insert({type:'fill-extrusion',filter:['all',['==',['geometry-type'],'Polygon'],['>', ['coalesce',['to-number',['get',l.heightField]],0],0]],paint:{'fill-extrusion-color':l.color,'fill-extrusion-height':['coalesce',['to-number',['get',l.heightField]],0],'fill-extrusion-opacity':l.opacity}});}applyStyle(l);}
      if(!options.restore){api.clearSelection();selected=null;['footprints','original','height','lod2'].forEach(k=>{const c=$('#layer-'+k);if(c.checked){c.checked=false;c.dispatchEvent(new Event('change'));}});$('#welcome-card').hidden=true;$('#tab-layers').click();window.PortalProjectContents?.expand('map');}
      if(cfg.type==='viewport'){l.onDataChanged=()=>{if(selected?.layer!==l.id)return;const fresh=l.featureById?.get(String(selected.feature.properties?.usbf_id));if(fresh)inspect(l,fresh,{origin:'refresh'});else if(!l.renderTiled){clearExternalSelection();api.clearSelection();}};PortalPublicSources.attach(l,map,refresh);}
      refresh();api.saveView();$('#status-message').textContent='Added '+cfg.name;message('Added '+cfg.name+'.');if(!options.restore)$('#data-dialog').close();return l;
    }catch(e){if(l){l.stop?.();l.renderIds.forEach(id=>{if(map.getLayer(id))map.removeLayer(id);});if(map.getSource(l.id))map.removeSource(l.id);layers.delete(l.id);}message(e.message||'Unable to add this source. Check its URL and browser access.',true);if(options.throwOnError)throw e;}
    finally{if(pending.get(key)===request)pending.delete(key);renderCatalog();}
  }
  // Reconnect the existing renderer. Deleting/re-adding would invalidate other maps' references.
  async function retry(id){
    const l=layers.get(id),source=l&&map.getSource(id);
    if(!l||!l.error)return l;
    if(!source)throw Error('Source unavailable');
    l.error=false;
    try{
      if(l.cfg.type==='viewport'&&!l.renderTiled&&l.cfg.driver!=='usbf'&&l.reload)await l.reload();
      else if(source.updateImage&&l.cfg.imageURL)source.updateImage({url:l.cfg.imageURL,coordinates:l.cfg.coordinates});
      else if(source.setData&&l.data)l.setData(l.data);
      else{
        const config=source.serialize();
        if(source.setUrl&&config.url)source.setUrl(config.url);
        else if(source.setTiles&&config.tiles)source.setTiles(config.tiles);
        else throw Error('Source unavailable');
      }
      return l;
    }catch(error){l.error=true;throw error;}
    finally{if(layers.get(id)===l)refresh();}
  }
  function zoom(l){if(l.bounds)map.fitBounds(l.bounds,{padding:55,maxZoom:17,duration:0});else message('This source does not provide an extent.');}
  function featureBounds(f){
    let bounds;
    try{if(!f?.geometry)throw Error();const value={type:'Feature',properties:{},geometry:f.geometry};turf.coordEach(value,c=>{if(!Number.isFinite(c[0])||!Number.isFinite(c[1])||Math.abs(c[0])>180||Math.abs(c[1])>90)throw Error();});bounds=turf.bbox(value);}catch{throw Error('This record has no usable map geometry.');}
    if(bounds.length!==4||!bounds.every(Number.isFinite)||bounds[0]>bounds[2]||bounds[1]>bounds[3]||bounds[0]<-180||bounds[2]>180||bounds[1]<-90||bounds[3]>90)throw Error('This record has no usable map geometry.');
    return bounds;
  }
  function locateFeature(l,f){
    if(!map)throw Error('The map is not ready.');
    if(l&&layers.get(l.id)!==l)throw Error('Data changed. Select the feature again.');
    const feature=l?sourceFeature(l,f):f,b=featureBounds(feature),properties=$('#properties'),wasHidden=properties.hidden;
    if(l&&!l.visible)setStyle(l.id,{visible:true});focusFeature(l,feature,{origin:'locate'});
    if(!l||wasHidden||map.getContainer().clientWidth<650)properties.hidden=true;
    return fitFeatureBounds(b,19);
  }
  function fitFeatureBounds(b,maxZoom=18){
    map.resize();
    const viewport=map.getContainer().getBoundingClientRect(),padding={top:35,right:35,bottom:35,left:35};
    const table=$('#attribute-table'),panels=[[$('#properties'),'right'],[table,'bottom'],[$('#data-workspace-panel.dw-map-pick'),'bottom'],[$('#native-result-table'),'bottom'],[$('#sidebar'),'left']];
    for(const [panel,edge]of panels){if(!panel||panel.hidden||!panel.getClientRects().length)continue;const r=panel.getBoundingClientRect();if(r.right<=viewport.left||r.left>=viewport.right||r.bottom<=viewport.top||r.top>=viewport.bottom)continue;
      if(edge==='bottom')padding.bottom=Math.max(padding.bottom,viewport.bottom-r.top+20);
      else if(edge==='right')padding.right=Math.max(padding.right,viewport.right-r.left+20);
      else padding.left=Math.max(padding.left,r.right-viewport.left+20);
    }
    const width=Math.max(1,viewport.width-80),height=Math.max(1,viewport.height-80),horizontal=padding.left+padding.right,vertical=padding.top+padding.bottom;
    if(horizontal>width){padding.left*=width/horizontal;padding.right*=width/horizontal;}
    if(vertical>height){padding.top*=height/vertical;padding.bottom*=height/vertical;}
    map.fitBounds([[b[0],b[1]],[b[2],b[3]]],{padding,maxZoom,duration:0});
    return true;
  }
  function remove(id){const l=layers.get(id);if(!l)return;l.stop?.();if(selected&&selected.layer===id){clearExternalSelection();api.clearSelection();}l.renderIds.forEach(k=>map.removeLayer(k));map.removeSource(id);layers.delete(id);refresh();api.saveView();}
  function opacity(l,v){l.opacity=v;if(l.syncNativeStyle){l.syncNativeStyle();api.saveView();return;}l.renderIds.forEach(id=>{const type=map.getLayer(id).type;map.setPaintProperty(id,type+'-opacity',v);});l.syncCoverageStyle?.();PortalLegend.render(Array.from(layers.values()).reverse().filter(l=>l.visible),$('.legend-body'));api.saveView();}
  function beginFeatureFocus(){return ++focusRevision;}
  function isFeatureFocusCurrent(token){return token===focusRevision;}
  function publishFocus(l,f,options={}){focused=f?{layerId:l?.id||null,feature:f,origin:options.origin||'map',jobId:l?.cfg?.nativeSource?.jobId||options.jobId||null,focusToken:focusRevision}:null;document.dispatchEvent(new CustomEvent('portal-feature-focused',{detail:focused||{layerId:null,feature:null,origin:'clear',focusToken:focusRevision}}));}
  function clearExternalSelection(){beginFeatureFocus();selected=null;focused=null;if(api)api.clearSelection();if(map?.getSource('inventory-selection'))map.getSource('inventory-selection').setData({type:'FeatureCollection',features:[]});document.dispatchEvent(new CustomEvent('portal-selection-changed'));publishFocus(null,null);}
  function focusFeature(l,f,options={}){
    if(l)return inspect(l,f,options);
    if(!f||options.focusToken!==undefined&&!isFeatureFocusCurrent(options.focusToken))return false;
    if(options.focusToken===undefined)beginFeatureFocus();api.clearSelection();selected=null;
    map.getSource('inventory-selection')?.setData({type:'FeatureCollection',features:f.geometry?[{type:'Feature',properties:{},geometry:f.geometry}]:[]});
    publishFocus(null,f,options);document.dispatchEvent(new CustomEvent('portal-selection-changed'));return true;
  }
  function inspect(l,f,options={}){
    if(!l||layers.get(l.id)!==l||options.focusToken!==undefined&&!isFeatureFocusCurrent(options.focusToken))return false;
    f=sourceFeature(l,f);if(!f){$('#status-message').textContent='Data changed. Select the feature again.';return false;}
    const propertiesWereHidden=$('#properties').hidden;if(options.focusToken===undefined)beginFeatureFocus();api.clearSelection();active=l.id;selected={layer:l.id,feature:f};if(map.getSource('inventory-selection'))map.getSource('inventory-selection').setData({type:'FeatureCollection',features:[{type:'Feature',properties:{},geometry:f.geometry}]});$('#properties').hidden=options.origin==='table'?propertiesWereHidden:false;$('#welcome-card').hidden=true;
    const props=f.properties||{},friendly=window.PortalExplorer?.renderFeature(l,f);$('#properties-content').innerHTML=friendly||'<span class="eyebrow">'+text(isTiled(l)?'TILED FEATURE':'ADDED DATA')+'</span><h2 class="feature-id">'+text(l.cfg.name)+'</h2><dl class="feature-properties">'+Object.entries(props).slice(0,80).map(([k,v])=>'<div><dt>'+text(k)+'</dt><dd>'+attributePreview(v)+'</dd></div>').join('')+'</dl><button class="feature-action" data-feature-zoom data-i18n>Zoom to feature</button>'+(props.model_id?'<button class="feature-action" data-model-id="'+text(props.model_id)+'" data-i18n>Open this 3D sample</button>':'')+'<p class="feature-notice">'+(isTiled(l)?'Tile geometry may be simplified or clipped. Use the source dataset for complete building geometries.':text(window.PortalNativeResults?.isExact(f)?'Original attributes and complete geometry read from the local result file.':l.cfg.sourceNote||'Attributes are shown as supplied by this data source.'))+'</p>'+(l.cfg.type==='geojson'&&!l.cfg.nativeSource?'<button class="feature-action" data-added-export="'+l.id+'" data-i18n>Export this GeoJSON layer</button>':'')+(l.cfg.page?'<a class="source-detail-link" target="_blank" rel="noopener" href="'+text(l.cfg.page)+'" data-i18n>Source data &amp; license ↗</a>':'');
    $('#status-message').textContent='Feature selected · '+l.cfg.name;setTimeout(()=>map.resize(),10);document.dispatchEvent(new CustomEvent('portal-selection-changed'));publishFocus(l,f,options);return true;
  }
  function sourceFeature(l,f){if(window.PortalNativeResults?.isExact(f))return f;if(l?.nativeMap&&f?.source===l.id)return f;if(l?.renderTiled)return f;return ['geojson','viewport'].includes(l?.cfg?.type)?PortalSourceFeatures.resolve(l,f):f;}
  function identify(e){if(window.PortalNativeResults?.identify(e))return true;const ids=Array.from(layers.values()).filter(l=>l.visible&&!isRaster(l)).flatMap(l=>l.renderIds);if(!ids.length)return false;const hits=map.queryRenderedFeatures(e.point,{layers:ids});if(!hits.length)return false;const l=layers.get(hits[0].source);if(!l)return false;inspect(l,hits[0]);return true;}
  function exportLayer(l){if(!l||!l.data)return;const url=URL.createObjectURL(new Blob([JSON.stringify(l.data)],{type:'application/geo+json'})),a=document.createElement('a');a.href=url;a.download=l.cfg.name.replace(/[^a-z0-9_-]/gi,'_')+'.geojson';a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);}
  function handleExport(){if(window.PortalInventory&&layers.size){PortalInventory.exportDialog();return true;}if(selected){const l=layers.get(selected.layer);if(l?.data)exportLayer(l);else{open();message('Tiled features are clipped for display. Download full geometries from the dataset source.');}return true;}if(layers.size){open();message('Select a GeoJSON feature to export its layer. For tiled layers, use Source & license to find full downloads.');return true;}return false;}
  function fullExtent(){const rows=Array.from(layers.values()).filter(l=>l.visible&&l.bounds);if(!rows.length)return false;const b=[[Math.min(...rows.map(l=>l.bounds[0][0])),Math.min(...rows.map(l=>l.bounds[0][1]))],[Math.max(...rows.map(l=>l.bounds[1][0])),Math.max(...rows.map(l=>l.bounds[1][1]))]];map.fitBounds(b,{padding:55,maxZoom:17,duration:0});return true;}
  function writeShare(q){const styles=Array.from(layers.values()).filter(l=>window.PortalAtlas?.contains(l.id)!==false&&catalog.some(c=>c.id===l.cfg.id)).map(l=>[l.cfg.id,l.colorMode,l.sourceFilter,l.minArea,...(l.colorField?[l.colorField,l.colorStops,l.colorUnit]:[])]);if(styles.some(x=>x[1]!=='uniform'||x[2]||x[3]))q.set('styles',JSON.stringify(styles));const entries=Array.from(layers.values()).filter(l=>window.PortalAtlas?.contains(l.id)!==false&&catalog.some(c=>c.id===l.cfg.id)).map(l=>[l.cfg.id,l.opacity.toFixed(2),l.visible?1:0].join(':'));if(entries.length)q.set('data',entries.join(','));}
  function applyStyle(l){
    if(!map)return;if(l.syncNativeStyle){l.syncNativeStyle();return;}if(isRaster(l)){for(const id of l.renderIds)if(map.getLayer(id))map.setLayoutProperty(id,'visibility',l.visible?'visible':'none');return;}
    l.syncCoverageStyle?.();
    const sourceField=['bf_source','source','geom_source','SOURCE'].find(f=>l.fields?.includes(f));
    const color=PortalLegend.colorExpression(l);
    for(const id of l.renderIds){const type=map.getLayer(id).type;const extrusion=type==='fill-extrusion';map.setLayoutProperty(id,'visibility',l.visible&&(!extrusion||api.view3d)?'visible':'none');
      if(type!=='raster')map.setPaintProperty(id,type+'-color',color);
      const f=['all',...(l.filters[id]?[l.filters[id]]:[])];if(type==='fill'&&api.view3d&&l.heightField)f.push(['<=',['coalesce',['to-number',['get',l.heightField]],0],0]);if(l.sourceFilter&&sourceField)f.push(['==',['to-string',['get',sourceField]],l.sourceFilter]);if(l.cfg.fixedSource&&sourceField)f.push(['==',['downcase',['to-string',['get',sourceField]]],l.cfg.fixedSource]);const areaField=l.fields?.includes('area_in_meters')?'area_in_meters':l.fields?.includes('area_m2')?'area_m2':null;if(l.minArea>0&&areaField)f.push(['>=',['coalesce',['to-number',['get',areaField]],0],l.minArea]);map.setFilter(id,f);
    }
  }
  function setStyle(id,options){const l=layers.get(id);if(!l)return;if(window.PortalAtlas?.contains(id)===false)window.PortalAtlas.addLayer(id);if(options.colorField!==undefined&&options.colorField!==l.colorField)options={colorStops:null,colorUnit:window.PortalLegend?.metricUnit?.(l,options.colorField)||'',...options};Object.assign(l,options);if(l.colorMode==='metric'){const metric=window.PortalLegend?.metricStyle?.(l);if(metric)Object.assign(l,metric);else l.colorMode='uniform';}applyStyle(l);if(options.opacity!==undefined)opacity(l,l.opacity);PortalLegend.render(Array.from(layers.values()).reverse().filter(l=>l.visible),$('.legend-body'));api.saveView();document.dispatchEvent(new CustomEvent('portal-style-changed'));}
  function syncOrder(){const order=map.getStyle().layers.map(x=>x.id),rows=Array.from(layers.values()).sort((a,b)=>Math.min(...a.renderIds.map(id=>order.indexOf(id)))-Math.min(...b.renderIds.map(id=>order.indexOf(id))));layers.clear();rows.forEach(l=>layers.set(l.id,l));return rows;}
  function reorder(id,direction){const rows=syncOrder().filter(l=>window.PortalAtlas?.contains(l.id)!==false),at=rows.findIndex(l=>l.id===id),to=at+(direction==='up'?1:-1);if(at<0||to<0||to>=rows.length)return;[rows[at],rows[to]]=[rows[to],rows[at]];const rendered=map.getStyle().layers.map(x=>x.id);for(const l of rows)for(const part of rendered.filter(part=>part.startsWith(l.id+'-')))map.moveLayer(part,'measure-line');refresh();api.saveView();}
  function set3D(){layers.forEach(applyStyle);}
  function details(l){if(window.PortalImport){PortalImport.details(l);return;}if(['viewport','vector','image','raster-pmtiles'].includes(l.cfg.type)){open();message(l.cfg.name+' · '+l.cfg.license+'. '+(l.cfg.sourceNote||l.cfg.description));return;}open('url');$('#data-type').value=l.cfg.type;$('#data-name').value=l.cfg.name;$('#data-url').value=l.cfg.url||'';$('#data-source-layer').value=l.cfg.sourceLayer||'';$('#data-type').dispatchEvent(new Event('change'));message(l.cfg.attribution||'Local file — reopen after refresh.');}
  document.addEventListener('click',e=>{
    const b=e.target.closest('[data-add-data],[data-source-tab],[data-catalog-add],[data-added-remove],[data-added-zoom],[data-added-retry],[data-added-info],[data-raster-style],[data-added-update],[data-added-export],[data-layer-activate],[data-feature-zoom],[data-layer-up],[data-layer-down]');if(!b)return;
    if(b.hasAttribute('data-add-data'))open();
    if(b.dataset.sourceTab)sourceTab(b.dataset.sourceTab);
    if(b.dataset.catalogAdd){const c=catalog.find(c=>c.id===b.dataset.catalogAdd);open();if(c)add(c);}
    if(b.hasAttribute('data-feature-zoom')&&selected){try{locateFeature(layers.get(selected.layer),selected.feature);}catch(error){api.toast(error.message);}return;}
    if(b.dataset.layerUp||b.dataset.layerDown){reorder(b.dataset.layerUp||b.dataset.layerDown,b.dataset.layerUp?'up':'down');return;}
    if(b.dataset.layerActivate){active=b.dataset.layerActivate;refresh();return;}
    if(b.dataset.addedRemove){if(window.PortalAtlas)PortalAtlas.removeLayer(b.dataset.addedRemove,PortalAtlas.current().id);else remove(b.dataset.addedRemove);}
    const l=layers.get(b.dataset.addedZoom||b.dataset.addedRetry||b.dataset.addedInfo||b.dataset.rasterStyle||b.dataset.addedUpdate||b.dataset.addedExport);if(!l)return;
    if(b.dataset.rasterStyle)PortalImport.styleRaster(l);if(b.dataset.addedUpdate)l.checkUpdates?.();if(b.dataset.addedZoom)zoom(l);if(b.dataset.addedInfo)details(l);if(b.dataset.addedExport)exportLayer(l);
    if(b.dataset.addedRetry)retry(l.id).catch(error=>api.toast(error.message));
  });
  document.addEventListener('change',e=>{if(e.target.dataset.addedMetric){const l=layers.get(e.target.dataset.addedMetric);if(l){setStyle(l.id,e.target.value?{colorMode:'metric',colorField:e.target.value,colorStops:null,colorUnit:window.PortalLegend.metricUnit(l,e.target.value)}:{colorMode:'uniform'});refresh();}return;}const styled=layers.get(e.target.dataset.addedName||e.target.dataset.addedColor);if(styled){if(e.target.dataset.addedName){styled.cfg.name=e.target.value.trim().slice(0,100)||styled.cfg.name;}else{styled.color=e.target.value;applyStyle(styled);}refresh();api.saveView();return;}const id=e.target.dataset.addedToggle,l=layers.get(id);if(l){l.visible=e.target.checked;applyStyle(l);l.reload?.();refresh();api.saveView();}});
  document.addEventListener('input',e=>{const l=layers.get(e.target.dataset.addedOpacity);if(l){opacity(l,Number(e.target.value)/100);e.target.nextElementSibling.textContent=e.target.value+'%';}});
  document.addEventListener('keydown',e=>{
    if(!e.target.matches('[data-source-tab]')||!['ArrowLeft','ArrowRight','Home','End'].includes(e.key))return;
    e.preventDefault();
    const tabs=Array.from(e.target.parentElement.querySelectorAll('[data-source-tab]'));
    const next=e.key==='Home'?tabs[0]:e.key==='End'?tabs.at(-1):tabs[(tabs.indexOf(e.target)+(e.key==='ArrowRight'?1:-1)+tabs.length)%tabs.length];
    sourceTab(next.dataset.sourceTab);next.focus();
  });
  async function pmtilesRequest(request,controller){
    const response=await protocol.tile(request,controller);
    // MapLibre 5.6 image requests remain pending on null protocol data. A missing
    // raster tile is a 404, allowing sparse archives and rounded bounds to settle.
    if(request.type==='image'&&response?.data==null){const missing=Error('No raster tile at this archive coordinate.');missing.status=404;throw missing;}
    return response;
  }
  async function init(portal,hash){api=portal;map=api.map;if(window.pmtiles){protocol=new pmtiles.Protocol();maplibregl.addProtocol('pmtiles',pmtilesRequest);}
    $('#source-panel-basemaps').addEventListener('click',async event=>{
      const choice=event.target.closest('[data-bm-choice]'),custom=event.target.closest('[data-add-custom-basemap]');
      if(choice){
        try{if(await window.PortalBasemaps.choose(choice.dataset.bmChoice,choice))$('#data-dialog').close();}
        catch(error){message(error.message,true);}
      }else if(custom){
        $('#data-dialog').close();
        window.PortalBasemaps.open(custom.dataset.addCustomBasemap);
      }
    });
    $('#catalog-search').oninput=e=>{catalogQuery=e.target.value.trim().toLowerCase();renderCatalog();};
    $('#close-data-dialog').onclick=()=>$('#data-dialog').close();
    $('#data-type').onchange=()=>{const t=$('#data-type').value;$('#source-layer-field').hidden=t!=='pmtiles';$('#url-hint').textContent=t==='raster'?'Use an XYZ tile URL with {z}, {x} and {y}. The service must allow browser access.':t==='geojson'?'Public GeoJSON in WGS84 longitude / latitude, up to 20 MB. The server must allow browser access.':'Use a direct file URL. The server must allow browser access and byte-range requests.';};
    $('#data-url-form').onsubmit=e=>{e.preventDefault();add({type:$('#data-type').value,name:$('#data-name').value.trim()||'Connected data',url:$('#data-url').value.trim(),sourceLayer:$('#data-source-layer').value.trim()||undefined});};
    $('#data-file').onchange=async e=>{const file=e.target.files[0];if(!file)return;try{if(file.size>20*1024*1024)throw Error('Choose a GeoJSON file smaller than 20 MB.');await add({id:'file-'+(++seq),name:file.name,type:'geojson',data:JSON.parse(await file.text())});}catch(err){message(err.message,true);}finally{e.target.value='';}};
    document.querySelector('[data-action=clear-selection]').addEventListener('click',clearExternalSelection);
    map.on('error',e=>{const l=layers.get(e.sourceId);if(l){l.error=true;l.loaded=false;refresh();}});
    map.on('sourcedata',e=>{const l=layers.get(e.sourceId);if(l&&(l.cfg.type!=='viewport'||l.renderTiled)&&e.isSourceLoaded&&!l.loaded&&!l.error){l.loaded=true;refresh();}});
    map.addSource('inventory-selection',{type:'geojson',data:{type:'FeatureCollection',features:[]}});map.addLayer({id:'inventory-selection-outline',type:'line',source:'inventory-selection',paint:{'line-color':'#14b8a6','line-width':3}});
    renderCatalog();refresh();const q=new URLSearchParams((hash||'').slice(1));
    let savedStyles=[];try{savedStyles=JSON.parse(q.get('styles')||'[]');if(!Array.isArray(savedStyles))savedStyles=[];}catch(e){}
    for(const saved of (q.get('data')||'').split(',').slice(0,20)){const [id,op,on]=saved.split(':'),c=catalog.find(c=>c.id===id);if(c){const n=Number(op);const st=savedStyles.find(x=>x[0]===id)||[];await add(c,{restore:true,colorMode:['uniform','source','height','change','metric'].includes(st[1])?st[1]:'uniform',colorField:typeof st[4]==='string'?st[4]:null,colorStops:window.PortalLegend?.validMetricStops?.(st[5])?st[5]:null,colorUnit:typeof st[6]==='string'?st[6].slice(0,60):'',sourceFilter:typeof st[2]==='string'?st[2]:'',minArea:Number.isFinite(st[3])?Math.max(0,st[3]):0,opacity:Number.isFinite(n)?Math.max(0,Math.min(1,n)):.75,visible:on!=='0'});$('#welcome-card').hidden=true;}}
  }
  window.PortalLayers={retry,revealLayer,filterSections,zoom,featureBounds,fitFeatureBounds,locateFeature,focusFeature,beginFeatureFocus,isFeatureFocusCurrent,get focus(){return focused;},details,exportLayer,sourceFeature,syncOrder,reorder,invalidatePending:()=>{generation++;beginFeatureFocus();pending.clear();renderCatalog();},validateGeoJSON:geojson,remove,clear:()=>{clearExternalSelection();for(const id of Array.from(layers.keys()))remove(id);},init,open,refresh,fullExtent,identify,setStyle,set3D,inspect,get active(){return layers.get(active);},get selection(){return selected;},selectLayer(id){if(id&&window.PortalAtlas?.contains(id)===false)window.PortalAtlas.addLayer(id);if(active!==id)beginFeatureFocus();active=id;refresh();},writeShare,handleExport,clearExternalSelection,catalog,get layers(){return layers;},add,addGeoJSON:(name,data,meta={},options={})=>add({...meta,id:meta.id||'import-'+(++seq),name,type:'geojson',data,sourceKind:'vector',analysisQuality:meta.analysisQuality||'complete-geometry'}, {...options,throwOnError:true}),isRaster};
})();
