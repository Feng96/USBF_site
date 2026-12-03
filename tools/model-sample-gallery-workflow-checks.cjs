/* Walk every published sample through the catalog and check its exported credits. */
const fs=require('node:fs'),path=require('node:path');
module.exports=async qa=>{
 const p=qa.page,{ok}=qa,seen=[];
 await qa.open('?empty=1&case=research-gallery#base=blank');
 const catalog=await p.evaluate(()=>({models:PortalModels.manifest.models,collections:PortalModels.manifest.collections}));
 const us=catalog.models.filter(m=>m.collection==='us-experiment'),nl=catalog.models.filter(m=>m.collection==='training-reference');
 const index=catalog.collections.find(c=>c.id==='us-experiment');
 await p.locator('#tab-layers').focus();await p.keyboard.press('ArrowRight');await p.getByRole('complementary',{name:'Models',exact:true}).waitFor();
 ok(await p.locator('#sidebar-add-data').isHidden()&&await p.locator('#models-panel [data-workspace-tool=model-import]').isVisible(),'Keyboard navigation to Models exposes its model import action and hides the layer catalog button');
 await p.locator('#interface-language').selectOption('zh-CN');await p.getByRole('complementary',{name:'模型',exact:true}).waitFor();
 await p.evaluate(()=>{PortalSidebar.close();PortalSidebar.open();});await p.getByRole('complementary',{name:'模型',exact:true}).waitFor();
 await p.locator('#tab-models').focus();await p.keyboard.press('ArrowLeft');await p.getByRole('complementary',{name:'图层',exact:true}).waitFor();
 ok(await p.locator('#sidebar-add-data').isVisible()&&!await p.locator('#models-panel [data-workspace-tool=model-import]').isVisible(),'Keyboard navigation back to Layers restores its Add data action');
 await p.locator('#interface-language').selectOption('en');await p.getByRole('complementary',{name:'Layers',exact:true}).waitFor();
 await p.locator('#tab-models').click();await p.getByRole('complementary',{name:'Models',exact:true}).waitFor();
 ok(await p.locator('#sidebar-heading').textContent()==='Models','The sidebar heading and accessible name track Layers or Models through language changes and reopening');
 await p.locator('#research-model-controls summary').click();await p.locator('#model-view-map').click();
 await p.waitForFunction(()=>PortalModels.enabled&&PortalModels.renderCount>0);
 await p.locator('#close-model-view').click();
 ok(await p.evaluate(()=>!PortalModels.enabled&&document.querySelector('#model-map-caption').hidden),'Closing the sample hides its geometry and map caption');
 await p.locator('#model-view-map').click();await p.waitForFunction(()=>PortalModels.enabled&&!document.querySelector('#model-map-caption').hidden);
 ok(await p.locator('#model-map-name').textContent().then(t=>t.includes(us[0].label)),'View on map restores the closed sample and identifies it in the map caption');
 await p.locator('#model-visible').uncheck();await p.locator('#model-view-map').click();
 ok(await p.locator('#model-visible').isChecked(),'View on map also restores a sample hidden with its visibility control');
 let release,entered;
 const held=new Promise(resolve=>{release=resolve;}),start=new Promise(resolve=>{entered=resolve;});
 await p.route('**/data/models/'+nl[0].file,async route=>{entered();await held;await route.fulfill({status:503,body:'retry'});},{times:1});
 await p.locator('#model-collection').selectOption('training-reference');await start;
 const during=await p.evaluate(()=>PortalModels.exportPackage().metadata);
 ok(during.id===us[0].id&&during.collection===index.id&&during.attribution===index.attribution&&during.sourceUrl===index.url,'The current U.S. model retains its own attribution while a different collection is loading');
 release();await p.waitForFunction(()=>document.querySelector('#model-message').classList.contains('error'));
 ok(await p.locator('#model-building').inputValue()===us[0].id&&await p.locator('#model-collection').inputValue()===index.id&&await p.evaluate(()=>PortalModels.current.id)===us[0].id,'A failed sample switch restores matching catalog controls, geometry and credits');
 for(const collection of catalog.collections){
  const rows=catalog.models.filter(m=>m.collection===collection.id);if(!rows.length)continue;
  if(await p.locator('#model-collection').inputValue()!==collection.id)await p.locator('#model-collection').selectOption(collection.id);
  for(const row of rows){
   await p.locator('#model-building').selectOption(row.id);await p.waitForFunction(id=>PortalModels.current?.id===id,row.id);
   const ids=await p.locator('#model-method option').evaluateAll(options=>options.map(o=>o.value));
   for(const id of ids){
    await p.locator('#model-method').selectOption(id);
    const result=await p.evaluate(()=>{
     const c=PortalModels.current,m=PortalModels.method,g=c.methods[m],meta=PortalModels.exportPackage().metadata;
     return {id:c.id,method:m,triangles:PortalModels.triangles,expected:g.positions.length/9,packageTriangles:meta.triangles,source:meta.sourceUrl,attribution:meta.attribution,collection:meta.collection,split:c.provenance.split,creditVisible:document.querySelector('.model-credit')?.textContent};
    });
    if(result.id!==row.id||result.method!==id||!result.triangles||result.triangles!==result.expected||result.triangles!==result.packageTriangles||result.collection!==collection.id||result.source!==collection.url||result.attribution!==collection.attribution||result.creditVisible!==collection.attribution)throw Error('Mismatched sample geometry or provenance for '+row.id+' / '+id);
    seen.push(result);
   }
  }
 }
 ok(us.length>0&&us.every(row=>['initial','paper','ours'].every(method=>seen.some(o=>o.id===row.id&&o.method===method))),'All '+us.length+' U.S. research buildings show and export all three reconstruction methods with their own attribution');
 ok(nl.length>0&&nl.every(row=>seen.some(o=>o.id===row.id&&o.method==='reference'&&o.split==='train')),'All '+nl.length+' Dutch training references show and export their source geometry, credits and training role');
 const exported=await qa.download(()=>p.locator('#download-model-package').click(),'research-sample-with-location.zip');
 ok(fs.readFileSync(exported).subarray(0,4).equals(Buffer.from([0x50,0x4b,0x03,0x04])),'The current sample downloads as an actual model and location ZIP');
 await p.setViewportSize({width:390,height:844});await p.evaluate(()=>PortalSidebar.open('models'));await p.locator('#model-view-map').click();
 await p.waitForFunction(()=>document.querySelector('#sidebar').getBoundingClientRect().right<=1);
 ok(await p.evaluate(()=>!PortalSidebar.isOpen&&document.documentElement.scrollWidth===innerWidth&&PortalModels.enabled),'On a phone, View on map presents the selected sample on the full-width map');
 await qa.screenshot('research-sample-mobile.png');
 await qa.open('?empty=1&case=mobile-model-retry#base=blank');await p.evaluate(()=>PortalSidebar.open('models'));await p.locator('#research-model-controls summary').click();
 ok(await p.locator('#sidebar-add-data').isHidden()&&await p.locator('#models-panel [data-workspace-tool=model-import]').isVisible(),'The phone Models tab provides the same model import action');
 await p.route('**/data/models/'+us[0].file,route=>route.fulfill({status:503,body:'retry'}),{times:1});
 await p.locator('#model-view-map').click();await p.waitForFunction(()=>document.querySelector('#model-message').classList.contains('error'));
 ok(await p.evaluate(()=>PortalSidebar.isOpen&&document.querySelector('#sidebar').getBoundingClientRect().right>100&&document.querySelector('#model-message').checkVisibility()),'A failed model request on a phone keeps the feedback and retry button visible');
 await p.locator('#model-view-map').click();await p.waitForFunction(()=>PortalModels.enabled&&document.querySelector('#sidebar').getBoundingClientRect().right<=1);
 ok(await p.evaluate(id=>PortalModels.current.id===id,us[0].id),'Retrying successfully on a phone then reveals the actual sample');
 ok(!qa.errors.length,'All sample catalog switches, methods and exports complete without uncaught browser errors');
 fs.writeFileSync(path.join(qa.out,'research-sample-gallery.json'),JSON.stringify({checks:qa.checks,samples:seen.map(({id,method,triangles,collection,split})=>({id,method,triangles,collection,split}))},null,2));
};
