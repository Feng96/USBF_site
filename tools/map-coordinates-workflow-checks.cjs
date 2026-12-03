/* Coordinate picker and clipboard behaviour on the actual map canvas. */
const assert = require('node:assert/strict');
const {writeFileSync} = require('node:fs');
const path = require('node:path');

module.exports = async function (qa) {
  const page = qa.page;
  await qa.open('?empty=1#base=blank');
  const dialog = page.locator('#map-coordinates-dialog');
  const pair = page.locator('#coordinate-pair');
  const center = [-77.05, 38.91];
  await page.evaluate(center => portal.map.jumpTo({center,zoom:14,bearing:22,pitch:20}),center);
  const snapshot = () => page.evaluate(() => ({
    camera:[...portal.map.getCenter().toArray(),portal.map.getZoom(),portal.map.getBearing(),portal.map.getPitch()],
    layers:PortalLayers.layers.size, project:PortalProjects.current.id
  }));
  const before = await snapshot();
  const open = async () => {
    if (!await page.locator('#toolbar-map-trigger').isVisible()) await page.locator('#workspace-tools-toggle').click();
    await page.locator('#toolbar-map-trigger').click();
    await page.locator('[data-map-coordinates]').click();
    await dialog.waitFor();
  };
  await open();
  qa.ok(await pair.inputValue() === '-77.050000, 38.910000' && await page.locator('#coordinate-reference-label').isHidden(), 'The map menu opens with centre longitude and latitude in WGS84');
  await page.keyboard.press('Escape');
  qa.ok(!await dialog.isVisible(), 'Escape closes the coordinate dialog');

  await page.evaluate(() => PortalCRS.set('EPSG:3857'));
  await open();
  const R = 6378137;
  const expected = [R*center[0]*Math.PI/180, R*Math.log(Math.tan(Math.PI/4+center[1]*Math.PI/360))];
  qa.ok((await pair.inputValue()).split(',').every((n,i)=>Math.abs(+n-expected[i])<.01) && await page.locator('#coordinate-reference').inputValue()==='EPSG:3857','The working CRS reports Web Mercator metres matching an independent projection');
  await page.locator('#coordinate-reference').selectOption('EPSG:4326');
  qa.ok(await pair.inputValue() === '-77.050000, 38.910000' && await page.evaluate(()=>PortalCRS.get())==='EPSG:3857','Choosing WGS84 for the clipboard preserves the workspace CRS');

  await page.evaluate(()=>Object.defineProperty(navigator,'clipboard',{configurable:true,value:{async writeText(text){window.qaCopiedCoordinate=text;}}}));
  await page.locator('#copy-coordinate-pair').click();
  qa.ok(await page.evaluate(()=>window.qaCopiedCoordinate)==='-77.050000, 38.910000' && await page.locator('#coordinate-feedback').textContent()==='Coordinates copied.','Copy writes a plain numeric pair and confirms success');
  await page.evaluate(()=>Object.defineProperty(navigator,'clipboard',{configurable:true,value:{async writeText(){throw new Error('Unavailable');}}}));
  await page.locator('#copy-coordinate-pair').click();
  qa.ok(await pair.evaluate(n=>n===document.activeElement && n.selectionStart===0 && n.selectionEnd===n.value.length),'A denied clipboard leaves the complete pair selected for manual copying');

  await page.locator('[data-pick-coordinate]').click();
  qa.ok(!await dialog.isVisible() && await page.evaluate(()=>portal.getTool()==='coordinates'),'Choose a point activates a single map pick');
  const coords = await page.evaluate(()=>{
    const map=portal.map, canvas=map.getCanvas(), bounds=canvas.getBoundingClientRect();
    const p={x:Math.round(bounds.width*.61),y:Math.round(bounds.height*.53)};
    return {x:bounds.x+p.x,y:bounds.y+p.y,point:map.unproject([p.x,p.y]).wrap().toArray()};
  });
  await page.mouse.click(coords.x,coords.y);
  await dialog.waitFor();
  await page.locator('#coordinate-reference').selectOption('EPSG:4326');
  const picked=(await pair.inputValue()).split(',').map(Number);
  qa.ok(picked.every((n,i)=>Math.abs(n-coords.point[i])<.000002) && await page.evaluate(()=>portal.getTool()==='explore'),'A screen click returns the chosen map point even in a tilted, rotated view');
  await page.locator('[data-close-coordinates]').click();
  await page.mouse.click(coords.x,coords.y,{button:'right'});
  await dialog.waitFor();
  qa.ok((await page.locator('#coordinate-location').textContent()).includes('point you chose'),'Right-click opens coordinates for that map point');
  await page.locator('[data-pick-coordinate]').click();
  await page.keyboard.press('Escape');
  qa.ok(await page.evaluate(()=>portal.getTool()==='explore'),'Escape cancels picking without changing the map');
  assert.deepEqual(await snapshot(),before);
  qa.ok(true,'Reading and copying coordinates preserve the map camera, layer collection and Project');

  await page.setViewportSize({width:390,height:844});
  await page.selectOption('#interface-language','zh-CN');
  await open();
  qa.ok(await page.locator('#map-coordinates-title').textContent()==='获取地图坐标' && await page.locator('[data-pick-coordinate]').textContent()==='在地图上选点','The coordinate dialog is translated and fits a phone');
  qa.ok(await dialog.evaluate(d=>d.getBoundingClientRect().left>=0 && d.getBoundingClientRect().right<=innerWidth && d.scrollWidth<=d.clientWidth+1),'Coordinates, CRS and both actions fit at 390 px');
  await page.locator('[data-pick-coordinate]').click();
  await page.mouse.click(240,340);
  await dialog.waitFor();
  qa.ok(await page.locator('#coordinate-location').textContent()==='这是所选位置的坐标。','A phone-sized map opens the selected point using the same command');
  await page.locator('[data-close-coordinates]').click();
  const touch = await qa.browser.newContext({viewport:{width:390,height:844},isMobile:true,hasTouch:true});
  try {
    const phone = await touch.newPage();
    await phone.goto(qa.base + '?empty=1#base=blank');
    await phone.waitForFunction(()=>window.portal?.ready);
    await phone.selectOption('#interface-language','zh-CN');
    await phone.locator('#workspace-tools-toggle').tap();
    await phone.locator('#toolbar-map-trigger').tap();
    await phone.locator('[data-map-coordinates]').tap();
    await phone.locator('[data-pick-coordinate]').tap();
    const at = await phone.locator('.maplibregl-canvas').boundingBox();
    await phone.touchscreen.tap(Math.round(at.x+at.width*.53),Math.round(at.y+at.height*.61));
    await phone.locator('#map-coordinates-dialog').waitFor();
    qa.ok(await phone.locator('#coordinate-location').textContent()==='这是所选位置的坐标。' && await phone.evaluate(()=>portal.getTool()==='explore'),'An actual touchscreen tap captures a point and exits the pick tool');
    await phone.screenshot({path:path.join(qa.out,'map-coordinates-phone-zh.png')});
  } finally { await touch.close(); }
  writeFileSync(path.join(qa.out,'coordinates.json'),JSON.stringify({expected,picked,checks:qa.checks},null,2));
};
