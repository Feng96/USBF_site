/* Provider responses are deterministic; the UI, ArcGIS reader, map, area filter and Project reader are real. */
const fs = require('node:fs');
const path = require('node:path');
const {buildPMTiles} = require('./pmtiles-fixtures.cjs');

const cityID = 'philadelphia-government';
const center = [-75.1636, 39.9524];
const parcel = {
  type:'Feature', id:341,
  properties:{objectid:341, bin:'001234', building_name:'Fixture courtyard', max_hgt:30},
  geometry:{type:'Polygon', coordinates:[
    [[-75.1639,39.9521],[-75.1633,39.9521],[-75.1633,39.9527],[-75.1639,39.9527],[-75.1639,39.9521]],
    [[-75.1637,39.9523],[-75.1637,39.9525],[-75.1635,39.9525],[-75.1635,39.9523],[-75.1637,39.9523]]
  ]}
};
const camera = page => page.evaluate(() => {
  const m=portal.map;
  return [...m.getCenter().toArray(),m.getZoom(),m.getBearing(),m.getPitch()].map(n=>+n.toFixed(6));
});
const same = (a,b) => JSON.stringify(a)===JSON.stringify(b);

module.exports = async qa => {
  const {page,ok}=qa;
  await qa.open('?empty=1');
  await page.evaluate(()=>portal.map.jumpTo({center:[-77.0365,38.8977],zoom:16,pitch:0,bearing:0}));
  const data=page.locator('#data-dialog'),catalogTab=data.locator('[data-source-tab=catalog]');
  const openData=async()=>{if(!await data.isVisible())await page.locator('[data-add-data]:visible').first().click();};
  const chooseCity=data.locator('[data-catalog-add="'+cityID+'"]');
  const initialView=await camera(page);

  await openData();
  await catalogTab.click();
  for(const key of [cityID,'boston-government','portland-government','fema-usa-structures']){
    const button=data.locator('[data-catalog-add="'+key+'"]');
    ok(await button.innerText()==='Add map preview'&&await button.isEnabled(),
      'Building catalog offers a map connection for '+key);
  }
  await page.locator('#catalog-search').fill('Philadelphia');
  const source=await page.evaluate(id=>{
    const entry=PortalLayers.catalog.find(c=>c.id===id);
    return {url:entry.url,name:entry.name,scope:entry.scope};
  },cityID);
  ok(await chooseCity.isVisible()&&
    (await chooseCity.locator('xpath=ancestor::article').innerText()).includes(source.scope),
    'Searching for Philadelphia finds the footprint connection and discloses its coverage');

  let idRequests=0,recordRequests=0;
  const queryURL=source.url+'/query?*';
  const respond=async route=>{
    const params=new URL(route.request().url()).searchParams;
    const box=JSON.parse(params.get('geometry'));
    const matched=box.xmax>=center[0]&&box.xmin<=center[0]&&box.ymin<=center[1]&&box.ymax>=center[1];
    let body;
    if(params.get('returnIdsOnly')==='true'){
      idRequests++;
      body={objectIdFieldName:'objectid',objectIds:matched?[parcel.id]:[]};
    }else{
      recordRequests++;
      const requested=(params.get('objectIds')||'').split(',');
      body={type:'FeatureCollection',features:matched&&requested.includes(String(parcel.id))?[parcel]:[]};
    }
    await route.fulfill({json:body,headers:{'access-control-allow-origin':'*'}});
  };
  await page.route(queryURL,respond);
  try {
    await chooseCity.click();
    await page.waitForFunction(id=>[...PortalLayers.layers.values()].some(l=>l.cfg.id===id&&l.viewNote?.includes('Outside')),cityID);
    const id=await page.evaluate(id=>[...PortalLayers.layers.values()].find(l=>l.cfg.id===id).id,cityID);
    const row=page.locator('[data-added-row="'+id+'"]');
    ok(same(initialView,await camera(page))&&idRequests===0&&recordRequests===0,
      'Adding a city outside the view preserves the camera and makes no out-of-coverage requests');

    await openData();
    await data.locator('[data-source-tab=basemaps]').click();
    const basemaps=data.locator('#source-panel-basemaps');
    const chosen=['usgs-ortho','usgs-relief','nasa-night-2016','naip','worldview'];
    ok(await basemaps.locator('[data-bm-choice=blank]').isVisible(),'Blank canvas remains available alongside the new basemaps');
    for(const preset of chosen)ok(await basemaps.locator('[data-bm-choice="'+preset+'"]').count()===1, 'Preset has one Add Data entry: '+preset);
    const preset=chosen[0],choice=basemaps.locator('[data-bm-choice="'+preset+'"]');
    await choice.click();
    await page.waitForFunction(key=>PortalBasemaps.current().id===key,preset);
    ok(await page.evaluate(({id,preset})=>PortalLayers.active?.id===id&&PortalLayers.layers.size===1&&
      portal.map.getLayoutProperty('base-'+preset,'visibility')==='visible',{id,preset})&&
      same(initialView,await camera(page)),
      'Choosing a basemap changes the reference map while preserving the camera and building layer');
    await openData();
    await data.locator('[data-source-tab=basemaps]').click();
    await basemaps.locator('[data-add-custom-basemap=upload]').click();
    ok(await page.locator('#basemap-dialog #basemap-upload-file').isVisible(),'The upload shortcut opens the established custom basemap form');
    await page.locator('#basemap-dialog [data-bm-close]').first().click();
    if(await data.isVisible())await data.locator('#close-data-dialog').click();

    await row.locator('.layer-purpose-actions [data-layer-action=view-sample]:visible').click();
    await page.waitForFunction(id=>{const l=PortalLayers.layers.get(id);return l?.loaded&&!l.viewLoading&&l.data.features.length===1;},id);
    ok(idRequests>0&&recordRequests>0,'Moving to the city queries the provider for IDs and original geometries');
    const readsBefore=recordRequests,cityView=await camera(page);
    await row.locator('.layer-purpose-actions [data-layer-action=load-data]:visible').click();
    await page.locator('[data-dw-range] [data-range-kind]').selectOption('view');
    await page.locator('[data-dw-area-name]').fill('Philadelphia test area');
    await page.locator('[data-dw-save-area]').click();
    await page.waitForFunction(()=>PortalDataWorkspace.area()?.cfg.name==='Philadelphia test area');
    ok(await page.locator('[data-dw-source]').inputValue()===id&&await page.locator('[data-dw-load]').isEnabled(),
      'Saved-area loading retains the exact chosen city connection');
    await page.locator('[data-dw-load]').click();
    await page.waitForFunction(()=>!document.querySelector('#attribute-table').hidden&&
      PortalLayers.active?.data?.provenance?.workspaceWorkset?.area?.label==='Philadelphia test area');
    const result=await page.evaluate(()=>({
      record:PortalInventory.rows[0],count:PortalInventory.rows.length,workset:PortalLayers.active.data.provenance.workspaceWorkset
    }));
    ok(recordRequests>readsBefore&&result.count===1&&result.workset.sourceId===cityID&&
      result.record.properties.bin===parcel.properties.bin&&result.record.properties.max_hgt===30&&
      same(result.record.geometry,parcel.geometry)&&same(cityView,await camera(page)),
      'A bounded city load opens the fixed table with the original geometry, raw ID, height and saved source');
    const restored=await page.evaluate(async()=>{
      const {project}=await PortalProject.collect('City and basemap check');
      portal.setBasemap('blank');
      await PortalProject.restore(await PortalProject.prepare(project));
      return {preset:PortalBasemaps.current().id,city:[...PortalLayers.layers.values()].some(l=>l.cfg.id==='philadelphia-government'),
        records:PortalDataWorkspace.worksets().find(l=>l.data.provenance?.workspaceWorkset?.sourceId==='philadelphia-government')?.data.features.length};
    });
    ok(restored.preset===preset&&restored.city&&restored.records===1,'The saved Project restores the added basemap, city connection and fixed original records');
    await openData();
    await catalogTab.click();
    await page.locator('#catalog-search').fill('impervious');
    const overlayID='nlcd-impervious-2025';
    const addOverlay=data.locator('[data-catalog-add="'+overlayID+'"]');
    ok(await addOverlay.innerText()==='Add map overlay'&&(await addOverlay.locator('xpath=ancestor::article').innerText()).includes('Thematic map'),
      'The impervious-surface catalog card identifies the action as a thematic overlay');
    const overlayUrl=await page.evaluate(id=>PortalLayers.catalog.find(c=>c.id===id).url,overlayID);
    const origin=new URL(overlayUrl).origin, tile=buildPMTiles({kind:'raster'}).tile;
    await page.route(origin+'/**',route=>route.fulfill({contentType:'image/png',body:tile,headers:{'access-control-allow-origin':'*'}}));
    const beforeOverlay=await camera(page);
    await addOverlay.click();
    await page.waitForFunction(id=>[...PortalLayers.layers.values()].some(l=>l.cfg.id===id),overlayID);
    const overlay=await page.evaluate(id=>[...PortalLayers.layers.values()].find(l=>l.cfg.id===id).id,overlayID);
    const overlayRow=page.locator('[data-layer-content-section=display] [data-added-row="'+overlay+'"]');
    ok(await overlayRow.isVisible()&&!await overlayRow.locator('[data-layer-action=statistics]').count()&&
      same(beforeOverlay,await camera(page))&&await page.evaluate(()=>PortalBasemaps.current().id)===preset,
      'Adding the thematic overlay preserves the view and basemap and exposes display-only tools');
    await overlayRow.locator('[data-added-toggle]').uncheck();
    ok(await page.evaluate(id=>!PortalLayers.layers.get(id).visible&&PortalDataWorkspace.current().data.features.length===1,overlay),
      'Hiding the thematic map leaves the previous analysis records available');
    await page.unroute(origin+'/**');
    await page.evaluate(()=>PortalI18n.setLocale('zh-CN'));
    await page.setViewportSize({width:390,height:844});
    await openData();
    const baseTab=data.locator('[data-source-tab=basemaps]');
    await baseTab.click();
    ok((await baseTab.innerText()).includes('底图')&&await basemaps.isVisible()&&
      await data.evaluate(el=>el.scrollWidth<=el.clientWidth+1),'The Chinese basemap tab fits a phone');
    await qa.screenshot('catalog-basemaps-phone-zh.png');
    ok(qa.errors.length===0,'No unhandled browser exceptions during the expanded catalog workflow');
    fs.writeFileSync(path.join(qa.out,'catalog-expansion.json'),JSON.stringify({checks:qa.checks,source:source.url,presets:chosen,idRequests,recordRequests},null,2));
  } finally {
    await page.unroute(queryURL,respond);
  }
};
