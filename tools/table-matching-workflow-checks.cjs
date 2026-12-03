/* A table search can select original records across pages without broadening its input. */
const fs=require('node:fs'),path=require('node:path');
module.exports=async qa=>{
 const context=await qa.browser.newContext({viewport:{width:390,height:844},isMobile:true,hasTouch:true,deviceScaleFactor:1});
 const p=await context.newPage(),errors=[],{ok}=qa;p.setDefaultTimeout(30000);p.on('pageerror',e=>errors.push(e.message));
 try{
  await p.route('**/*',route=>route.request().url().startsWith(qa.base)?route.continue():route.abort());await p.goto(qa.base+'#base=blank');await p.waitForFunction(()=>window.portal?.ready&&window.PortalInventory);
  const l=await p.evaluate(async()=>{
   const features=Array.from({length:138},(_,i)=>({type:'Feature',id:'provider-id',properties:{seq:i+1,category:i%3?'Cold store':'Residence',zone:i%2?'Sector-West':'Sector-East'},geometry:{type:'Point',coordinates:[-77.04,38.9]}}));
   const l=await PortalLayers.addGeoJSON('Building classification',{type:'FeatureCollection',features});PortalInventory.openTable(l.id,{scope:'loaded'});return l.id;
  });
  const panel=p.locator('#attribute-table'),menu=panel.locator('#table-selection-actions'),summary=menu.locator('summary'),note=menu.locator('#table-match-scope'),replace=menu.locator('[data-table-match=replace]'),add=menu.locator('[data-table-match=add]'),search=panel.locator('#table-search');
  const open=async()=>{if(!await menu.evaluate(el=>el.open))await summary.tap();};
  const close=async()=>{if(await menu.evaluate(el=>el.open))await summary.tap();};
  const ids=()=>p.evaluate(id=>PortalGISSelection.features(PortalLayers.layers.get(id)).map(f=>f.properties.seq).sort((a,b)=>a-b),l);
  const series=Array.from({length:138},(_,i)=>i+1),cold=series.filter(n=>(n-1)%3!==0),east=series.filter(n=>n%2===1);
  await search.fill('cold store');await panel.locator('#table-next').tap();await open();
  ok(await note.innerText()==='92 matching records · All loaded records'&&await replace.innerText()==='Select all matching records'&&await add.isHidden(),'The action previews all 92 matches across both pages and their input before selection');
  ok(await menu.locator('.table-selection-menu').evaluate(el=>{const r=el.getBoundingClientRect();return r.left>=0&&r.right<=innerWidth&&r.top>=0&&r.bottom<=innerHeight;}),'The complete selection menu fits a 390 px touchscreen');
  await replace.tap();ok(JSON.stringify(await ids())===JSON.stringify(cold)&&await p.evaluate(()=>portal.map.getSource('gis-bulk-selection')._data.features.length===92),'Selecting on page two highlights all 92 distinct original records, including duplicate IDs and geometry');
  ok(await summary.evaluate(el=>el===document.activeElement),'Completing the action returns keyboard focus to Selection');
  await search.fill('sector-east');await open();ok(await replace.innerText()==='Replace layer selection with matches'&&await add.innerText()==='Add matches to selection','A prior selection exposes distinct replace and add actions');await add.tap();
  const union=[...new Set([...cold,...east])].sort((a,b)=>a-b);ok(JSON.stringify(await ids())===JSON.stringify(union),'Adding matching records takes the union without double-counting shared matches');
  await open();await replace.focus();await p.keyboard.press('Enter');ok(JSON.stringify(await ids())===JSON.stringify(east),'Keyboard replacement keeps only the current search matches');
  await search.fill('No records here');await open();ok(await replace.isDisabled()&&await add.isDisabled()&&(await note.innerText()).startsWith('0 ')&&JSON.stringify(await ids())===JSON.stringify(east),'A search with no matches cannot clear or alter an existing selection');await close();
  await p.locator('#interface-language').selectOption('zh-CN');await search.fill('');await p.evaluate(async id=>{
   const l=PortalLayers.layers.get(id),f=l.data.features,fixed=f.slice(0,4);PortalGISSelection.set(l,[f[1],f[2],f[5]],'replace');
   PortalInventory.openTable(id,{scope:'loaded',records:fixed,contract:PortalDataWorkspace.inputContract(l,'selection',fixed)});
   await PortalLayers.addGeoJSON('Another source',{type:'FeatureCollection',features:[{type:'Feature',properties:{seq:1},geometry:{type:'Point',coordinates:[-120,42]}}]});
  },l);
  await search.fill('residence');await open();ok(await note.innerText()==='2 匹配记录 · 固定的属性表输入'&&await replace.innerText()==='只替换此表范围内的选择','The Chinese menu names the fixed input, matching count and limited replacement scope');
  await p.screenshot({path:path.join(qa.out,'table-matches-chinese-phone.png'),animations:'disabled'});await replace.tap();
  ok(JSON.stringify(await ids())===JSON.stringify([1,4,6])&&await p.evaluate(()=>PortalLayers.active.cfg.name==='Another source'&&PortalGISSelection.count(PortalLayers.active)===0),'Replacing a fixed table input preserves outside records, and leaves a different active layer untouched');
  await p.evaluate(id=>{PortalInventory.openTable(id,{scope:'loaded'});},l);await search.fill('');await panel.locator('#selected-only').check();await open();
  ok((await note.innerText()).includes('仅选中项')&&(await note.innerText()).startsWith('3 ')&&await replace.isEnabled(),'Selected only is explicitly included in the matching scope');await close();await panel.locator('#selected-only').uncheck();
  const limitId=await p.evaluate(async()=>{
   const features=Array.from({length:20001},(_,i)=>({type:'Feature',id:'shared',properties:{seq:i+1,kind:i<2?'Needle':'Bulk'},geometry:{type:'Point',coordinates:[-77.04+(i%145)*.00001,38.90+Math.floor(i/145)*.00001]}}));
   const l=await PortalLayers.addGeoJSON('Selection limit records',{type:'FeatureCollection',features});portal.map.jumpTo({center:[-77.0393,38.9007],zoom:14});PortalInventory.openTable(l.id,{scope:'loaded'});return l.id;
  });
  await search.fill('');await open();ok(await replace.isDisabled()&&(await note.innerText()).includes('20,001')&&(await menu.locator('#table-match-limit').innerText()).includes('20,000')&&await p.evaluate(id=>PortalGISSelection.count(PortalLayers.layers.get(id))===0,limitId),'A 20,001-row match explains the 20,000 selection limit and never partially selects');await close();
  await p.evaluate(id=>{const layer=PortalLayers.layers.get(id);PortalGISSelection.set(layer,layer.data.features.slice(2),'replace');},limitId);await search.fill('Needle');await open();
  ok(await replace.isEnabled()&&await add.isDisabled()&&await menu.locator('#table-match-limit').isVisible(),'Only the union is disabled when adding two matches would overflow a 19,999-record prior selection');await replace.tap();
  ok(await p.evaluate(id=>PortalGISSelection.count(PortalLayers.layers.get(id))===2,limitId),'The legal two-row replacement remains available at the selection boundary');
  await search.fill('');await panel.locator('#table-scope').selectOption('view');await p.waitForFunction(()=>PortalInventory.tableContext.shown===20000,null,{timeout:55000});await open();
  ok((await note.innerText()).includes('当前地图视图')&&(await note.innerText()).includes('限表中前 20,000 条记录')&&await replace.isEnabled(),'A real rendered map view shows its 20,000-row table limit before selecting across pages');await close();
  await p.evaluate(async()=>{const layer=await PortalLayers.addGeoJSON('Map preview',{type:'FeatureCollection',features:[{type:'Feature',properties:{seq:5},geometry:{type:'Point',coordinates:[-77.0393,38.9007]}}],provenance:{geometryQuality:'bounded-native-preview',spatialEligible:false}});PortalInventory.openTable(layer.id,{scope:'view'});});
  ok(await menu.isHidden()&&await replace.isHidden(),'A display-only preview never offers selection of original records');ok(!errors.length,'All match, scope, and limit operations finish without browser errors');
  fs.writeFileSync(path.join(qa.out,'table-matches.json'),JSON.stringify({checks:qa.checks,errors},null,2));
 }catch(error){const diagnostic=await p.evaluate(()=>({errors:[],menu:document.querySelector('#table-selection-actions')?.outerHTML,context:window.PortalInventory?.tableContext,filtered:window.PortalInventory?.filtered?.length})).catch(()=>null);fs.writeFileSync(path.join(qa.out,'match-failure.json'),JSON.stringify({diagnostic,errors,error:String(error)},null,2));await p.screenshot({path:path.join(qa.out,'match-failure.png'),animations:'disabled'}).catch(()=>{});throw error;}finally{await context.close();}
};
