/* Real clicks and local fixture data. Never contact public sources during this test. */
'use strict';
const {createFixtures, installRoutes} = require('./usbf-display-fixtures.cjs');

module.exports = async qa => {
  const {page, ok} = qa;
  const fixture = createFixtures();
  const routes = await installRoutes(page, fixture, {displayCacheControl:'private, no-cache, no-transform'});
  const mapPanel = page.locator('#contents-map');
  const projectPanel = page.locator('#contents-data');
  const projectRow = id => projectPanel.locator('[data-project-dataset="' + id + '"]');
  const mapRow = id => mapPanel.locator('[data-added-row="' + id + '"]');
  const catalog = page.locator('#data-dialog');
  const preview = catalog.locator('[data-catalog-add=usbf-live]');
  const add = () => page.locator('.tool[data-add-data]:visible').first().click();
  const activeFrame = () => page.evaluate(() => PortalAtlas.current().id);
  const openView = async key => {
    await page.locator('[data-contents-open="' + key + '"]:visible').click();
    await page.locator('#contents-' + key).waitFor({state: 'visible'});
  };
  const switchFrame = async id => {
    await page.locator('#project-maps [data-atlas-id="' + id + '"]').click();
    await page.waitForFunction(id => PortalAtlas.current().id === id, id);
    await mapPanel.waitFor({state: 'visible'});
  };
  const useCatalog = async () => {
    await add();
    ok(await preview.isEnabled(), 'The catalog can attach or show the preview on this map');
    await preview.click();
    await catalog.waitFor({state:'hidden'});
  };
  const quick = async (id, action) => {
    await projectRow(id).locator('[data-pc-action="' + action + '"]').click();
    await projectRow(id).locator('[data-pc-action="' + (action === 'hide' ? 'show' : 'hide') + '"]').waitFor();
  };
  const toggle = async id => {
    const checkbox = mapRow(id).locator('[data-added-toggle]');
    const before = await checkbox.isChecked();
    await checkbox.click();
    if (await checkbox.isChecked() === before) throw Error('Visibility checkbox did not change on ' + await activeFrame() + ' for ' + id);
  };
  const detach = id => mapRow(id).locator('[data-added-remove]').click();
  const camera = () => page.evaluate(() => {
    const m = portal.map;
    return [...m.getCenter().toArray(), m.getZoom(), m.getBearing(), m.getPitch()].map(v => v.toFixed(5)).join();
  });

  // The frame, the actual map, the visible controls and the library must agree.
  // Retain object identities to catch duplicate records and renderer churn.
  async function check(frame, expected, label) {
    const issues = await page.evaluate(({frame,expected}) => {
      const errors = [], current = PortalAtlas.current(), layers = PortalLayers.layers, map = portal.map;
      const included = Object.keys(expected);
      const sameMembers = ids => ids.length === included.length && included.every(id => ids.includes(id));
      const rows = [...document.querySelectorAll('#contents-map [data-added-row]')];
      if (current.id !== frame || !sameMembers(current.layerIds)) errors.push('frame members');
      if (!sameMembers(rows.map(r => r.dataset.addedRow)) || rows.some(r => !r.getClientRects().length)) errors.push('visible rows');
      if (included.length ? !included.includes(PortalLayers.active?.id) : !!PortalLayers.active) errors.push('active layer');
      if (layers.size !== window.stressSources.length) errors.push('dataset count');
      for (const {layer, source, data} of window.stressSources) {
        const id = layer.id, shown = !!expected[id];
        if (layers.get(id) !== layer || map.getSource(id) !== source || layer.data !== data) errors.push(id + ' replaced');
        if (layer.visible !== shown || layer.error) errors.push(id + ' visibility or loading error');
        const visible = layer.renderIds.some(part => map.getLayer(part) && map.getLayoutProperty(part,'visibility') !== 'none');
        if (visible !== shown) errors.push(id + ' renderer');
        const row = rows.find(r => r.dataset.addedRow === id);
        if (row && row.querySelector('[data-added-toggle]')?.checked !== shown) errors.push(id + ' checkbox');
        const library = document.querySelectorAll('[data-project-dataset="' + id + '"]');
        const action = row ? (shown ? 'hide' : 'show') : 'add';
        if (library.length !== 1 || !library[0].querySelector('[data-pc-action="' + action + '"]')) errors.push(id + ' library action');
      }
      return errors;
    }, {frame, expected});
    ok(!issues.length, label + (issues.length ? ' · ' + issues.join(', ') : ''));
  }

  try {
    await qa.open('?empty=1#base=blank');
    await page.evaluate(center => {
      PortalSidebar.open('layers');
      portal.map.jumpTo({center,zoom:17,pitch:0,bearing:0});
    }, fixture.center);
    const first = await activeFrame(), initialCamera = await camera();
    ok(await mapPanel.isVisible() && !await projectPanel.isVisible() &&
      !await page.locator('#contents-areas').isVisible(), 'Explore opens with one current-map list');
    await useCatalog();
    await page.waitForFunction(() => PortalLayers.active?.renderTiled && PortalLayers.active.loaded);
    const tiles = await page.evaluate(() => PortalLayers.active.id);
    const waitPreview = shown => page.waitForFunction(({tiles,shown})=>{
      const map=portal.map;
      const count=map.queryRenderedFeatures({layers:[tiles+'-fill']}).length;
      return shown ? count>0 && map.isSourceLoaded(tiles) : count===0;
    },{tiles,shown});
    await waitPreview(true);
    const initialReads = routes.tileRequests.length;
    await toggle(tiles);
    await waitPreview(false);
    await useCatalog();
    await waitPreview(true);
    ok(initialReads>0 && initialReads===routes.tileRequests.length,'Restoring the same visible USBF tile avoids a second range read');
    ok(await mapRow(tiles).locator('[data-added-toggle]').isChecked() &&
      await page.evaluate(() => PortalLayers.layers.size === 1), 'Selecting a hidden PMTiles preview restores it without duplicating it');

    await add();
    await catalog.locator('#source-tab-file').click();
    await page.locator('#data-file').setInputFiles({
      name: 'Knox records.geojson', mimeType: 'application/geo+json', buffer: Buffer.from(JSON.stringify(qa.buildings))
    });
    await page.locator('#data-local-form [type=submit]').click();
    await catalog.waitFor({state:'hidden'});
    const records = await page.evaluate(() => {
      window.stressSources = [...PortalLayers.layers.values()].map(layer =>
        ({layer, data:layer.data, source:portal.map.getSource(layer.id)}));
      return PortalLayers.active.id;
    });
    const both = {[tiles]:true, [records]:true};
    ok(tiles !== records && await camera() === initialCamera, 'Catalog and local imports leave the camera unchanged');
    await check(first, both, 'The imported GeoJSON and the preview share one uncluttered map list');
    await toggle(tiles);
    await add();
    await catalog.locator('.pc-reuse').click();
    await quick(tiles, 'show');
    await quick(records, 'hide');
    await quick(tiles, 'hide');
    await quick(records, 'show');
    await openView('map');
    await check(first, {...both,[tiles]:false}, 'Project data changes are reflected on returning to the map');

    await page.locator('#layer-filter').fill('no matching layers xyz');
    await page.locator('#project-maps [data-atlas-action=new]').click();
    const dialog = page.locator('#atlas-dialog');
    await dialog.locator('[data-atlas-kind]').selectOption('analysis');
    await dialog.locator('[data-atlas-input]').selectOption('empty');
    await dialog.locator('[data-atlas-action=confirm]').click();
    const second = await activeFrame();
    ok(second !== first && await page.locator('#layer-filter').inputValue() === '', 'New analysis frame does not inherit the previous layer search');
    await useCatalog();
    await check(second, {[tiles]:true}, 'A formerly hidden preview is visible on the new map');
    await openView('data');
    await quick(records, 'add');
    await openView('map');
    await check(second, both, 'Project data can add original records alongside a preview');
    const layout = await page.evaluate(async () => (await PortalAtlas.create({kind:'layout', name:'Proof'})).id);
    await check(layout, both, 'The layout frame inherits its starting display');

    for (let i = 1; i <= 3; i++) {
      await detach(tiles);
      await toggle(records);
      await openView('data');
      await quick(tiles, 'add');
      await quick(records, 'show');
      await quick(tiles, 'hide');
      await quick(tiles, 'show');
      await switchFrame(first);
      await check(first, {...both,[tiles]:false}, 'Cycle ' + i + ' · Explore retains its own hidden preview');
      await openView('data');
      await quick(tiles, 'show');
      await quick(records, 'hide');
      await openView('map');
      await toggle(records);
      await toggle(tiles);
      await check(first, {...both,[tiles]:false}, 'Cycle ' + i + ' · the two map checkboxes update both source visibilities');
      await switchFrame(second);
      await detach(records);
      await detach(tiles);
      await check(second, {}, 'Cycle ' + i + ' · detaching both datasets leaves an empty frame without deleting project sources');
      await openView('data');
      await quick(records, 'add');
      await quick(tiles, 'add');
      await openView('map');
      await check(second, both, 'Cycle ' + i + ' · re-adding in reverse order restores both layers exactly once');
      await switchFrame(layout);
      await check(layout, both, 'Cycle ' + i + ' · independent layout state survives changes in the other maps');
    }
    ok(await camera() === initialCamera && !routes.geoRequests.length &&
      await page.evaluate(id => PortalLayers.layers.get(id)?.data?.features.length === 3, records),
      'Repeated switches preserve the view and all local records without fetching analysis partitions');

    // Keep the two requests in flight together. The first response must not alter
    // the second form, even though both imports use the same dialog and controls.
    const submit = catalog.locator('#data-url-form [type=submit]');
    const delayed = (name, target, count) => {
      const url = 'https://fixture.test/' + target + '.geojson';
      let release;
      const pending = new Promise(resolve => { release = resolve; });
      const handler = async route => {
        await pending;
        await route.fulfill({status:200, headers:{'access-control-allow-origin':'*'},
          json:{...qa.buildings,features:qa.buildings.features.slice(0,count)}});
      };
      return {
        async start() {
          await page.route(url, handler);
          await add();
          await catalog.locator('#source-tab-url').click();
          await catalog.locator('#data-type').selectOption('geojson');
          await catalog.locator('#data-name').fill(name);
          await catalog.locator('#data-url').fill(url);
          ok(await submit.isEnabled(), 'The current frame can start its own URL request · ' + name);
          await Promise.all([page.waitForRequest(url), submit.click()]);
        },
        async finish() {
          release();
          await page.waitForFunction(name => [...PortalLayers.layers.values()].some(l => l.cfg.name === name), name);
          const id = await page.evaluate(({name,target,count}) => {
            const rows = [...PortalLayers.layers.values()].filter(l => l.cfg.name === name);
            const frame = PortalAtlas.maps().find(m => m.id === target);
            if (rows.length !== 1 || !frame?.layerIds.includes(rows[0].id)) return null;
            const [l] = rows;
            if (l.data?.features.length !== count || PortalAtlas.maps().filter(m => m.layerIds.includes(l.id)).length !== 1) return null;
            window.stressSources.push({layer:l, data:l.data, source:portal.map.getSource(l.id)});
            return l.id;
          }, {name,target,count});
          ok(id, 'The response contains the expected records only on its originating frame · ' + name);
          return id;
        },
        dispose() {
          release();
          return page.unroute(url, handler);
        }
      };
    };
    const requestA = delayed('Delayed layout source', layout, 3);
    const requestB = delayed('New analysis source', second, 2);
    try {
      await requestA.start();
      await catalog.locator('#close-data-dialog').click();
      await switchFrame(second);
      const selected = await page.evaluate(() => PortalLayers.active.id);
      await requestB.start();
      const status = await catalog.locator('#data-message').textContent();
      const layoutData = await requestA.finish();
      ok(await catalog.isVisible() && await submit.isDisabled() &&
        await catalog.locator('#data-message').textContent() === status &&
        await page.evaluate(({selected,second,layoutData}) =>
          PortalAtlas.current().id === second && PortalLayers.active.id === selected &&
          PortalAtlas.current().layerIds.length === 2 && !PortalLayers.layers.get(layoutData).visible,
        {selected,second,layoutData}), 'The first response cannot hijack another map, the selected layer or the next import');
      const analysisData = await requestB.finish();
      await catalog.waitFor({state:'hidden'});
      await check(second, {...both,[analysisData]:true}, 'The analysis frame receives only the second response');
      await switchFrame(layout);
      await check(layout, {...both,[layoutData]:true}, 'The layout frame displays its own earlier response');
      await switchFrame(first);
      await check(first, {...both,[tiles]:false}, 'Concurrent imports leave the original map and its hidden preview intact');
    } finally {
      await Promise.all([requestA.dispose(), requestB.dispose()]);
    }
    ok(!qa.errors.length, 'Repeated library, preview, local import and map operations produce no browser exceptions');
  } finally {
    await routes.dispose();
    await page.evaluate(() => { delete window.stressSources; }).catch(() => {});
  }
};
