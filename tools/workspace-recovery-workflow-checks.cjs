/* Dialogs own their keyboard events; the release remains reachable without WebGL. */
module.exports = async function (qa) {
  const page = qa.page;
  await qa.open();
  await page.evaluate(() => {
    PortalSidebar.open('layers');
    portal.setTool('measure');
    PortalLayers.open();
  });
  await page.keyboard.press('Escape');
  await page.waitForFunction(() => !document.querySelector('#data-dialog').open);
  qa.ok(await page.evaluate(() => portal.getTool() === 'measure' && PortalSidebar.isOpen), 'Dismissing Add Data keeps the active map tool and layer panel');

  await page.locator('#map').focus();
  await page.keyboard.press('/');
  qa.ok(await page.locator('#layer-filter').evaluate(el => document.activeElement === el), 'Slash from the map opens and focuses layer search');
  await page.keyboard.type('test/string');
  qa.ok(await page.locator('#layer-filter').inputValue() === 'test/string', 'Slash remains editable inside a search field');

  await page.setViewportSize({ width: 390, height: 844 });
  const mapLibrary = '**/vendor/maplibre-gl-*.js*';
  await page.route(mapLibrary, route => route.abort());
  await page.goto(qa.base, { waitUntil: 'domcontentloaded' });
  await page.locator('#map-failure').waitFor();
  const fallback = page.locator('#map-failure');
  qa.ok(await fallback.locator('a[href="https://source.coop/opengeos/us-buildings"]').isVisible(), 'The dataset can be opened when the map cannot start');
  qa.ok(await page.locator('.compact-toolbar').isHidden(), 'Unavailable map operations stay out of the recovery screen');
  qa.ok(await fallback.evaluate(el => el.getBoundingClientRect().left >= 0 && el.getBoundingClientRect().right <= innerWidth), 'Recovery actions fit the phone screen');
  await page.selectOption('#interface-language', 'zh-CN');
  await fallback.getByRole('button', { name: '重新加载地图' }).waitFor();
  await page.screenshot({ path: require('path').join(qa.out,'recovery-mobile-zh.png') });
  await page.unroute(mapLibrary);
  await fallback.getByRole('button', { name: '重新加载地图' }).click();
  await page.waitForFunction(() => window.portal?.ready);
  qa.ok(await fallback.isHidden(), 'Retry starts the normal workspace when the library becomes available');

  await page.addInitScript(() => {
    const getContext = HTMLCanvasElement.prototype.getContext;
    HTMLCanvasElement.prototype.getContext = function (type, ...options) {
      return /webgl/i.test(type) ? null : getContext.call(this, type, ...options);
    };
  });
  await page.reload({ waitUntil: 'domcontentloaded' });
  await fallback.waitFor();
  await fallback.getByText(/图形加速/).waitFor();
  await page.locator('.workspace-help-button').click();
  const help = page.locator('#workspace-dialog[open]');
  qa.ok(await help.getByText('你可以在这里查看数据集信息或反馈问题。').isVisible(), 'Graphics failure still offers translated dataset help');
  qa.ok(await help.locator('[data-help-start]').isHidden(), 'Help offers actions available on the recovery screen');
  await page.keyboard.press('Escape');
  await page.waitForFunction(() => !document.querySelector('#workspace-dialog').open);
  qa.ok(await fallback.isVisible(), 'Escape returns from Help to the recovery screen');
};
