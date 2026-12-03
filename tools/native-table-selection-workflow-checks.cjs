/* Exercise an actual full-result query with an earlier page held in flight. */
const fs=require('node:fs'),path=require('node:path');
module.exports=async qa=>{
 const p=qa.page,n=qa.nativeCharts,{ok}=qa;
 await p.route(n.endpoint+'/**',route=>route.continue());
 await qa.open('?empty=1#base=blank');
 await p.setViewportSize({width:390,height:844});
 await p.evaluate(receipt=>PortalNativeEngine.status().paired?PortalNativeEngine.refresh():PortalNativeEngine.pair(receipt.code,receipt.endpoint),n);
 const layerId=await p.evaluate(async receipt=>{
  const job=receipt.job,preview=await PortalNativeEngine.preview(job.id,1);
  const layer=await PortalLayers.addGeoJSON('Native checkbox test',preview,{dataRole:'buildings',nativeSource:{version:1,workspaceId:receipt.workspaceId,jobId:job.id,path:job.result.path,sha256:job.result.sha256,recordCount:job.result.rows,format:'GeoParquet'}},{restore:true});
  await PortalNativeResults.attach(layer);await PortalTasks.openNativeTable(layer);return layer.id;
 },n);
 const panel=p.locator('#native-result-table'),check=i=>panel.locator('[data-native-select-row="'+i+'"]');
 const count=c=>p.waitForFunction(expected=>document.querySelector('[data-native-selected-count]')?.textContent.startsWith(expected+' '),c);
 const ready=()=>p.waitForFunction(()=>document.querySelector('[data-native-table-body]')?.getAttribute('aria-busy')==='false');
 const requests=[],holdRequest=n.endpoint+'/**/query';
 let releaseOld=null,holdNext=false;
 await p.route(holdRequest,async route=>{
  requests.push(route.request().postDataJSON());
  if(holdNext){holdNext=false;await new Promise(resolve=>{releaseOld=resolve;});}
  await route.continue();
 });
 try{
  await ready();await check(0).focus();await p.keyboard.press('Space');await count(1);await ready();
  ok(await check(0).evaluate(el=>el===document.activeElement&&el.checked),'Selecting a complete local row with the keyboard preserves focus after querying the engine');
  await panel.locator('[data-native-table-next]').click();await ready();
  ok((await panel.locator('[data-native-table-summary]').innerText()).includes('101–200'),'The next complete native page is visible beyond the one-record map preview');
  holdNext=true;
  const held=p.waitForRequest(r=>r.url().startsWith(n.endpoint)&&r.url().endsWith('/query'));
  await check(9).check();await held;await count(2);
  ok(await panel.locator('[data-native-table-body]').getAttribute('aria-busy')==='true'&&await panel.locator('.native-query-form button[type=submit]').isDisabled(),'Schema-dependent commands wait for the outstanding native page request');
  await panel.locator('[data-native-selected-only]').check();
  await p.waitForFunction(()=>PortalTasks.tableContext.selectedOnly&&PortalTasks.tableContext.shown===2);
  await ready();
  const ids=await panel.locator('[data-native-record-id]').evaluateAll(rows=>rows.map(tr=>tr.dataset.nativeRecordId)),expected=[n.job.id+':0',n.job.id+':109'];
  ok(JSON.stringify(ids)===JSON.stringify(expected)&&await panel.locator('[data-native-select-row]:checked').count()===2,'A filter clicked during the pending page query immediately returns the two chosen engine identities');
  ok(await panel.locator('[data-native-selected-only]').evaluate(el=>el===document.activeElement),'The selected-only control keeps keyboard focus after the filtered page arrives');
  const response=p.waitForResponse(r=>r.url().startsWith(n.endpoint)&&r.url().endsWith('/query'));
  releaseOld();releaseOld=null;await (await response).finished();
  await p.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));
  await p.waitForFunction(()=>document.querySelectorAll('[data-native-select-row]:checked').length===2);
  ok(await p.evaluate(id=>PortalTasks.tableContext.offset===0&&PortalTasks.tableContext.total===2&&PortalTasks.tableContext.selectedOnly&&PortalNativeResults.count(PortalLayers.layers.get(id))===2,layerId),'The stale second page leaves the two-record selected-only table and map selection intact');
  await check(0).focus();await p.keyboard.press('Space');await count(1);await ready();
  ok(await check(0).evaluate(el=>el===document.activeElement&&el.checked)&&await panel.locator('[data-native-record-id]').getAttribute('data-native-record-id')===n.job.id+':109','Removing the focused filtered record moves focus to the remaining exact row');
  ok(requests.some(q=>q.selectionId)&&!qa.errors.length,'The browser sent a selected-record SQL query and the journey produced no browser errors');
  fs.writeFileSync(path.join(qa.out,'native-checkbox.json'),JSON.stringify({checks:qa.checks.slice(-8),ids,rows:n.job.result.rows},null,2));
 }finally{if(releaseOld)releaseOld();await p.unroute(holdRequest);await panel.locator('[data-native-table-close]').click().catch(()=>{});}
};
