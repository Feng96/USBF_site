const fs = require('node:fs');
const path = require('node:path');
module.exports = async function (qa) {
  const {page,ok}=qa;
  const asset='**/data/examples/dupont-circle.usbf.json*';
  let downloads=0;
  page.on('request', r=>{if(r.url().includes('/data/examples/'))downloads++;});
  await qa.open('?empty=1#base=blank');
  ok(downloads===0 && await page.evaluate(()=>!PortalLayers.layers.size),'Opening the workspace fetches no example and adds no default building layer');
  const previous=await page.evaluate(async f=>{
    const l=await PortalLayers.addGeoJSON('My unsaved buildings',f,{dataRole:'buildings'});
    portal.map.jumpTo({center:[-84,35.9],zoom:13});
    return {project:PortalProjects.current.id,layer:l.id,center:portal.map.getCenter().toArray()};
  },qa.buildings);
  await page.locator('.toolbar-shortcuts [data-task-guides]').click();
  const guide=page.locator('#task-guides-dialog');
  await page.route(asset,r=>r.fulfill({status:503,body:'Unavailable'}));
  await guide.locator('[data-example-project]').click();
  await guide.getByText('The example file could not be loaded. Try again.').waitFor();
  ok(await page.evaluate(state=>PortalProjects.current.id===state.project&&PortalLayers.layers.has(state.layer),previous),'A failed example download leaves the existing work intact');
  await page.unroute(asset);
  await guide.locator('[data-example-project]').click();
  await page.locator('#project-confirm-dialog [data-project-answer=cancel]').click();
  await page.waitForFunction(()=>document.activeElement.hasAttribute('data-example-project'));
  ok(await guide.isVisible() && await page.evaluate(s=>PortalProjects.current.id===s.project&&PortalLayers.layers.has(s.layer)&&JSON.stringify(portal.map.getCenter().toArray())===JSON.stringify(s.center),previous),'Cancel returns to the launcher with the original Project, layer and camera');
  await guide.locator('[data-example-project]').click();
  await page.locator('#project-confirm-dialog [data-project-answer=save]').click();
  await page.locator('#attribute-table').waitFor();
  await page.waitForFunction(()=>PortalLayers.active?.data.features.length===30);
  const facts=await page.evaluate(()=>{
    const layer=PortalLayers.active,items=layer.data.features,src=layer.data.provenance;
    return {area:PortalDataWorkspace.area()?.cfg.name, project:PortalProjects.current.id,library:PortalProjects.current.revision,
      count:new Set(items.map(f=>f.properties.OBJECTID)).size, credit:layer.cfg.attribution,license:src.licenseUrl,
      ids:src.sourceObjectIds, loaded:items.map(f=>f.properties.OBJECTID), bookmarks:PortalMapViews.serialize()};
  });
  ok(facts.project!==previous.project && facts.library===0,'The example opens as a separate editable Project');
  ok(facts.count===30 && JSON.stringify(facts.ids)===JSON.stringify(facts.loaded),'The table contains all 30 source IDs from the published extract');
  ok(facts.area==='Dupont Circle study area' && facts.bookmarks[0].name==='Dupont Circle','The records open with their fixed study area and named map view');
  ok(facts.credit.includes('District of Columbia') && facts.license==='https://creativecommons.org/licenses/by/4.0/','The source agency and license travel with the data');
  ok(await page.evaluate(async s=>(await PortalProjectStore.get(s.project)).name==='Untitled project',previous),'Save and continue retains the original user Project in the browser library');
  await page.locator('#attribute-table [data-source-row="3"] [data-table-locate]').click();
  ok(await page.evaluate(()=>PortalLayers.focus?.feature?.properties.OBJECTID===PortalLayers.active.data.features[2].properties.OBJECTID),'A table row locates its corresponding real building');
  await page.setViewportSize({width:390,height:844});
  await page.selectOption('#interface-language','zh-CN');
  await qa.screenshot('example-table-mobile-zh.png');
  const stored=await page.evaluate(async()=>{
    const saved=await PortalProjects.save();
    const r=await PortalProjectStore.get(PortalProjects.current.id);
    return {ok:!!saved,file:JSON.parse(r.json),id:r.id};
  });
  ok(stored.ok && stored.file.layers.find(l=>l.name.includes('DC GIS')).data.features.length===30,'Saving the example keeps actual geometries and source fields in the browser Project');
  await page.reload({waitUntil:'domcontentloaded'});
  await page.waitForFunction(()=>window.portal?.ready);
  await page.locator('#workspace-document').click();
  ok(await page.locator('#map-project-dialog').getByRole('button',{name:'打开示例项目'}).isVisible(),'Projects and Start a task expose the same example, including on a Chinese phone');
  await page.evaluate(id=>PortalProjects.openSaved(id),stored.id);
  ok(await page.evaluate(()=>PortalLayers.active?.data.features.length===30 && !!PortalDataWorkspace.area()),'The saved example reopens after a browser reload with its study area and records');
  ok(!qa.errors.length,'The complete example journey finishes without browser errors');
  fs.writeFileSync(path.join(qa.out,'example-checks.json'),JSON.stringify(qa.checks,null,2));
};
