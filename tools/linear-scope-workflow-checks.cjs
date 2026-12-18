/* Select an area and load its original records, without a separate save step. */
const fs = require('node:fs');
const path = require('node:path');
const {createFixtures, installRoutes} = require('./usbf-display-fixtures.cjs');

function controls(page) {
  const panel = page.locator('#data-workspace-panel');
  return {
    panel,
    kind: panel.locator('[data-range-kind]'),
    source: panel.locator('[data-dw-source]'),
    load: panel.locator('[data-dw-load]'),
    box: panel.locator('[data-range-coordinates]'),
    status: panel.locator('[data-dw-status]'),
    tab: panel.locator('[data-dw-tab="load"]')
  };
}

async function loaded(page, previous) {
  await page.waitForFunction(id => {
    const current = PortalDataWorkspace.current();
    return !PortalDataWorkspace.loading && current?.id !== id && !!current?.data.provenance?.workspaceWorkset;
  }, previous, {timeout:60000});
  return page.evaluate(() => {
    const layer = PortalDataWorkspace.current();
    return {
      id: layer.id,
      ids: layer.data.features.map(feature => feature.properties.usbf_id),
      area: PortalDataWorkspace.area().id,
      scope: PortalDataWorkspace.range(),
      captured: layer.data.provenance.workspaceWorkset.area
    };
  });
}

async function checkDesktop(qa) {
  const {page, ok} = qa;
  const {panel, kind, source, load, box, status, tab} = controls(page);
  const fixture = createFixtures();
  const routes = await installRoutes(page, fixture);
  try {
    await qa.open('?empty=1#base=blank');
    const preview = await page.evaluate(async center => {
      portal.map.jumpTo({center, zoom:17, pitch:0, bearing:0});
      const layer = await PortalLayers.add(PortalLayers.catalog.find(c => c.id === 'usbf-live'), {restore:true, throwOnError:true});
      return layer.id;
    }, fixture.center);
    await page.locator('[data-added-row="'+preview+'"] .layer-purpose-actions [data-layer-action="load-data"]:visible').click();
    ok(await source.inputValue() === preview && await kind.inputValue() === 'view' && await load.isEnabled(),
      'The preview offers the current view as a one-click input');
    ok(routes.geoRequests.length === 0 && !await page.evaluate(() => PortalDataWorkspace.area()),
      'Opening the loader alone creates no area and reads no original records');
    const expected = await page.evaluate(() => portal.map.getBounds().toArray().flat());
    await panel.locator('[data-dw-keep]').check();
    await load.click();
    const first = await loaded(page, null);
    await page.locator('#attribute-table').waitFor();
    ok(first.scope.label === 'Map extent 1', 'A fixed view receives a distinct name to distinguish it from the moving map');
    ok(first.scope.bounds.every((n,i) => Math.abs(n-expected[i]) < 1e-8) && first.captured.kind === 'view' &&
      first.ids.join() === fixture.feature.properties.usbf_id && routes.geoRequests.length > 0,
      'One click fixes the visible boundary, reads actual GeoParquet and opens the matching table');
    ok(await panel.isHidden() && await page.evaluate(() => PortalInventory.rows.length === 1),
      'The user goes directly from a map preview to one original table record');
    await page.evaluate(() => PortalInventory.toggleTable());
    const id = await page.evaluate(async collection => {
      const layer = await PortalLayers.addGeoJSON('Building rows A–C', collection, {dataRole:'buildings'});
      PortalDataWorkspace.open({focus:'source'});
      return layer.id;
    }, qa.buildings);
    await source.selectOption(id);
    ok(await kind.inputValue() === 'saved' && await panel.locator('[data-dw-area]').inputValue() === first.area,
      'The previously used boundary is identifiable and can be reused');
    await kind.selectOption('box');
    await panel.locator('[data-dw-keep]').check();
    await box.fill('-77.07205,38.91195,-77.07165,38.91235');
    await page.evaluate(() => portal.map.jumpTo({center:[-73.985,40.748], zoom:16}));
    await panel.locator('[data-dw-preview]').click();
    ok(await page.evaluate(() => portal.map.getBounds().contains([-77.07185,38.91215])) && await load.isVisible(),
      'An explicit preview reveals a remote boundary and keeps the load button available');
    await panel.locator('[data-dw-back-map]').click();
    await box.fill('-77.07145,38.91195,-77.07105,38.91235');
    await load.click();
    const second = await loaded(page, first.id);
    ok(second.ids.join() === 'qa-1' && second.area !== first.area && second.scope.meta.kind === 'box' &&
      second.captured.coordinates[0] === -77.07145, 'The edited box replaces both the saved area and an earlier boundary preview for this load');
    ok(await panel.locator('[data-dw-go=stats]').isVisible() && await panel.locator('[data-dw-go=download]').isVisible() &&
      await panel.locator('[data-dw-workset]').inputValue() === second.id, 'The next actions target the exact newly loaded layer');
    await tab.click();
    await kind.selectOption('box');
    await box.fill('invalid');
    await load.click();
    await page.waitForFunction(() => document.querySelector('[data-dw-status]').textContent.trim());
    ok(await status.isVisible() && await page.evaluate(id => PortalDataWorkspace.current().id === id && PortalDataWorkspace.areas().length === 2, second.id),
      'Invalid coordinates stop at the area step and never silently load the former saved area');
    await box.fill('-77.07205,38.91195,-77.07165,38.91235');
    await panel.locator('[data-dw-preview]').click();
    await panel.locator('[data-dw-back-map]').click();
    await page.evaluate(() => portal.map.jumpTo({center:[-77.07065,38.91215], zoom:20}));
    await panel.locator('[data-range-use-view]').click();
    const bounds = (await box.inputValue()).split(',').map(Number);
    await load.click();
    const next = await loaded(page, second.id);
    ok(next.scope.meta.coordinates.every((v,i) => v === bounds[i]) && next.ids.includes('qa-2'),
      'Use current view coordinates discards stale preview geometry before loading');
    await tab.click();
    await panel.locator('[data-dw-draw=box]').click();
    await page.keyboard.press('Escape');
    await panel.waitFor();
    ok(await source.inputValue() === id && await page.evaluate(id => PortalDataWorkspace.current().id === id, next.id),
      'Escape returns to the same data source without adding an unwanted layer');
    await panel.locator('[data-dw-draw=polygon]').click();
    const canvas = await page.locator('.maplibregl-canvas').first().boundingBox();
    for (const [x,y] of [[-65,-55],[65,-55],[65,55],[-65,55]]) {
      await page.mouse.click(canvas.x+canvas.width/2+x, canvas.y+canvas.height/2+y);
    }
    await page.locator('[data-gis-finish]').click();
    await load.waitFor();
    ok(await kind.inputValue() === 'drawn' && await source.inputValue() === id, 'Finishing the polygon returns to its source and load action');
    await load.click();
    const drawn = await loaded(page, next.id);
    ok(drawn.captured.kind === 'drawn-polygon' && drawn.ids.join() === 'qa-2' &&
      await page.evaluate(({first,second}) => PortalLayers.layers.get(first).data.features.length === 1 &&
        PortalLayers.layers.get(second).data.features[0].properties.usbf_id === 'qa-1', {first:first.id, second:second.id}),
      'The polygon loads its own complete feature and preserves both previous results');
    await panel.locator('[data-dw-go=stats]').click();
    await page.locator('#analysis-workspace[open]').waitFor();
    ok(await page.locator('#analysis-layer').inputValue() === drawn.id, 'Statistics opens against the new polygon result');
    ok(!qa.errors.length, 'The desktop loading path has no uncaught page errors');
  } finally {
    await routes.dispose();
  }
}

