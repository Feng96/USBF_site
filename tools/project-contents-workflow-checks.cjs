/* Local fixture checks for the project library, independent study areas and each map's controls. */
const {createFixtures, installRoutes} = require('./usbf-display-fixtures.cjs');

module.exports = async qa => {
  const {page: p, ok} = qa;
  const fixture = createFixtures(), routes = await installRoutes(p, fixture);
  const section = id => p.locator('[data-contents-section="'+id+'"]');
  const view = async id => {
    if (!await section(id).isVisible()) await p.locator('[data-contents-open="'+id+'"]').click();
    await section(id).waitFor();
    ok(await p.locator('[data-contents-section]:visible').count() === 1, 'Only one contents view is open · '+id);
  };
  const dataset = id => p.locator('[data-project-dataset="'+id+'"]');
  const mapRow = id => p.locator('[data-added-row="'+id+'"]');
  const dialog = p.locator('#project-dataset-dialog');
  const membership = (map, action) => dialog.locator('[data-contents-map="'+map+'"] [data-contents-membership="'+action+'"]');
  const inspect = async id => {await view('data');await dataset(id).locator('.pc-info').click();};
  const fit = node => node.evaluate(el => el.scrollWidth <= el.clientWidth + 1);
  const activeId = () => p.evaluate(() => PortalAtlas.current().id);
  await qa.open('?empty=1');
  await p.evaluate(() => PortalSidebar.open('layers'));
  await view('map');
  ok(await section('map').locator('[data-add-data]').isVisible() && !await p.locator('[data-layer-load]').count(),
    'A blank explore map has one list and no analysis prompts');
  ok(await fit(section('map')), 'Blank map controls fit the sidebar');
  await view('data');await view('areas');await view('map');await view('data');
  await p.locator('[data-contents-open=map]').focus();
  await p.keyboard.press('/');
  ok(await p.evaluate(() => document.activeElement.id === 'layer-filter'), 'The filter shortcut returns to the current map');
  const first = await activeId();
  const source = await p.evaluate(async center => {
    portal.map.jumpTo({center, zoom:17, pitch:0, bearing:0});
    return (await PortalLayers.add(PortalLayers.catalog.find(c => c.id === 'usbf-live'), {restore:true, throwOnError:true})).id;
  }, fixture.center);
  await p.waitForFunction(id => PortalLayers.layers.get(id)?.renderTiled, source);
  ok(await mapRow(source).isVisible() && await p.locator('#layer-count').innerText() === '1' &&
    await p.locator('[data-contents-open=data] .pc-count').innerText() === '1', 'A newly attached source appears once in both counts');
  await view('data');
  ok((await dataset(source).innerText()).includes('PMTiles') && await dataset(source).locator('[data-pc-action=hide]').isVisible(),
    'The original map and the library point to one PMTiles source');
  await inspect(source);
  ok((await dialog.innerText()).includes('GeoParquet') && routes.geoRequests.length === 0, 'Inspecting a tile source explains its original format without reading records');
  await dialog.locator('[data-contents-action="load"]').click();
  ok(await p.locator('[data-dw-source]').inputValue() === source && await p.locator('[data-dw-load]').isEnabled(), 'Choose area opens the common loading panel at this preview');
  await p.locator('[data-dw-close]').click();
  const records = await p.evaluate(async data => {
    const name = 'Knox <records> & Buildings';
    const box = turf.bboxPolygon(turf.bbox(data));
    data.provenance = {workspaceWorkset:{sourceName:'USBF', sourceId:'usbf-live', sourceFormat:'GeoParquet', area:{geometry:box.geometry, label:'Knox buildings'}}};
    return (await PortalLayers.addGeoJSON(name, data)).id;
  }, qa.buildings);
  await view('data');
  await p.locator('.pc-search').fill('geoparquet');
  ok(await dataset(records).isVisible() && !await dataset(source).isVisible() && await mapRow(source).count() === 1, 'Searching original formats filters the library independently of map controls');
  await p.locator('.pc-search').fill('');
  await inspect(records);
  ok((await dialog.innerText()).includes('Knox <records> & Buildings') && !!await dialog.locator('[data-contents-action=keep]').count(), 'Dataset names are literal and saved loading geometry is available');
  await dialog.locator('[data-contents-action=load]').click();
  ok(await p.locator('[data-dw-source]').inputValue() === source, 'Load another area uses the parent source of an extract');
  await p.locator('[data-dw-close]').click();
  await inspect(records);
  ok(await dialog.locator('[data-contents-action=zoom]').isVisible() && (await dialog.innerText()).includes('EPSG:4326'),
    'The exact loading bounds can be located without saving an area');
  await dialog.locator('[data-contents-action=keep]').click();
  await p.waitForFunction(() => PortalDataWorkspace.areas().length === 1);
  ok(await section('areas').isVisible() && await p.locator('[data-project-dataset]').count() === 2,
    'Saving a boundary opens Study Areas without duplicating it among project datasets');
  await p.evaluate(() => PortalAtlas.create({kind:'analysis'}));
  const second = await activeId();
  ok(first !== second && !(await mapRow(source).count()) && await p.locator('[data-layer-load]').isVisible() &&
    await p.locator('[data-contents-open=areas]').isVisible(), 'Analysis opens with its own empty layer list and loading tools');
  await view('data');
  ok(await dataset(source).isVisible(), 'The library retains sources from the original map');
  await section('data').locator('.pc-plus').click();
  const catalog = p.locator('#data-dialog [data-catalog-add=usbf-live]');
  ok(await catalog.isEnabled(), 'The data catalog can reuse a dataset already on another map');
  await catalog.click();
  await mapRow(source).waitFor();
  ok(await p.evaluate(() => Array.from(PortalLayers.layers.values()).filter(l => l.cfg.id === 'usbf-live').length === 1),
    'Adding the same catalog item reuses its project layer');
  const retried = await p.evaluate(async id => {
    const l = PortalLayers.layers.get(id), source = portal.map.getSource(id);
    const memberships = () => PortalAtlas.maps().filter(m => m.layerIds.includes(id)).map(m => [m.id,m.styles.get(id)?.opacity]);
    const before = memberships();
    l.error = true;
    l.loaded = false;
    await PortalLayerActions.run('retry', id);
    return before.length === 2 && JSON.stringify(before) === JSON.stringify(memberships()) &&
      PortalLayers.layers.get(id) === l && portal.map.getSource(id) === source;
  }, source);
  ok(retried, 'Retrying a PMTiles request preserves the MapLibre source and both map references and styles');
  await p.waitForFunction(id => PortalLayers.layers.get(id)?.loaded, source);
  await inspect(records);
  await membership(second, 'add').click();
  ok(await membership(second, 'remove').isVisible() && await mapRow(records).count() === 1, 'An existing dataset can be added to a second map from its membership list');
  ok(await fit(dialog), 'Project membership actions fit the desktop dataset dialog');
  await dialog.locator('.icon-button').click();
  await view('map');
  await mapRow(records).locator('[data-added-remove]').click();
  ok(!await mapRow(records).count() && await dataset(records).locator('[data-pc-action=add]').count() === 1 &&
    await p.evaluate(id => PortalLayers.layers.has(id) && PortalLayers.active?.id !== id, records), 'Removing from a map keeps the data and updates its active layer');
  await p.waitForFunction(id => document.querySelector('#inventory-layer').value === id, source);
  ok(!await p.locator('#inventory-layer option[value="'+records+'"]').count(), 'Map styling offers only this map’s layers');
  await p.evaluate(id => PortalAtlas.switchTo(id), first);
  ok(await mapRow(records).isVisible(), 'The original map still has its layer');
  await p.setViewportSize({width:390, height:844});
  await p.evaluate(() => {PortalI18n.setLocale('zh-CN'); PortalSidebar.open('layers');});
  await p.waitForFunction(() => document.querySelector('[data-contents-open=data]')?.textContent.includes('项目数据'));
  await p.evaluate(id => {
    PortalLayers.selectLayer(id);
    PortalDataWorkspace.chooseWorkset(id);
    PortalLayers.setStyle(id, {visible:false});
  }, records);
  ok(!await mapRow(records).locator('[data-added-toggle]').isChecked() &&
      await dataset(records).locator('[data-pc-action=show]').count() === 1, 'Visibility changes from other tools update both lists');
  await p.evaluate(id => PortalLayers.setStyle(id, {visible:true}), records);
  const scope = p.locator('#data-scope-bar'), brief = scope.locator('.scope-brief-toggle');
  await brief.waitFor({state:'visible'});
  ok(await fit(scope) && !await scope.locator('.operation-context-facts').isVisible(), 'Mobile summary leaves room for layers');
  await brief.click();
  ok(await scope.locator('.operation-context-facts').isVisible() && await fit(scope), 'Input details are a single tap away on a phone');
  await brief.click();
  await view('data');
  ok((await p.locator('[data-contents-open=areas]').innerText()).includes('研究区') &&
    (await dataset(records).innerText()).includes('GeoJSON') && await fit(section('data')), 'Chinese labels preserve names and formats and fit a phone');
  ok((await mapRow(records).locator('[data-added-remove]').getAttribute('aria-label')).includes('从地图移除'), 'Translated removal controls say which map will change');
  await p.evaluate(() => document.querySelector('#layers-panel').scrollTo(0, 0));
  if (process.env.PORTAL_CONTENTS_SHOTS) await qa.screenshot('contents-mobile-zh.png');
  await inspect(records);
  ok(await fit(dialog) && (await dialog.innerText()).includes('从项目移除'), 'Project removal is explicit in the Chinese mobile dialog');
  p.once('dialog', d => d.dismiss());
  await dialog.locator('.pc-delete').click();
  ok(await dataset(records).isVisible(), 'Cancellation leaves data intact');
  p.once('dialog', d => d.accept());
  await dialog.locator('.pc-delete').click();
  ok(!await dataset(records).count() && !await mapRow(records).count() && await p.evaluate(id => !PortalLayers.layers.has(id), records),
    'Confirmed project removal deletes the source and all its map entries');
  const imported = await p.evaluate(async data => (await PortalLayers.addGeoJSON('Knox import', data)).id, qa.buildings);
  await inspect(imported);
  ok((await dialog.innerText()).includes('数据范围 (EPSG:4326)') && (await dialog.innerText()).includes('最小外接矩形') &&
    !await dialog.locator('[data-contents-action=keep]').count(), 'Imported records show a read-only bounding box without assuming a saved study area');
  ok(!qa.errors.length, 'Project contents workflows produced no browser exceptions');
};
