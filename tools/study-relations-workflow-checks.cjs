/* Run through tools/overnight-browser.cjs with only local fixtures. */
module.exports=async qa=>{
 const {page:p,ok}=qa;
 const screenshot=name=>p.screenshot({path:require('path').join(qa.out,name),timeout:90000});
 await qa.open();
 const ids=await p.evaluate(async()=>{
  const feature=(id,x1,x2)=>{const f=turf.bboxPolygon([x1,38.912,x2,38.9121]);f.properties={name:id,usbf_id:id,height_m:10};return f;};
  const layer=await PortalLayers.addGeoJSON('Relationship inputs',turf.featureCollection([
   feature('inside',-77.0719,-77.0718),feature('partial',-77.0716,-77.0714),
   feature('touch',-77.0715,-77.0713),feature('outside',-77.071,-77.0708)
  ]),{dataRole:'buildings'});
  const mask=feature('West',-77.072,-77.0715);
  const saved=await PortalDataWorkspace.saveArea(PortalGISRange.value(mask,'West',{kind:'box',crs:'EPSG:4326'}),'West');
  const east=feature('East',-77.0711,-77.0707);
  await PortalDataWorkspace.saveArea(PortalGISRange.value(east,'East',{kind:'box',crs:'EPSG:4326'}),'East');
  PortalDataWorkspace.chooseArea(saved.id);
  const zones=await PortalLayers.addGeoJSON('Two zones',turf.featureCollection([mask,east]),{dataRole:'features'});
  PortalLayers.selectLayer(layer.id);
  return {layer:layer.id,zones:zones.id,saved:saved.id};
 });
 const start=async options=>p.evaluate(({id,options})=>PortalAnalysis.open('spatial',{layerId:id,...options}),{id:ids.layer,options});
 const run=async()=>{
  await p.locator('#analysis-run-spatial').click();
  await p.waitForFunction(()=>!PortalAnalysis.busy);
  const result=await p.evaluate(()=>({error:PortalAnalysis.error,rows:PortalAnalysis.result?.analysis.summaries,ids:PortalAnalysis.result?.features.map(f=>f.properties.usbf_id)}));
  if(result.error)throw Error(result.error);return result;
 };
 await start({scope:'all',operation:'filter',reference:'__area__',predicate:'within'});
 ok((await run()).ids.join()==='inside','Within returns complete originals from the input');
 for(const [predicate,expected] of [['partial','partial'],['touches','touch'],['outside','outside'],['area-overlap','inside,partial'],['intersects','inside,partial,touch']]){
  await p.locator('#analysis-predicate').selectOption(predicate);
  ok((await run()).ids.join()===expected,'Analysis filter applies '+predicate);
 }
 await p.locator('#analysis-operation').selectOption('aggregate');await p.locator('#analysis-reference').selectOption(ids.zones);
 const result=await run(),west=result.rows[0];
 ok(result.rows.length===2&&west.matched===3&&west.intersectionAreaM2>0&&west.intersectionAreaM2<west.wholeAreaM2&&result.rows[1].matched===1,'Multiple zones show whole and intersected areas separately');
 await p.locator('#analysis-reference').selectOption('__zones__');
 const combined=await run();
 ok(combined.rows.length===2&&combined.rows.map(r=>r.matched).sort().join()==='1,3'&&await p.evaluate(id=>PortalDataWorkspace.area().id===id,ids.saved),'Summarizing all saved areas leaves the active boundary intact');
 const csv=await qa.download(()=>p.locator('[data-analysis-zone-csv]').click(),'study-area-statistics.csv');
 ok(require('fs').readFileSync(csv,'utf8').includes('"wholeAreaM2","intersectionAreaM2"'),'CSV includes the two distinct measurements');
 await p.locator('#analysis-predicate').selectOption('outside');await p.locator('#analysis-scope').selectOption('area');
 ok(/already intersects|当前输入已经按保存范围筛选/.test(await p.locator('#analysis-operation-note').innerText()),'A saved-area input warns about the restricted outside population');
 await p.locator('[data-analysis-close]').first().click();
 await p.evaluate(()=>PortalGIS.open('select-location',{mode:'all',predicate:'partial'}));
 await p.locator('[data-gis-run]').click();await p.waitForFunction(()=>!PortalGIS.busy);
 ok(await p.evaluate(()=>PortalGISSelection.features().map(f=>f.properties.usbf_id).join()==='partial'),'Select by location keeps original partial features');
 await p.evaluate(()=>{document.querySelector('#gis-processing-dialog').close();PortalI18n.setLocale('zh-CN');});
 await start({scope:'selection',operation:'aggregate',reference:ids.zones,predicate:'partial'});
 const selected=await run();
 ok(selected.rows[0].matched===1&&selected.rows[0].within===0&&selected.rows[1].outside===1,'Selected records constrain the input of every zone');
 ok((await p.locator('[data-analysis-relations]').innerText()).includes('实际落入面积'),'Chinese area and relationship labels render');
 await p.locator('[data-analysis-relations]').scrollIntoViewIfNeeded();await screenshot('relations-analysis.png');
 await p.evaluate(ids=>PortalStudyReports.open('zones',{layerId:ids.layer,zoneLayerId:ids.zones,mode:'all',predicate:'area-overlap'}),ids);
 await p.locator('[data-report-run]').click();await p.waitForFunction(()=>!PortalStudyReports.busy);
 const zoneReport=await p.evaluate(()=>PortalStudyReports.result?.report);
 if(!zoneReport)throw Error(await p.locator('[data-report-status]').innerText());
 ok(zoneReport.rows[0].records===2&&zoneReport.rows[0].touches===1&&zoneReport.rows[1].records===1,'Zone report includes the breakdown and excludes touches from positive area');
 await p.locator('[data-report-mode]').selectOption('selection');await p.locator('[data-report-zones]').selectOption('__zones__');
 await p.locator('[data-report-predicate]').selectOption('partial');
 await p.locator('[data-report-run]').click();await p.waitForFunction(()=>!PortalStudyReports.busy);
 ok(await p.evaluate(()=>PortalStudyReports.result?.report.inputRecords===1&&PortalStudyReports.result.report.rows.length===2&&PortalStudyReports.result.report.rows.some(row=>row.records===1)),'Selected-input report uses one original feature');
 await p.setViewportSize({width:390,height:844});await p.locator('[data-report-result]').scrollIntoViewIfNeeded();
 ok(await p.locator('#study-reports-dialog').evaluate(d=>d.scrollWidth<=d.clientWidth+1),'Mobile reports scroll within their tables');
 await screenshot('relations-zones-mobile.png');
 ok(!qa.errors.length,'Relationship controls raised no page errors');
};
