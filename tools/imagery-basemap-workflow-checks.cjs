/* Exercise MapLibre and both basemap pickers with local image bytes. */
'use strict';
const {buildPMTiles} = require('./pmtiles-fixtures.cjs');

module.exports = async qa => {
  const {page, ok} = qa;
  const ids = ['naip', 'worldview'];
  const tile = buildPMTiles({kind: 'raster'}).tile;
  const endpoint = 'http://127.0.0.1:52763';
  const testToken = 'usbf-local-imagery-fixture';
  const requests = {naip: [], worldview: []};
  let unexpectedRequest = false, enabled, deny = false;
  const imagery = async route => {
    const req = route.request(), url = new URL(req.url());
    const headers = {'access-control-allow-origin': '*'};
    if (url.origin === endpoint) {
      if (url.pathname === '/v1/health') return route.fulfill({headers, json: {service: 'USBF Local Engine', apiVersion: 1}});
      if (url.pathname === '/v1/pair') return route.fulfill({headers, json: {token: testToken}});
      if (req.headers().authorization !== 'Bearer ' + testToken) return route.fulfill({headers, status: 401});
      if (url.pathname === '/v1/status') return route.fulfill({headers, json: {
        workspace: {id: 'imagery-fixture'}, capabilities: {worldview: enabled}
      }});
      if (url.pathname === '/v1/unpair') return route.fulfill({headers, status: 204});
      if (url.pathname === '/v1/jobs') return route.fulfill({headers, json: {jobs: []}});
      if (!url.pathname.startsWith('/v1/imagery/worldview/')) return route.fulfill({headers, status: 404});
      requests.worldview.push(url);
      if (!enabled || deny) return route.fulfill({headers, status: 403, json: {message: 'Access denied'}});
    } else if (/(^|\.)(maxar\.com|digitalglobe\.com)$/i.test(url.hostname) ||
      JSON.stringify([url.href, req.headers()]).includes(testToken)) {
      unexpectedRequest = true;
      return route.abort('blockedbyclient');
    } else if (url.origin === 'https://imagery.nationalmap.gov' && url.pathname.endsWith('/USGSNAIPImagery/ImageServer/exportImage')) {
      requests.naip.push(url);
      if (requests.naip.length === 1) return route.abort('connectionreset');
    } else return route.fallback();
    return route.fulfill({status: 200, contentType: 'image/png', body: tile, headers});
  };
  await page.route('**/*', imagery);

  const entry = (host, id) => host.locator('[data-bm-choice="' + id + '"]');
  const dialog = page.locator('#basemap-dialog');
  const tabs = page.locator('#project-maps [data-atlas-action=switch]');
  const snapshot = () => page.evaluate(() => {
    const m = portal.map, layer = PortalLayers.active;
    return JSON.stringify({
      camera: [...m.getCenter().toArray(), m.getZoom(), m.getPitch(), m.getBearing()],
      layers: [...PortalLayers.layers.keys()], active: layer.id, visible: layer.visible,
      workset: PortalDataWorkspace.current().id, records: layer.data.features,
      selected: PortalGISSelection.count(layer)
    });
  });
  async function checkMap(id) {
    await page.waitForFunction(id => portal.getBasemap() === id &&
      PortalBasemaps.sourceId === 'base-' + id, id);
    // Newly revealed sources may report loaded before MapLibre's next frame.
    await page.evaluate(() => new Promise(resolve => {
      portal.map.once('render', () => resolve());
      portal.map.triggerRepaint();
    }));
    await page.waitForFunction(id => portal.map.isSourceLoaded('base-' + id), id);
    const state = await page.evaluate(id => {
      const style = portal.map.getStyle(), key = 'base-' + id;
      return {
        visible: style.layers.filter(l => l.id.startsWith('base-') && l.layout?.visibility !== 'none').map(l => l.id),
        source: style.sources[key], credits: PortalComposer.sources().basemaps,
        hash: new URLSearchParams(location.hash.slice(1)).get('base'),
        available: document.querySelector('#tile-warning').hidden
      };
    }, id);
    ok(state.visible.length === 1 && state.visible[0] === 'base-' + id &&
      state.source.type === 'raster' && state.hash === id && state.available,
      id + ' is the only visible basemap and is recorded in the map link');
    ok(state.credits.length === 1 && state.credits[0].name === id &&
      (id === 'naip' ? /NAIP|USDA/i : /Maxar/i).test(state.credits[0].attribution),
      id + ' exports the active source attribution');
  }
  try {
    await qa.open('?empty=1#base=blank');
    await page.evaluate(async data => {
      portal.map.jumpTo({center: [-77.07125, 38.91215], zoom: 17});
      const layer = await PortalLayers.addGeoJSON('DC sample', data, {dataRole: 'buildings'});
      PortalGISSelection.set(layer, [layer.data.features[1]], 'replace');
    }, qa.buildings);
    const before = await snapshot();
    await page.locator('[data-add-data]:visible').first().click();
    const catalog = page.locator('#source-panel-basemaps');
    await page.locator('#data-dialog [data-source-tab=basemaps]').click();
    for (const id of ids) ok(await entry(catalog, id).count() === 1, 'Add data offers one ' + id + ' choice');
    await Promise.all([page.waitForResponse(r => r.url() === requests.naip[0]?.href && r.ok()),
      entry(catalog, 'naip').click()]);
    await checkMap('naip');
    ok(requests.naip.filter(url => url.href === requests.naip[0].href).length === 2 &&
      new Set(requests.naip.map(url => url.href)).size === requests.naip.length - 1,
      'NAIP retries the dropped tile once without reloading successful tiles');
    ok(requests.naip.length > 0 && requests.naip.every(({searchParams: params}) => {
      const box = (params.get('bbox') || '').split(',').map(Number);
      return box.length === 4 && box.every(Number.isFinite) && box[0] < box[2] && box[1] < box[3] &&
        params.get('bboxSR') === '3857' && params.get('imageSR') === '3857' && params.get('size') === '512,512';
    }), 'NAIP requests 512 px images for resolved Web Mercator tile bounds');
    ok(await snapshot() === before, 'NAIP preserves the current view, original records and selection');
    const notice = page.locator('#imagery-notice');
    await page.evaluate(() => portal.map.jumpTo({center: [-157.85, 21.31]}));
    await notice.waitFor();
    ok(/NAIP/.test(await notice.innerText()), 'NAIP explains missing coverage outside the contiguous U.S.');
    await page.evaluate(() => portal.map.jumpTo({center: [-77.07125, 38.91215]}));
    await notice.waitFor({state: 'hidden'});

    await page.evaluate(() => PortalAtlas.create({kind: 'analysis', layer: PortalLayers.active}));
    const analysis = await snapshot();
    const openPicker = async () => {
      if (!await dialog.isVisible()) await page.locator('.basemap-preview[data-modal=basemap]').click();
    };
    await openPicker();
    ok(await entry(dialog, 'naip').getAttribute('aria-pressed') === 'true', 'New map inherits the previous basemap');
    const access = page.locator('#worldview-dialog[open]');
    for (const reason of ['Unpaired', 'Older engine', 'Paired without a key']) {
      await openPicker();
      await entry(dialog, 'worldview').click();
      await access.waitFor();
      ok(!requests.worldview.length && await page.evaluate(() => portal.getBasemap() === 'naip') &&
        await snapshot() === analysis, reason + ' shows guidance and keeps NAIP and the analysis layer');
      const message = await access.innerText();
      ok(message.includes('desktop app') && message.includes('Maxar API key') &&
        message.includes({'Unpaired': 'Connect a local engine', 'Older engine': 'Update USBF Engine',
          'Paired without a key': 'no Maxar API key'}[reason]),
        reason + ' explains the next step without asking for a key in the browser');
      await access.locator('[data-worldview-close]').first().click();
      if (reason === 'Older engine') enabled = false;
      if (reason === 'Unpaired') await page.evaluate(endpoint => PortalNativeEngine.pair('test', endpoint), endpoint);
    }
    enabled = true;
    // The next selection must discover the new desktop key without polling or pairing again.
    deny = true;
    await openPicker();
    await entry(dialog, 'worldview').click();
    await access.waitFor();
    ok(requests.worldview.length === 1 && /Maxar denied/.test(await access.innerText()) &&
      await page.evaluate(() => portal.getBasemap() === 'naip') && await snapshot() === analysis,
      'A rejected probe keeps NAIP visible and stops additional WorldView requests');
    await access.locator('[data-worldview-naip]').click();
    deny = false;
    requests.worldview.length = 0;
    await openPicker();
    await entry(dialog, 'worldview').click();
    await checkMap('worldview');
    await openPicker();
    ok(await entry(dialog, 'worldview').getAttribute('aria-pressed') === 'true', 'The sidebar marks WorldView as selected');
    await dialog.locator('[data-bm-close]').first().click();
    ok(await snapshot() === analysis, 'WorldView keeps the same geometry and analysis input at building scale');
    ok(requests.worldview.length > 1 && requests.worldview.every(url =>
      /^\/v1\/imagery\/worldview\/\d+\/\d+\/\d+\.png$/.test(url.pathname) && !url.search),
      'MapLibre receives WorldView tiles from authenticated local engine requests');
    ok(requests.worldview.filter(url => url.pathname === requests.worldview[0].pathname).length === 1,
      'The WorldView probe tile is reused for the first rendering');
    const savedWorldView = await page.evaluate(async () => (await PortalProject.collect('WorldView')).project);
    ok(!JSON.stringify(savedWorldView).includes(testToken) && await page.evaluate(async key => {
      const share = await PortalMapShare.collect();
      const values = [share, PortalMapShare.html(share), PortalComposer.sources(),
        PortalBasemaps.current(), location.href, {...localStorage}];
      return !JSON.stringify(values).includes(key);
    }, testToken), 'The local engine token stays out of projects, links, shared maps, export credits and local storage');
    await tabs.first().click();
    await checkMap('naip');
    ok(await snapshot() === before, 'The first map keeps its own selection, camera and layer after switching');
    const project = await page.evaluate(async () => (await PortalProject.collect('Imagery views')).project);
    ok(project.layers.length === 1 && project.view.basemap === 'naip' &&
      project.presentation.atlas.maps.map(m => m.view.basemap).join() === ids.join(),
      'One saved dataset serves two maps with independent imagery');
    await page.evaluate(async project => {
      portal.setBasemap('blank');
      await PortalProject.restore(await PortalProject.prepare(project));
    }, project);
    await checkMap('naip');
    await tabs.nth(1).click();
    await checkMap('worldview');
    ok(await page.evaluate(() => PortalDataWorkspace.current().data.features.length === 3 &&
      PortalLayers.layers.size === 1), 'Reopening both maps retains all three original buildings');

    deny = true;
    await page.evaluate(() => portal.map.jumpTo({center: [-83.92, 35.96]}));
    await notice.waitFor();
    ok(await page.evaluate(() => !PortalImagery.enabled() &&
      portal.map.getLayoutProperty('base-worldview', 'visibility') === 'none'),
      'A denied tile after switching locations hides WorldView and shows recovery options');
    deny = false;
    await notice.locator('button').click();
    await page.waitForFunction(() => PortalImagery.enabled() &&
      portal.map.getLayoutProperty('base-worldview', 'visibility') === 'visible');
    await notice.waitFor({state: 'hidden'});
    ok(await page.evaluate(() => PortalDataWorkspace.current().data.features.length === 3),
      'Reconnecting WorldView preserves the analytical records');

    await page.setViewportSize({width: 390, height: 844});
    await page.evaluate(() => { PortalI18n.setLocale('zh-CN'); PortalBasemaps.open('builtin'); });
    for (const id of ids) {
      const choice = entry(dialog, id);
      await choice.scrollIntoViewIfNeeded();
      const text = await choice.innerText();
      ok(/[一-鿿]/.test(text) && (id === 'naip' ? /NAIP/i : /Worldview/i).test(text),
        'Chinese guidance retains the ' + id + ' name');
    }
    ok(await dialog.evaluate(d => d.scrollWidth <= d.clientWidth + 1), 'The imagery picker fits a phone screen');
    await qa.screenshot('imagery-phone-zh.png');
    await dialog.locator('[data-bm-close]').first().click();
    await page.evaluate(() => PortalNativeEngine.unpair());
    await notice.waitFor();
    ok(await page.evaluate(() => !PortalImagery.enabled() &&
      portal.map.getLayoutProperty('base-worldview', 'visibility') === 'none'),
      'Disconnecting the engine hides licensed imagery and explains how to reconnect');
    ok(!qa.errors.length, 'Imagery changes and project restoration produce no browser exceptions');

    const count = requests.worldview.length;
    await page.goto('about:blank');
    await qa.open('?empty=1&unpaired=1#base=blank');
    await page.evaluate(async project => PortalProject.restore(await PortalProject.prepare(project)), savedWorldView);
    await notice.waitFor();
    ok(requests.worldview.length === count && await page.evaluate(() =>
      !PortalNativeEngine.status().paired && portal.getBasemap() === 'worldview' &&
      portal.map.getLayoutProperty('base-worldview', 'visibility') === 'none' &&
      PortalDataWorkspace.current().data.features.length === 3),
      'A fresh unpaired workspace can reopen WorldView projects with a notice and no imagery requests');
    ok(!unexpectedRequest, 'The browser never requests Maxar directly or sends its engine token elsewhere');
    ok(!qa.errors.length, 'Unpaired restoration produces no browser exceptions');
  } finally {
    await page.evaluate(() => PortalNativeEngine.status().paired && PortalNativeEngine.unpair()).catch(() => {});
    await page.unroute('**/*', imagery);
  }
};
