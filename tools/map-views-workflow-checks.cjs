const fs = require('node:fs');
const path = require('node:path');
module.exports = async function (qa) {
  const {page, ok} = qa;
  await qa.open('?empty=1#base=blank');
  const previous = '[data-map-history="previous"]', next = '[data-map-history="next"]';
  const dialog = page.locator('#map-bookmarks-dialog');
  const name = dialog.locator('#map-bookmark-name');
  async function openMapMenu() {
    const trigger = page.locator('#toolbar-map-trigger');
    if (!await trigger.isVisible()) await page.locator('#workspace-tools-toggle').click();
    if (await trigger.getAttribute('aria-expanded') !== 'true') await trigger.click();
  }
  async function clickMapAction(selector) {
    await openMapMenu();
    await page.locator('#toolbar-map-menu').locator(selector).click();
  }
  async function openBookmarks() { await clickMapAction('[data-open-bookmarks]'); }
  const position=()=>page.evaluate(()=>[...portal.map.getCenter().toArray(),portal.map.getZoom(),portal.map.getBearing(),portal.map.getPitch()].map(n=>+n.toFixed(5)));
  const move=(center,zoom,bearing=0,pitch=0)=>page.evaluate(v=>{portal.setViewMode(!!v.pitch,false);portal.map.jumpTo(v);},{center,zoom,bearing,pitch});
  const start=await position();
  ok(await page.locator(previous).isDisabled() && await page.locator(next).isDisabled(),'A new Project starts with a single map view');
  const source=await page.evaluate(async data=>{
    const scope=PortalGISRange.value(turf.bboxPolygon([-77.08,38.91,-77.06,38.92]),'Courtyard',{kind:'box',crs:'EPSG:4326'});
    await PortalDataWorkspace.saveArea(scope,'Courtyard');
    const layer=await PortalLayers.addGeoJSON('Buildings',data,{dataRole:'buildings'});
    PortalGISSelection.set(layer,[layer.data.features[0]],'replace');
    return {id:layer.id,area:PortalDataWorkspace.area().id};
  },qa.buildings);
  ok(JSON.stringify(await position())===JSON.stringify(start),'Adding a study area and source keeps the starting view');
  await move([-77.072,38.912],17,23,42);
  const courtyard=await position();
  await move([-75.163,39.95],14);
  await clickMapAction(previous);
  ok(JSON.stringify(await position())===JSON.stringify(courtyard) && await page.evaluate(()=>portal.view3d),'Previous restores the exact location, zoom, rotation, pitch and 3D mode');
  await clickMapAction(next);
  ok((await position())[0]===-75.163,'Next advances to the later view');
  await clickMapAction(previous);
  await move([-74,40.72],15);
  ok(await page.locator(next).isDisabled(),'Navigating from an earlier view replaces its forward history');
  await clickMapAction(previous);
  ok(await page.evaluate(s=>PortalDataWorkspace.area().id===s.area && PortalGISSelection.count(PortalLayers.layers.get(s.id))===1,source),'Camera history preserves the analytical boundary and selected building');

  await openBookmarks();
  await name.fill('Courtyard <1>');
  await dialog.locator('#map-bookmark-save').click();
  ok(await dialog.getByRole('button',{name:'Courtyard <1>',exact:true}).isVisible(),'Bookmark names render literally');
  await name.fill('courtyard <1>');
  await dialog.locator('#map-bookmark-save').click();
  ok(await dialog.getByRole('status').innerText() === 'A bookmark already has that name. Choose another name.','A duplicate name cannot overwrite a saved location');
  await dialog.locator('[data-bookmarks-close]').click();
  await move([-73.97,40.754],14);
  await openBookmarks();
  await dialog.locator('[data-bookmark-edit]').click();
  await name.fill('庭院 · Courtyard');
  await dialog.locator('#map-bookmark-save').click();
  await dialog.getByRole('button',{name:'庭院 · Courtyard',exact:true}).click();
  ok(JSON.stringify(await position())===JSON.stringify(courtyard),'Renaming a bookmark keeps its recorded location');
  ok(await page.locator('#map-place-name').innerText()==='庭院 · Courtyard','Going to a saved view displays the chosen place name');
  ok(await page.evaluate(()=>PortalProjects.dirty),'Adding or editing a bookmark marks the Project as changed');
  const file=await page.evaluate(async()=>{
    const {project}=await PortalProject.collect('Bookmarked project');
    const {project:shared}=await PortalProject.collect('Public map',{workspaceState:false});
    const saved=await PortalProjects.save();
    return {project,sharedBookmarks:shared.presentation.bookmarks||[],saved:!!saved};
  });
  ok(file.saved && file.project.presentation.bookmarks.length===1,'The browser library and portable Project include named views');
  ok(file.sharedBookmarks.length===0,'Sharing the current map does not publish other bookmarked locations');
  await page.evaluate(()=>PortalProjects.newProject());
  ok(await page.evaluate(()=>!PortalMapViews.serialize().length)&&await page.locator(previous).isDisabled(),'A new Project clears saved places and navigation history');
  await page.evaluate(async project=>{
    await PortalProjects.openFile(new File([JSON.stringify(project)],'bookmarked.usbf.json',{type:'application/json'}));
  },file.project);
  ok(await page.locator(previous).isDisabled() && await page.evaluate(()=>PortalMapViews.serialize()[0]?.name==='庭院 · Courtyard'),'Reopening the portable file restores its places and starts fresh view history');
  const invalid=await page.evaluate(async project=>{
    project.presentation.bookmarks[0].zoom=200;
    try{await PortalProject.prepare(project);return false;}catch(_){return PortalMapViews.serialize()[0].name==='庭院 · Courtyard';}
  },file.project);
  ok(invalid,'An invalid imported bookmark is rejected before it can affect the open Project');
  await page.setViewportSize({width:390,height:844});
  await page.locator('#interface-language').selectOption('zh-CN');
  await openBookmarks();
  ok(await dialog.getByRole('heading',{name:'项目地点书签'}).isVisible(),'The phone bookmark dialog uses the selected interface language');
  ok(await dialog.locator('[data-bookmark-edit]').innerText()==='编辑','Bookmark controls translate while the saved name stays intact');
  ok(await dialog.evaluate(el=>el.scrollWidth<=el.clientWidth+1),'The bookmark form and actions fit the phone screen');
  await qa.screenshot('phone-bookmarks-zh.png');
  await dialog.locator('[data-bookmark-edit]').click();
  await dialog.locator('[data-bookmark-delete]').click();
  ok(await dialog.locator('#map-bookmark-empty').isVisible(),'Removing the last bookmark returns to the empty list');
  await dialog.locator('#map-bookmark-undo').click();
  ok(await dialog.locator('[data-bookmark-go]').innerText()==='庭院 · Courtyard','Undo restores the removed name and location');
  await dialog.locator('#map-bookmark-handoff').click();
  await page.locator('#map-project-dialog[open]').waitFor();
  ok(await dialog.isHidden(),'Save Project opens the same Project dialog from the bookmark list');
  await page.keyboard.press('Escape');
  const old=await page.evaluate(async project=>{
    delete project.presentation.bookmarks;
    const prepared=await PortalProject.prepare(project);
    await PortalProject.restore(prepared);
    return PortalMapViews.serialize().length===0;
  },file.project);
  ok(old,'Projects saved before bookmarks were introduced still open');
  ok(!qa.errors.length,'Map navigation and Project round trips finish without browser errors');
  fs.writeFileSync(path.join(qa.out,'map-views-checks.json'),JSON.stringify(qa.checks,null,2));
};
