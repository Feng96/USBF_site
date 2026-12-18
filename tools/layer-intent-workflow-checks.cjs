/* Exercise the beginner entry points on the real map with local PMTiles and GeoParquet fixtures. */
const {createFixtures, installRoutes} = require('./usbf-display-fixtures.cjs');

function workspaceState(page) {
  return page.evaluate(() => {
    const map = portal.map;
    const target = PortalOperationContext.current();
    return {
      camera: [...map.getCenter().toArray(), map.getZoom(), map.getPitch(), map.getBearing()]
        .map(value => Number(value.toFixed(7))),
      active: PortalLayers.active?.id,
      layers: [...PortalLayers.layers.values()].map(layer => [layer.id, layer.visible]),
      area: PortalDataWorkspace.area()?.id,
      workset: PortalDataWorkspace.current()?.id,
      scope: PortalDataWorkspace.mode,
      operation: [target.layerId, target.mode],
      selected: PortalGISSelection.count(PortalDataWorkspace.current())
    };
  });
}

async function addClassificationCases(page, data, source) {
  return page.evaluate(async ({data, source}) => {
    const add = (name, provenance = {}, config = {}) =>
      PortalLayers.addGeoJSON(name, {...structuredClone(data), provenance}, config, {restore:true});
    const original = await add('Original survey', {}, {dataRole:'buildings'});
    const partial = await add('Partial survey', {limited:true}, {dataRole:'buildings'});
    const preview = await add('Shared display', {geometryQuality:'bounded-native-preview', spatialEligible:false},
      {links:[['Provider originals', 'https://fixture.test/originals']]});
    const image = await PortalLayers.add({name:'Reference image', type:'raster',
      url:'https://basemap.nationalmap.gov/fixture/{z}/{x}/{y}.png'}, {restore:true});
    const native = await add('Unpaired local result', {}, {
      nativeSource:{workspaceId:'offline-qa', jobId:'offline-result', path:'Results/sample.parquet', recordCount:16000}
    });
    const area = PortalDataWorkspace.area();
    PortalDataWorkspace.chooseWorkset(original.id);
    PortalGISSelection.set(original, original.data.features.slice(0, 1), 'replace');
    PortalDataWorkspace.setMode('selection');
    PortalLayers.selectLayer(source);
    return {original:original.id, partial:partial.id, preview:preview.id, image:image.id, native:native.id, area:area.id};
  }, {data, source});
}

