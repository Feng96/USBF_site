/* Test the same entry points used by the layer list, catalog and drawing tools. */
const fs = require('node:fs');
const path = require('node:path');
const {createFixtures, installRoutes} = require('./usbf-display-fixtures.cjs');

module.exports = async qa => {
  const {page, ok} = qa;
  const fixture = createFixtures();
  const routes = await installRoutes(page, fixture);
  const panel = page.locator('#data-workspace-panel');
  const source = () => panel.locator('[data-dw-source]').inputValue();
  const execution = () => panel.locator('[data-dw-execution]').inputValue();
  const openCatalog = () => page.locator('.toolbar-shortcuts [data-add-data]').click();
  const loadCard = async id => {
    await page.locator('[data-catalog-load="' + id + '"]').click();
    await panel.waitFor();
  };
  const close = () => panel.locator('[data-dw-close]').click();
  const camera = () => page.evaluate(() => JSON.stringify([
    portal.map.getCenter(), portal.map.getZoom(), portal.map.getBearing(), portal.map.getPitch()
  ]));
  const layerCount = () => page.evaluate(() => PortalLayers.layers.size);

  try {
    await qa.open('?empty=1#base=blank');
    const previous = await camera();
    await page.evaluate(()=>PortalAtlas.create({kind:'analysis'}));
    await page.locator('[data-layer-load]').click();
    await panel.waitFor();
    ok(await source() === 'catalog:usbf-live' && await layerCount() === 0 && await camera() === previous,
      'The empty analysis group opens the loading panel without adding a layer or moving the map');
    await close();
    await openCatalog();
    const buttons = await page.locator('[data-catalog-load]').evaluateAll(rows => rows.map(node => node.dataset.catalogLoad).sort());
    const expected = await page.evaluate(() => PortalLayers.catalog.filter(cfg => {
      const info = PortalDataSources.describe({cfg});
      return info.kind === 'provider' && info.originalAvailable;
    }).map(cfg => cfg.id).sort());
    ok(buttons.length > 0 && JSON.stringify(buttons) === JSON.stringify(expected),
      'Only providers offering original records have an area loading action');

    await loadCard('usbf-live');
    ok(await source() === 'catalog:usbf-live' && await layerCount() === 0 && await camera() === previous,
      'The USBF catalog entry opens the loader without adding a preview');
    await close();
    await openCatalog();
    await loadCard('osm-buildings');
    ok(await source() === 'catalog:osm-buildings' && await execution() === 'native' && await layerCount() === 0,
      'OSM opens with the local engine selected and no preview');
    await close();
    await openCatalog();
    await loadCard('dc-government');
    ok(await source() === 'catalog:dc-government' && await execution() === 'browser' && await layerCount() === 0,
      'DC opens in the browser even after a local source');
    await close();

    await page.evaluate(center => {
      portal.map.jumpTo({center, zoom:17, pitch:0, bearing:0});
      PortalDraw.open();
    }, fixture.center);
    await page.locator('#draw-name').fill('Example Alpha');
    await page.locator('#drawing-form [type=submit]').click();
    const box = await page.locator('.maplibregl-canvas').boundingBox();
    for (const [u,v] of [[.33,.29],[.66,.29],[.66,.71],[.33,.71]]) {
      await page.mouse.click(box.x + box.width * u, box.y + box.height * v);
    }
    await page.locator('#draw-finish').click();
    await page.locator('#study-area-dialog').waitFor();
    ok(await page.locator('#study-add-data').isVisible() && await page.locator('#study-summarize').isHidden() &&
      await page.locator('#study-buildings').isHidden(), 'A drawing on an empty map offers one useful next step');
    const geometry = await page.evaluate(() => JSON.stringify(PortalLayers.active.data.features[0].geometry));
    await page.locator('#study-add-data').click();
    await panel.waitFor();
    ok(await source() === 'catalog:usbf-live' && await panel.locator('[data-dw-range] [data-range-kind]').inputValue() === 'drawn' &&
      await panel.locator('[data-dw-handoff-area]').innerText() === 'Example Alpha', 'The named polygon carries directly into the loader');
    await panel.locator('[data-dw-load]').click();
    await page.waitForFunction(() => !PortalDataWorkspace.loading &&
      PortalDataWorkspace.worksets().some(layer => layer.data?.provenance?.workspaceWorkset), null, {timeout:60000});
    ok(routes.geoRequests.length > 0 && await page.evaluate(({shape, id}) => {
      const rows = PortalDataWorkspace.current().data.features;
      return JSON.stringify(PortalDataWorkspace.loadingRange(PortalDataWorkspace.current()).mask.geometry) === shape &&
        rows.length === 1 && rows[0].properties.usbf_id === id;
    }, {shape:geometry, id:fixture.feature.properties.usbf_id}),
    'A single load keeps the polygon and returns the original GeoParquet record without a manual save');

    await page.evaluate(() => {
      PortalDataWorkspace.hide();
      if (!document.querySelector('#attribute-table').hidden) PortalInventory.toggleTable();
    });
    await openCatalog();
    ok(await page.locator('#data-dialog [data-catalog-add=usbf-live]').isDisabled() &&
      await page.locator('[data-catalog-load=usbf-live]').isEnabled(), 'A source with a preview still offers the load action');
    const count = await layerCount();
    await loadCard('usbf-live');
    const preview = await page.evaluate(() => Array.from(PortalLayers.layers.values()).find(layer => layer.cfg.id === 'usbf-live').id);
    ok(await source() === preview && await layerCount() === count, 'The catalog reuses an existing preview without duplicating it');
    await close();

    await page.setViewportSize({width:390, height:844});
    await page.evaluate(() => PortalI18n.setLocale('zh-CN'));
    await openCatalog();
    await page.waitForFunction(() => document.querySelector('[data-catalog-load=usbf-live]').innerText.includes('选范围'));
    const fits = el => el.scrollWidth <= el.clientWidth;
    ok(await page.locator('#data-dialog').evaluate(fits) && await page.locator('#data-catalog-cards').evaluate(fits),
      'Preview and load actions fit a 390 px Chinese catalog');
    await loadCard('dc-government');
    ok(await source() === 'catalog:dc-government', 'The Chinese phone action opens the chosen source');
    ok(!qa.errors.length, 'No uncaught browser errors');
    fs.writeFileSync(path.join(qa.out, 'catalog-linear.json'), JSON.stringify({checks:qa.checks, errors:qa.errors, buttons}, null, 2));
  } finally {
    await routes.dispose();
  }
};
