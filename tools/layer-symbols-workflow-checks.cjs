/* Exercise only the public row controls and verify the resulting MapLibre paint. */
'use strict';
module.exports=async qa=>{
  const {page,ok}=qa;
  await qa.open('?empty=1#base=blank');
  const panel=page.locator('#layer-symbols');
  const button=id=>page.locator('[data-layer-symbols="'+id+'"]');
  const field=name=>panel.locator('[data-symbol="'+name+'"]');
  const input=async(name,value)=>field(name).evaluate((node,v)=>{
    node.value=v;node.dispatchEvent(new Event('input',{bubbles:true}));
  },String(value));
  const apply=()=>panel.locator('.symbols-apply').click();
  const mapPaint=(id,type,key)=>page.evaluate(([id,type,key])=>portal.map.getPaintProperty(id+'-'+type,type+'-'+key),[id,type,key]);
  const {id,first}=await page.evaluate(async buildings=>{
    portal.map.jumpTo({center:[-77.07125,38.91215],zoom:17});
    const l=await PortalLayers.addGeoJSON('Knox building',buildings,{color:'#4e83b5'});
    PortalGISSelection.set(l,[l.data.features[0]],'replace');
    window.originalBuildings=l.data;
    return {id:l.id,first:PortalAtlas.current().id};
  },qa.buildings);
  const original=await mapPaint(id,'line','width');
  await button(id).click();
  ok(await panel.isVisible()&&await field('fill').isVisible()&&!await field('radius').count(),'The row sample opens the polygon controls without point options');
  await input('width',4);
  await input('outline','#7c2458');
  await page.waitForFunction(id=>portal.map.getPaintProperty(id+'-line','line-width')===4,id);
  ok(await page.evaluate(id=>!PortalLayers.layers.get(id).symbology,id),'Live preview keeps the saved style untouched');
  await page.keyboard.press('Escape');
  await panel.waitFor({state:'hidden'});
  ok(await mapPaint(id,'line','width')===original,'Escape restores the last applied paint');
  await button(id).click();
  await panel.locator('[data-symbol-color="#d67a29"]').click();
  await input('opacity',80);
  await input('fill',25);
  await field('hollow').check();
  await page.waitForFunction(id=>portal.map.getPaintProperty(id+'-fill','fill-opacity')===0,id);
  await field('hollow').uncheck();
  ok(await field('fill').inputValue()==='25','Outline only preserves the previous fill when turned off');
  await input('outline','#1b2751');
  await input('width',3.5);
  await panel.locator('[data-symbol-dash=dash]').click();
  await page.waitForFunction(id=>portal.map.getPaintProperty(id+'-line','line-dasharray')?.[0]===4,id);
  await page.evaluate(()=>new Promise(resolve=>{portal.map.once('idle',()=>resolve());portal.map.triggerRepaint();}));
  await qa.screenshot('symbols-desktop.png');
  await apply();
  ok(await mapPaint(id,'fill','color')==='#d67a29'&&await mapPaint(id,'fill','opacity')===.2&&
     await mapPaint(id,'line','color')==='#1b2751'&&await mapPaint(id,'line','width')===3.5&&
     (await mapPaint(id,'line','dasharray')).join()==='4,2','Fill and outline have independent opacity, color, width and dash settings');
  ok(await page.evaluate(id=>{
    const l=PortalLayers.layers.get(id);
    return l.data===originalBuildings&&PortalGISSelection.count(l)===1&&portal.map.getZoom()===17;
  },id),'Editing leaves source records, selection and zoom unchanged');
  const toggle=page.locator('[data-added-toggle="'+id+'"]');
  await toggle.uncheck();
  await button(id).click();
  ok(await panel.locator('.symbols-note').isVisible()&&await page.evaluate(id=>!PortalLayers.layers.get(id).visible,id),
    'Opening a hidden layer explains its state and leaves it hidden');
  await panel.locator('.symbols-cancel').click();
  await toggle.check();
  const next=await page.evaluate(async id=>(await PortalAtlas.create({kind:'layout',layer:id})).id,id);
  await button(id).click();
  await panel.locator('.symbols-reset').click();
  await apply();
  ok(await mapPaint(id,'line','width')===original&&await mapPaint(id,'line','dasharray')==null,'Reset on a second map clears custom line paint');
  await button(id).click();
  await field('mode').selectOption({label:'height_m'});
  await panel.locator('[data-symbol-ramp=Blues]').click();
  await apply();
  ok(await page.evaluate(id=>{
    const l=PortalLayers.layers.get(id);
    return l.colorMode==='metric'&&l.colorField==='height_m'&&PortalLegend.forLayer(l).stops[0].color==='#eff3ff'&&
      JSON.stringify(portal.map.getPaintProperty(id+'-fill','fill-color')).includes('#08519c');
  },id),'Numeric ramps agree with the map and legend');
  for(let n=0;n<3;n++){
    await page.evaluate(id=>PortalAtlas.switchTo(id),first);
    if(await mapPaint(id,'line','width')!==3.5)throw Error('Lost outline width');
    await page.evaluate(id=>PortalAtlas.switchTo(id),next);
    if(await mapPaint(id,'line','width')!==original)throw Error('Style crossed maps');
  }
  ok(true,'Repeated switching preserves independent symbology');
  await button(id).click();await input('width',10);
  await page.waitForFunction(id=>portal.map.getPaintProperty(id+'-line','line-width')===10,id);
  await page.evaluate(id=>PortalAtlas.switchTo(id),first);
  ok(!await panel.isVisible()&&await mapPaint(id,'line','width')===3.5,'A map switch discards unfinished preview changes');
  await page.evaluate(id=>PortalAtlas.switchTo(id),next);
  ok(await mapPaint(id,'line','width')===original,'The unsaved preview never changes the stored style');
  const project=await page.evaluate(async()=>(await PortalProject.collect('Styled maps')).project);
  ok(await page.evaluate(project=>{
    project.presentation.atlas.maps[0].layers[0].style.symbology.width=10000;
    try{PortalProjectCore.validate(project);return false;}catch(e){return /invalid display/.test(e.message);}
  },project),'Invalid symbol parameters cannot enter a saved map');
  const reopened=await page.evaluate(async project=>{
    await PortalProject.restore(await PortalProject.prepare(project));
    const atlas=PortalAtlas.maps();
    await PortalAtlas.switchTo(atlas[0].id);
    return PortalLayers.active.id;
  },project);
  ok(await mapPaint(reopened,'line','width')===3.5&&await mapPaint(reopened,'fill','opacity')===.2,'Reopening a Project restores the original map paint');
  const add=geometry=>page.evaluate(async geometry=>(await PortalLayers.addGeoJSON(geometry.type,{
    type:'FeatureCollection',features:[{type:'Feature',geometry,properties:{}}]})).id,geometry);
  const point=await add({type:'Point',coordinates:[-77.07,38.91]});
  await button(point).click();
  ok(!await field('fill').count()&&!await field('width').count(),'Point layers expose point controls only');
  await input('radius',9);
  await input('ring',2);
  await input('ringColor','#310092');
  await apply();
  ok(await mapPaint(point,'circle','radius')===9&&await mapPaint(point,'circle','stroke-width')===2&&
     await mapPaint(point,'circle','stroke-color')==='#310092','Point size and ring settings reach the renderer');
  const line=await add({type:'LineString',coordinates:[[-77.07,38.91],[-77.08,38.92]]});
  await button(line).click();
  await input('width',4);
  await panel.locator('[data-symbol-dash=dot]').click();
  await apply();
  ok(await mapPaint(line,'line','width')===4&&(await mapPaint(line,'line','dasharray')).join()==='1,2','Line width and pattern reach the renderer');
  const raster=await page.evaluate(async()=>(await PortalLayers.add(PortalLayers.catalog.find(c=>c.id==='usgs-imagery'))).id);
  await button(raster).click();
  ok(!await field('fill').count()&&!await field('color').count(),'Imagery hides vector options');
  await input('contrast',40);await input('saturation',-100);await apply();
  ok(await mapPaint(raster,'raster','contrast')===.4&&await mapPaint(raster,'raster','saturation')===-1,'Imagery adjustments affect only the raster paint');
  ok(await page.evaluate(id=>{
    const l=PortalLayers.layers.get(id);
    const style=PortalSymbols.paint({...l,syncNativeStyle:()=>{}},'line');
    const color=style['line-color'],width=style['line-width'];
    return color[0]==='case'&&color[2]==='#8b3db8'&&color[3]===l.symbology.outline&&
      width[2]>width[3]&&width[3]===l.symbology.width;
  },reopened),'Native selection highlights remain distinct from the chosen symbol');
  await page.setViewportSize({width:390,height:844});
  await page.evaluate(()=>{PortalI18n.setLocale('zh-CN');PortalSidebar.open('layers');});
  await button(reopened).click();
  ok(await panel.evaluate(node=>node.scrollWidth<=node.clientWidth+1&&node.getBoundingClientRect().bottom<=innerHeight+1)&&
     (await panel.innerText()).includes('符号样式')&&(await panel.innerText()).includes('Knox building'),'The phone editor fits in Chinese and keeps the original data name');
  await qa.screenshot('symbols-phone.png');
  await panel.locator('.symbols-cancel').click();
  ok(!qa.errors.length,'No uncaught browser errors');
};