module.exports = async qa => {
  const {page, ok} = qa;
  const fixture = createFixtures();
  const routes = await installRoutes(page, fixture);
  const section = group => page.locator('[data-layer-content-section="' + group + '"]');
  const row = id => page.locator('[data-added-row="' + id + '"]');
  const action = (id, key) => row(id).locator('.layer-purpose-actions [data-layer-action="' + key + '"]:visible');
  const handoff = page.locator('[data-dw-records-handoff]');
  const equal = (left, right) => JSON.stringify(left) === JSON.stringify(right);
  try {
    await qa.open('?empty=1');
    await page.evaluate(center => { portal.map.jumpTo({center, zoom:17, pitch:0, bearing:0}); }, fixture.center);
    await section('analysis').locator('[data-layer-count-guide]').click();
    ok(await page.locator('#task-guides-dialog').isVisible() && await page.locator('[data-workflow-next]').isDisabled() &&
      await page.evaluate(() => PortalTaskGuides.serialize().activeGoal) === 'count',
      'The empty records list opens the shared count guide at its first prerequisite');
    await page.locator('[data-workflow-close]').click();
    await section('display').locator('[data-add-data]').click();
    const catalog = page.locator('#data-dialog');
    const catalogEntry = id => catalog.locator('[data-catalog-add="' + id + '"]');
    ok(await catalogEntry('usbf-live').innerText() === 'Add map preview' &&
      await catalogEntry('usgs-imagery').innerText() === 'Add imagery' &&
      await catalogEntry('training-heights').innerText() === 'Add records',
      'Add Data distinguishes map previews, reference imagery and original building records');
    await catalogEntry('usbf-live').click();
    await page.waitForFunction(() => [...PortalLayers.layers.values()].some(l => l.cfg.id === 'usbf-live'));
    if (await catalog.isVisible()) await page.locator('#close-data-dialog').click();
    const source = await page.evaluate(() => [...PortalLayers.layers.values()].find(l => l.cfg.id === 'usbf-live').id);
    await page.waitForFunction(id => PortalLayers.layers.get(id)?.renderTiled && portal.map.isSourceLoaded(id), source);
    ok(await page.locator('#layer-content-display').innerText() === 'Map previews' &&
      await page.locator('#layer-content-analysis').innerText() === 'Analysis data' &&
      equal(await page.locator('[data-layer-jump]').allInnerTexts(), ['Map previews','Analysis data']),
      'English section headings and jump links use the same layer group names');
    await qa.screenshot('layer-intent-desktop-en.png');
    await action(source, 'load-data').click();
    await handoff.waitFor();
    ok(await page.locator('[data-dw-area-editor] [data-range-kind]').isVisible() &&
      await page.locator('[data-dw-load]').isEnabled() && await page.locator('[data-dw-source]').inputValue() === source,
      'A new user starts at area selection for the exact preview and can use the current view without a separate save');
    ok(routes.geoRequests.length === 0 && !await page.evaluate(() => PortalDataWorkspace.area()),
      'Opening the preparation step does not save the current extent or fetch original records');
    await page.locator('[data-dw-range] [data-range-kind]').selectOption('view');
    await page.locator('[data-dw-area-name]').fill('Courtyard study area');
    await page.locator('[data-dw-save-area]').click();
    await page.waitForFunction(() => PortalDataWorkspace.area()?.cfg.name === 'Courtyard study area');
    ok((await handoff.locator('[data-dw-handoff-area]').innerText()) === 'Courtyard study area' &&
      await page.locator('[data-dw-load]').isEnabled() && routes.geoRequests.length === 0,
      'Saving the map extent through the normal editor names the analysis boundary without fetching data');
    await page.locator('[data-dw-close]').click();
    const cases = await addClassificationCases(page, qa.buildings, source);
    for (const [group, ids] of Object.entries({
      display:[source, cases.preview, cases.image],
      analysis:[cases.original, cases.partial, cases.native, cases.area]
    })) {
      for (const id of ids) {
        ok(await section(group).locator('[data-added-row="' + id + '"]').count() === 1, 'Expected section for ' + id + ' is ' + group);
      }
    }
    ok((await row(cases.partial).innerText()).includes('Partial analysis data'), 'Partial source coverage remains visible');
    ok(await row(cases.native).locator('.layer-purpose-actions [data-layer-action="connect-engine"]').count() === 1,
      'The full local file keeps its reconnection action');
    ok(await row(cases.preview).locator('[data-layer-action="processing"]').count() === 0,
      'Sharing a bounded local preview does not enable full-record processing');
    ok(await row(cases.image).locator('[data-layer-action="statistics"],[data-layer-action="table"]').count() === 0 &&
      await row(cases.area).locator('[data-layer-action="statistics"]').count() === 0,
      'Reference imagery and a saved boundary cannot be counted as building records');
    const before = await workspaceState(page);
    for (const group of ['display', 'analysis']) {
      const summary = section(group).locator(':scope > summary');
      await summary.click();
      await summary.click();
    }
    ok(equal(await workspaceState(page), before),
      'Reading the layer sections preserves visibility, map camera, selection, study area, workset and operation scope');
    await action(cases.preview, 'find-original').click();
    ok(await page.locator('#import-layer-details a[href="https://fixture.test/originals"]').isVisible() &&
      await page.locator('#import-add-analysis-data').isVisible(), 'A standalone display preview links to its provider and original-file entry');
    await page.locator('[data-import-close]').click();
    ok(equal(await workspaceState(page), before), 'Viewing source information does not change any active operation inputs');
    ok(routes.geoRequests.length === 0, 'Browsing the map and opening source information read no original GeoParquet');

    await page.evaluate(() => PortalI18n.setLocale('zh-CN'));
    await page.setViewportSize({width:390, height:844});
    await page.evaluate(() => PortalSidebar.open('layers'));
    await page.waitForFunction(() => document.querySelector('#layer-content-display')?.innerText === '地图预览');
    ok(await page.locator('#layer-content-analysis').innerText() === '分析数据' &&
      equal(await page.locator('[data-layer-jump]').allInnerTexts(), ['地图预览','分析数据']) &&
      (await action(source, 'load-data').innerText()).includes('选范围') &&
      (await row(source).innerText()).includes('PMTiles'), 'Chinese uses action labels and keeps format names intact');
    const phoneFits = locator => locator.evaluate(el => el.scrollWidth <= el.clientWidth + 1);
    ok(await phoneFits(section('display')) && await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth),
      'The layer guidance fits a phone viewport');
    const toggle = section('display').locator(':scope > summary');
    await toggle.focus(); await page.keyboard.press('Enter');
    ok(!await section('display').evaluate(el => el.open) && await section('analysis').evaluate(el => el.open),
      'Both sections can be used independently with a keyboard');
    await page.keyboard.press('Enter');
    const beforeJumps = await workspaceState(page);
    const analysisSummary = section('analysis').locator(':scope > summary');
    await analysisSummary.click();
    const jump = async group => {
      await page.locator('[data-layer-jump="' + group + '"]').click();
      const position = await section(group).evaluate(section => {
        const heading = section.querySelector('summary');
        const bounds = heading.getBoundingClientRect();
        const nav = document.querySelector('[data-layer-jump]').parentElement.getBoundingClientRect();
        const panel = document.querySelector('#layers-panel').getBoundingClientRect();
        return {focused:section.open && document.activeElement === heading, top:bounds.top,
          bottom:bounds.bottom, navBottom:nav.bottom, panelBottom:panel.bottom};
      });
      if (!position.focused || position.top < position.navBottom - 1 || position.bottom > position.panelBottom + 1)
        throw new Error('Jump to ' + group + ' left the heading obscured or unfocused: ' + JSON.stringify(position));
    };
    await jump('analysis'); await jump('display');
    ok(true, 'Phone jump links open their sections and focus a heading fully visible below the navigation');
    ok(equal(await workspaceState(page), beforeJumps) && routes.geoRequests.length === 0,
      'Jumping between layer sections preserves camera, visibility, selection and the analysis target');
    await qa.screenshot('layer-intent-phone-zh.png');

    const phoneBefore = await workspaceState(page);
    await action(source, 'load-data').click();
    await handoff.waitFor();
    const sourceName = await page.evaluate(id => PortalLayers.layers.get(id).cfg.name, source);
    ok((await handoff.locator('[data-dw-handoff-source]').innerText()).includes(sourceName) &&
      (await handoff.locator('[data-dw-handoff-area]').innerText()).includes('Courtyard study area'),
      'Preparation displays the clicked source and saved study area without translating dataset names');
    ok(await page.locator('[data-dw-source]').inputValue() === source && await page.locator('[data-dw-area]').inputValue() === cases.area &&
      await page.locator('[data-dw-load]').isEnabled(), 'Preparing a connected preview reuses the saved area and the normal Load control');
    ok(equal(await workspaceState(page), phoneBefore) && routes.geoRequests.length === 0,
      'Preparation preserves the map, existing selection and analysis input until loading is requested');
    const nextStep = handoff.locator('[data-dw-handoff-next]');
    ok(await phoneFits(handoff) && await nextStep.evaluate(node => {
      const parent = node.closest('[data-dw-records-handoff]').getBoundingClientRect();
      const rect = node.getBoundingClientRect();
      return rect.top >= parent.top && rect.bottom <= parent.bottom + 1;
    }), 'The complete next instruction fits the mobile preparation guide');
    ok((await nextStep.innerText()).includes('记录') && (await page.locator('[data-dw-load]').innerText()).includes('记录'),
      'The handoff instruction and load control are Chinese');
    await qa.screenshot('records-handoff-phone-zh.png');
    await page.locator('[data-dw-load]').click();
    await page.waitForFunction(() => PortalLayers.active?.data?.provenance?.sourceDriver === 'usbf' &&
      !document.querySelector('#attribute-table')?.hidden && PortalInventory.rows.length === 1, null, {timeout:90000});
    const result = await page.evaluate(() => ({id:PortalLayers.active.id, feature:PortalLayers.active.data.features[0],
      workset:PortalDataWorkspace.current()?.id, scope:PortalDataWorkspace.mode}));
    ok(result.id !== source && result.id === result.workset && result.scope === 'all' &&
      equal(result.feature.geometry, fixture.feature.geometry) && result.feature.properties.usbf_id === fixture.feature.properties.usbf_id,
      'Loading selects a distinct analysis layer with the exact original courtyard geometry and stable ID');
    ok(routes.geoRequests.length > 0 && await section('analysis').locator('[data-added-row="' + result.id + '"]').isVisible() &&
      await page.locator('#table-scope').inputValue() === 'loaded', 'The new row and full-record table identify the one loaded record');
    ok((await workspaceState(page)).camera.every((x, i) => Math.abs(x - phoneBefore.camera[i]) < 0.00001) &&
      await section('display').locator('[data-added-row="' + source + '"]').count() === 1,
      'The original map preview remains in place after the requested load');
    await page.setViewportSize({width:1440, height:960});
    await page.evaluate(() => PortalI18n.setLocale('en'));
    await action(result.id, 'statistics').click();
    await page.locator('#analysis-capture').click();
    await page.waitForFunction(() => !PortalAnalysis.busy && PortalAnalysis.overview?.records === 1);
    ok(await page.locator('#analysis-layer').inputValue() === result.id && !qa.errors.length,
      'The records shortcut summarizes the loaded workset with no uncaught application errors');
    await page.locator('[data-analysis-close]').click();
    await page.evaluate(async ([x, y]) => {
      const name = 'Area with no fixture records';
      const mask = turf.bboxPolygon([x + .01, y + .01, x + .012, y + .012]);
      await PortalDataWorkspace.saveArea(PortalGISRange.value(mask, name, {kind:'boundary', crs:'EPSG:4326'}), name);
    }, fixture.center);
    const beforeEmpty = await workspaceState(page);
    await action(source, 'load-data').click();
    await page.locator('[data-dw-load]').click();
    await page.waitForFunction(() => !PortalDataWorkspace.loading &&
      /No records were returned/.test(document.querySelector('[data-dw-handoff-next]')?.textContent || ''), null, {timeout:90000});
    const afterEmpty = await workspaceState(page);
    ok(equal(beforeEmpty.layers, afterEmpty.layers) && afterEmpty.workset === result.id &&
      await handoff.isVisible() && (await handoff.innerText()).includes('Area with no fixture records'),
      'A zero-match request identifies the chosen area and preserves the last successful workset');
    ok(qa.errors.length === 0, 'The complete records workflow produced no uncaught browser exceptions');
    require('fs').writeFileSync(require('path').join(qa.out, 'layer-intent.json'),
      JSON.stringify({checks:qa.checks, originalRequests:routes.geoRequests.length, errors:qa.errors}, null, 2));
  } finally {
    await routes.dispose();
  }
};