async function checkPhone(qa) {
  const context = await qa.browser.newContext({viewport:{width:390,height:844}, hasTouch:true, isMobile:true, deviceScaleFactor:1});
  const page = await context.newPage(), errors = [];
  const {ok} = qa;
  const {panel, kind, source, load} = controls(page);
  page.on('pageerror',error => errors.push(error.message));
  try {
    await page.route('**/*',r => r.request().url().startsWith(qa.base) ? r.continue() : r.abort());
    await page.goto(qa.base+'?case=touch-scope#base=blank');
    await page.waitForFunction(() => window.portal?.ready && window.PortalDataWorkspace);
    const id = await page.evaluate(async data => {
      PortalI18n.setLocale('zh-CN');
      const layer = await PortalLayers.addGeoJSON('Building rows A–C', data, {dataRole:'buildings'});
      portal.map.jumpTo({center:[-77.07125,38.91215], zoom:18, bearing:0, pitch:0});
      PortalDataWorkspace.open({focus:'source'});
      return layer.id;
    }, qa.buildings);
    await source.selectOption(id);
    ok(await load.evaluate(el => {
      const r = el.getBoundingClientRect();
      return r.top>0 && r.bottom<=innerHeight && r.left>=0 && r.right<=innerWidth && document.elementFromPoint(r.x+r.width/2,r.y+r.height/2)===el;
    }), 'A phone user can reach the load button immediately');
    await panel.locator('[data-dw-keep]').check();
    await panel.locator('[data-dw-draw=box]').tap();
    await page.locator('[data-gis-stop]').tap();
    await panel.waitFor();
    ok(await source.inputValue() === id && !await page.evaluate(() => PortalDataWorkspace.area()), 'Touch cancellation restores the loader without committing a boundary');
    await panel.locator('[data-dw-draw=box]').tap();
    const canvas = await page.locator('.maplibregl-canvas').first().boundingBox();
    const cdp = await context.newCDPSession(page);
    const point = delta => ({x:Math.round(canvas.x+canvas.width/2+delta),y:Math.round(canvas.y+canvas.height/2+delta)});
    await cdp.send('Input.dispatchTouchEvent',{type:'touchStart', touchPoints:[point(-54)]});
    await cdp.send('Input.dispatchTouchEvent',{type:'touchMove', touchPoints:[point(54)]});
    await cdp.send('Input.dispatchTouchEvent',{type:'touchEnd', touchPoints:[]});
    await load.waitFor();
    ok(await kind.inputValue() === 'drawn' && await load.isEnabled(), 'A one-finger rectangle is immediately ready to load');
    await load.tap();
    const result = await loaded(page, id);
    ok(result.ids.join() === 'qa-1' && result.captured.kind === 'drawn-box', 'The phone loads only the building intersecting the drawn rectangle');
    ok(!errors.length, 'No phone page exceptions during area choice, cancellation, drawing or loading');
  } finally {
    await context.close();
  }
}

module.exports = async qa => {
  await checkDesktop(qa);
  await checkPhone(qa);
  fs.writeFileSync(path.join(qa.out,'linear-scope.json'), JSON.stringify({checks:qa.checks,errors:qa.errors},null,2));
};
