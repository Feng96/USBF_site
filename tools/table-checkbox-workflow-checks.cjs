/* Select original source rows with real touch events, including duplicate IDs and pinned inputs. */
const fs=require('node:fs'),path=require('node:path');
module.exports=async qa=>{
 const {ok}=qa,out=qa.out;
 const context=await qa.browser.newContext({viewport:{width:390,height:844},isMobile:true,hasTouch:true,deviceScaleFactor:1});
 const p=await context.newPage(),errors=[];
 p.setDefaultTimeout(15000);p.on('pageerror',error=>errors.push(error.message));
 await p.route('**/*',route=>route.request().url().startsWith(qa.base)?route.continue():route.abort());
 try{
  await p.goto(qa.base+'?empty=1#base=blank');
  await p.waitForFunction(()=>window.portal?.ready&&window.PortalGISSelection&&window.PortalInventory);
  const layerId=await p.evaluate(async()=>{
   const features=Array.from({length:120},(_,i)=>({type:'Feature',id:'same-id',properties:{source_row:i+1,label:'Item '+(i+1),unique_value:'filter_'+String(i+1).padStart(3,'0')},geometry:{type:'Point',coordinates:[-77+(i<2?0:i)*.00001,38.9]}}));
   const l=await PortalLayers.addGeoJSON('Original field records',{type:'FeatureCollection',features});
   PortalInventory.openTable(l.id,{scope:'loaded'});return l.id;
  });
  const panel=p.locator('#attribute-table'),menu=panel.locator('#table-selection-actions'),toggle=menu.locator('[data-table-check-mode]');
  const row=n=>panel.locator('[data-source-row="'+n+'"]'),box=n=>row(n).locator('[data-table-check]'),field=n=>row(n).locator('[data-column-id="field:source_row"]');
  const selected=()=>p.evaluate(id=>PortalGISSelection.features(PortalLayers.layers.get(id)).map(f=>f.properties.source_row).sort((a,b)=>a-b),layerId);
  const expectIds=async(ids,label)=>ok(JSON.stringify(await selected())===JSON.stringify(ids),label);
  const counter=async n=>p.waitForFunction(count=>document.querySelector('[data-table-selection-count]').textContent===String(count),n);
  await field(1).tap();await field(2).tap();
  await expectIds([2],'Ordinary row taps retain the default single-record interaction');
  await row(3).locator('[data-table-locate]').tap();
  await expectIds([2],'Locate moves map focus independently of selected rows');
  await p.evaluate(id=>PortalGISSelection.clear(PortalLayers.layers.get(id)),layerId);
  await counter(0);
  await p.locator('#interface-language').selectOption('zh-CN');
  await menu.locator('summary').tap();
  ok(await toggle.innerText()==='逐条勾选记录'&&await menu.locator('[data-table-selection-action="selected-new"]').isDisabled(),'An empty analysis selection offers the localized checkbox option and holds data actions until needed');
  await toggle.tap();
  ok(await box(1).evaluate(el=>el===document.activeElement&&el.closest('label').getBoundingClientRect().height>=44),'Enabling the mode focuses the first checkbox and gives it a touch-sized target');
  await p.evaluate(()=>{
   window.__checkboxSchemaWrites=0;window.__checkboxFirstRow=document.querySelector('[data-source-row="1"]');
   window.__checkboxSchemaObserver=new MutationObserver(records=>{window.__checkboxSchemaWrites+=records.length;});
   window.__checkboxSchemaObserver.observe(document.querySelector('#analysis-numeric-field'),{childList:true});
  });
  await box(1).tap();await box(2).tap();await counter(2);
  const reused=await p.evaluate(()=>{
   const untouched=window.__checkboxSchemaWrites===0&&window.__checkboxFirstRow===document.querySelector('[data-source-row="1"]');
   window.__checkboxSchemaObserver.disconnect();return untouched;
  });
  ok(reused,'Checking original records preserves existing table rows and skips rebuilding an unopened statistics panel');
  await expectIds([1,2],'Two separately tapped records with identical source IDs and geometry remain distinct');
  ok(await box(1).isChecked()&&await box(2).isChecked()&&await p.evaluate(()=>portal.map.getSource('gis-bulk-selection')._data.features.length===2),'Checkboxes and the map highlight the same original features');
  await panel.locator('#table-next').tap();
  await box(55).focus();await p.keyboard.press('Space');await counter(3);
  ok(await box(55).evaluate(el=>el===document.activeElement&&el.checked),'Space toggles the focused record on a later page and retains keyboard focus');
  await panel.locator('#table-search').fill('filter_109');await box(109).tap();await counter(4);
  await panel.locator('#table-search').fill('');
  await panel.locator('#table-sort').selectOption('field:source_row');
  await panel.locator('#table-sort-direction').tap();
  await panel.locator('#selected-only').check();
  await expectIds([1,2,55,109],'Sorting and searching retain exact selected rows from multiple pages');
  ok(await panel.locator('[data-table-record]').count()===4&&await panel.locator('[data-table-check]:checked').count()===4,'Selected only shows precisely the four chosen records after sorting');
  await box(55).tap();await counter(3);
  await expectIds([1,2,109],'Unchecking a filtered record removes only the intended source row');
  await p.screenshot({path:path.join(out,'phone-checkboxes.png'),animations:'disabled'});
  await panel.locator('#selected-only').uncheck();
  await p.evaluate(async id=>{
   const l=PortalLayers.layers.get(id),rows=[l.data.features[1],l.data.features[54],l.data.features[119]];
   PortalInventory.openTable(id,{scope:'loaded',records:rows,contract:PortalDataWorkspace.inputContract(l,'selection',rows)});
   await PortalLayers.addGeoJSON('Second layer',{type:'FeatureCollection',features:[{type:'Feature',properties:{source_row:800},geometry:{type:'Point',coordinates:[-78,39]}}]});
  },layerId);
  await counter(1);await box(120).tap();await counter(2);
  await expectIds([1,2,109,120],'A pinned table edits its own original rows even with a different active layer');
  ok(await p.evaluate(()=>PortalLayers.active.cfg.name==='Second layer'&&PortalGISSelection.count(PortalLayers.active)===0),'Checking a pinned row preserves the active map layer and its independent selection');
  await menu.locator('summary').tap();
  ok(await toggle.getAttribute('aria-pressed')==='true'&&await menu.locator('[data-table-selection-action="selected-new"]').isEnabled(),'The same selection menu shows its active mode and enables the normal GIS handoff');
  await toggle.tap();
  ok(await panel.locator('[data-table-check]').count()===0&&await menu.locator('summary').evaluate(el=>el===document.activeElement),'Switching the mode off removes checkboxes and returns focus to the menu');
  const offscreen=await p.evaluate(async id=>{
   PortalInventory.openTable(id,{scope:'loaded'});
   const l=await PortalLayers.addGeoJSON('Away from the current view',{type:'FeatureCollection',features:[{type:'Feature',properties:{source_row:400},geometry:{type:'Point',coordinates:[-121,45]}}]});return l.id;
  },layerId);
  await p.waitForFunction(id=>PortalInventory.tableContext.layerId===id&&document.querySelector('#table-layer-name').textContent==='Away from the current view',offscreen);
  ok(await panel.locator('#table-scope').inputValue()==='loaded'&&await panel.locator('[data-table-record]').count()===1,'An already-open table follows a new original layer with all loaded records, including its offscreen geometry');
  await panel.locator('#table-scope').selectOption('view');
  await p.evaluate(id=>PortalLayers.selectLayer(id),layerId);await p.waitForFunction(()=>document.querySelector('#table-layer-name').textContent==='Original field records');
  await p.evaluate(id=>PortalLayers.selectLayer(id),offscreen);await p.waitForFunction(()=>document.querySelector('#table-layer-name').textContent==='Away from the current view');
  ok(await panel.locator('#table-scope').inputValue()==='view','Returning to the layer preserves its explicitly chosen current-view scope');
  await p.evaluate(async()=>{
   const data={type:'FeatureCollection',features:[{type:'Feature',geometry:{type:'Point',coordinates:[-77,38.9]},properties:{source_row:900}}],provenance:{geometryQuality:'bounded-native-preview',spatialEligible:false}};
   const l=await PortalLayers.addGeoJSON('Display preview',data);PortalInventory.openTable(l.id,{scope:'view'});
  });
  ok(await panel.getAttribute('data-table-purpose')==='bounded'&&!(await menu.isVisible())&&await panel.locator('[data-table-check]').count()===0,'Display-only preview rows never offer original-record checkboxes');
  ok(!errors.length,'The touch, keyboard, and pinned-input journey produces no browser errors');
  fs.writeFileSync(path.join(out,'checkbox-results.json'),JSON.stringify({checks:qa.checks,errors},null,2));
 }catch(error){await p.screenshot({path:path.join(out,'phone-checkbox-failure.png'),animations:'disabled'}).catch(()=>{});throw error;}
 finally{await context.close();}
};
