/* The same area and original records must reach the chosen task without a second selection. */
const fs = require('node:fs');
const {createFixtures, installRoutes} = require('./usbf-display-fixtures.cjs');

module.exports = async qa => {
  const {page, ok} = qa;
  const guide = page.locator('#task-guides-dialog');
  const panel = page.locator('#data-workspace-panel');
  const action = id => guide.locator('[data-guide-action="'+id+'"]:visible');
  const start = async goal => {
    if (!await guide.isVisible()) await page.locator('[data-task-guides]:visible').first().click();
    if (await guide.locator('[data-workflow-change]').isVisible()) await guide.locator('[data-workflow-change]').click();
    await guide.locator('[data-workflow="'+goal+'"]').click();
  };
  const load = panel.locator('[data-dw-load]');
  const run = guide.locator('[data-workflow-run]');
  const scope = guide.locator('[data-workflow-scope]');
  const kind = panel.locator('[data-range-kind]');
  const input = guide.locator('[data-workflow-layer]');
  const resume = page.locator('[data-workflow-resume]');
  const progress = guide.locator('[data-workflow-progress]');
  const setBox = async bounds => {
    await kind.selectOption('box');
    await panel.locator('[data-range-coordinates]').fill(bounds.join(','));
  };
  const apply = async () => {
    await load.click();
    await page.waitForFunction(() => document.querySelector('#task-guides-dialog')?.open &&
      document.querySelector('[data-workflow-progress]').value === 3, null, {timeout:60000});
    return page.evaluate(() => {
      const records = PortalDataWorkspace.current();
      return {id:records.id, bounds:(PortalDataWorkspace.loadingRange(records)||PortalDataWorkspace.range()).bounds, size:records.data.features.length};
    });
  };
  const count = async n => {
    await run.click();
    await page.waitForFunction(n => document.querySelector('[data-workflow-result] dd')?.textContent === String(n), n);
  };

  const fixture = createFixtures();
  const routes = await installRoutes(page, fixture);
  try {
    await qa.open('?empty=1#base=blank');
    const preview = await page.evaluate(async center => {
      portal.map.jumpTo({center, zoom:17, pitch:0, bearing:0});
      const layer = await PortalLayers.add(PortalLayers.catalog.find(c => c.id === 'usbf-live'), {restore:true, throwOnError:true});
      PortalLayers.selectLayer(layer.id);
      return layer.id;
    }, fixture.center);
    await start('count');
    await action('area').click();
    ok(await panel.locator('[data-dw-source]').inputValue() === preview && await kind.inputValue() === 'view' &&
      await panel.locator('[data-dw-goal]').innerText() === 'Count building records' && await resume.isHidden(),
      'The guide hands the active map preview, current view and goal to the original records loader');
    const bounds = await page.evaluate(() => portal.map.getBounds().toArray().flat());
    const first = await apply();
    ok(first.id !== preview && first.size === 1 && await input.inputValue() === first.id && routes.geoRequests.length > 0 &&
      first.bounds.every((v,i) => Math.abs(v - bounds[i]) < 1e-8) && await run.isEnabled() &&
      await panel.isHidden() && await page.locator('#attribute-table').isHidden(),
      'Loading proceeds directly to Count with the new original records, preserving the chosen view');
    ok(await guide.locator('[data-workflow-selected-count]').isHidden(),
      'Using the full dataset does not show a conflicting zero selected records message');
    await count(1);
    ok(await guide.locator('[data-workflow-next]').isEnabled(), 'Count uses the loaded record without another area choice');

    await start('download');
    await action('area').click();
    await panel.locator('[data-dw-draw=box]').click();
    ok(await panel.isHidden() && await resume.isHidden() && await page.locator('[data-gis-stop]').isVisible(),
      'Drawing on the map exposes a single cancel button and keeps the task out of the way');
    await page.locator('[data-gis-stop]').click();
    await panel.waitFor();
    ok(await resume.isHidden() && await panel.locator('[data-dw-goal]').innerText() === 'Download buildings for an area',
      'Canceling the drawing returns to the same task and source');
    await panel.locator('[data-dw-close]').click();
    await resume.click();
    ok(await progress.getAttribute('value') === '1' && await input.inputValue() === first.id,
      'Canceling another load does not advance using old records');
    await action('area').click();
    await setBox(fixture.bounds);
    const next = await apply();
    ok(next.id !== first.id && await input.inputValue() === next.id && await scope.inputValue() === 'all' &&
      next.bounds.every((v,i) => Math.abs(v - fixture.bounds[i]) < 1e-8),
      'The new box replaces the previous area and binds the new workset directly to Download');
    await run.click();
    const file = await qa.download(() => page.locator('#composer-download-data').click(), 'guided-online.geojson');
    const rows = JSON.parse(fs.readFileSync(file, 'utf8')).features;
    ok(rows.length === 1 && rows[0].properties.usbf_id === fixture.feature.properties.usbf_id &&
      rows[0].geometry.coordinates.length === fixture.feature.geometry.coordinates.length,
      'The download contains the original polygon and its courtyard');
    await page.locator('#map-composer-dialog [data-guide-return]').click();
    ok(await guide.locator('[data-workflow-next]').isEnabled() && !qa.errors.length,
      'The actual download satisfies this task without page errors');
  } finally {
    await routes.dispose();
  }

  await page.setViewportSize({width:390, height:844});
  await qa.open('?empty=1&guide=mobile#base=blank');
  const existing = await page.evaluate(async data => {
    await PortalI18n.setLocale('zh-CN');
    const layer = await PortalLayers.addGeoJSON('Existing records', data, {dataRole:'buildings'});
    PortalDataWorkspace.chooseWorkset(layer.id);
    return layer.id;
  }, qa.buildings);
  await start('count');
  await action('use-file').click();
  await guide.locator('[data-workflow-next]').click();
  await scope.selectOption('area');
  ok(await panel.isVisible() && await panel.locator('[data-dw-source-step]').isHidden() &&
    await panel.locator('[data-dw-run-step]').isHidden() && /[\u4e00-\u9fff]/.test(await load.innerText()),
    'Mobile Chinese users can choose an area for loaded records without another source or load step');
  await setBox([-77.0721,38.9119,-77.07165,38.91235]);
  const filtered = await apply();
  await count(1);
  ok(await guide.evaluate(el => el.scrollWidth <= el.clientWidth + 1) &&
    /[一-鿿]/.test(await guide.locator('[data-workflow-instruction]').innerText()),
    'The filtered count instruction is localized and fits the phone dialog');
  const edit = guide.locator('[data-workflow-edit-area]');
  ok(filtered.id === existing && filtered.size === 3 && await scope.inputValue() === 'area' && await edit.isVisible(),
    'Only one of the three original buildings is counted in the chosen box');
  await edit.click();
  await setBox([-77.0721,38.9119,-77.0710,38.91235]);
  await apply();
  ok(await guide.locator('[data-workflow-next]').isDisabled() && await input.inputValue() === existing,
    'Changing the area invalidates the previous count while keeping the same records');
  await count(2);
  ok(!qa.errors.length, 'The updated boundary counts two features and mobile handoff raised no page errors');
};
