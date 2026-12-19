/* Real MapLibre state through repeated map edits, with bounded local provider responses. */
module.exports = async qa => {
  const {page, ok} = qa;
  await qa.open('?empty=1#base=blank');
  const frames = await page.evaluate(async buildings => {
    portal.map.jumpTo({center:[-77.07125,38.91215],zoom:17});
    const a = await PortalLayers.addGeoJSON('Same name',buildings,{id:'building-a'});
    const b = await PortalLayers.addGeoJSON('Same name',structuredClone(buildings),{id:'building-b'});
    PortalLayers.setStyle(a.id,{color:'#ec8c13',opacity:.5,symbology:{width:4,fill:.18}});
    PortalGISSelection.set(a,[a.data.features[0]],'replace');
    PortalLayers.setVisibility(a.id,false);
    const first = PortalAtlas.current().id;
    const second = (await PortalAtlas.create({kind:'analysis',layer:a})).id;
    PortalLayers.setStyle(a.id,{color:'#375988',opacity:.82,symbology:null});
    PortalAtlas.addLayer(b.id);
    PortalLayers.reorder(a.id,'up');
    const third = (await PortalAtlas.create({kind:'layout'})).id;
    return {first,second,third,a:a.id,b:b.id};
  },qa.buildings);

  ok(await page.evaluate(async ({first,second,third,a,b}) => {
    const {map} = portal, layers = PortalLayers.layers, atlas = PortalAtlas;
    const source = map.getSource(a), row = layers.get(a), before = row.data;
    if (!atlas.removeLayer(b) || atlas.contains(b)) return false;
    if (!atlas.addLayer(b) || atlas.current().layerIds.join()!==[b,a].join() || !atlas.removeLayer(b)) return false;
    PortalLayers.setStyle(a,{opacity:.3,symbology:{width:6}});
    if (!atlas.addLayer(a,first) || !atlas.addLayer(a,first)) return false;
    if (atlas.current().id!==third || row.opacity!==.3 || row.symbology.width!==6) return false;
    for (let i=0;i<6;i++) {
      if (!await atlas.switchTo(first) || !row.visible || row.color!=='#ec8c13' ||
          row.symbology?.width!==4 || PortalGISSelection.count(row)!==1 ||
          atlas.current().layerIds.join()!==[a,b].join()) return false;
      PortalLayers.setVisibility(a,false);
      if (map.getLayoutProperty(a+'-fill','visibility')!=='none' ||
          !atlas.addLayer(a) || !row.visible || PortalLayers.active!==row ||
          map.getLayoutProperty(a+'-fill','visibility')!=='visible') return false;
      if (!await atlas.switchTo(second) || row.symbology || row.opacity!==.82 ||
          atlas.current().layerIds.join()!==[b,a].join() || PortalGISSelection.count(row)!==0) return false;
      if (!atlas.removeLayer(a) || atlas.removeLayer(a) || atlas.contains(a) ||
          PortalLayers.active?.id!==b || row.visible) return false;
      if (!await atlas.switchTo(third) || row.opacity!==.3 || row.symbology?.width!==6 ||
          !atlas.addLayer(a,second) || atlas.contains(b) || row.opacity!==.3) return false;
      if (layers.size!==2 || map.getSource(a)!==source || row.data!==before ||
          atlas.maps().some(m=>m.layerIds.length!==new Set(m.layerIds).size)) return false;
    }
    return true;
  },frames),'Six cycles of hide, show, detach and reattach keep one renderer per source, independent symbols, order and selections');

  ok(await page.evaluate(async ({first,second,third,a,b})=>{
    const atlas = PortalAtlas;
    if (!atlas.removeLayer(b,first) || !atlas.removeLayer(b,second)) return false;
    const {project}=await PortalProject.collect('Frame recovery');
    if (project.layers.length!==2 || project.presentation.atlas.maps.length!==3) return false;
    await PortalProject.restore(await PortalProject.prepare(project));
    const [one,two,three]=atlas.maps(),layer=PortalLayers.active;
    if (atlas.current()!==three || layer.symbology?.width!==6 || atlas.contains(a) || atlas.contains(b)) return false;
    if (!await atlas.switchTo(two.id) || layer.symbology || layer.opacity!==.82) return false;
    if (!await atlas.switchTo(one.id) || layer.symbology?.width!==4 || layer.opacity!==.5) return false;
    const detached=Array.from(PortalLayers.layers.values()).find(l=>l!==layer);
    if (detached.visible || atlas.contains(detached.id) || !atlas.addLayer(detached.id)) return false;
    PortalLayers.remove(layer.id);
    return !atlas.contains(layer.id) && !atlas.addLayer(layer.id) && !portal.map.getSource(layer.id) &&
      atlas.maps().every(m=>!m.styles.has(layer.id)&&!m.layerIds.includes(layer.id)&&m.active!==layer.id);
  },frames),'Saved maps reopen with distinct styles, detached data stays in the project, and deleting a source invalidates every old reference');

  const dc = 'https://maps2.dcgis.dc.gov/**';
  let requests=0;
  await page.route(dc,route=>{
    requests++;
    const ids=new URL(route.request().url()).searchParams.get('returnIdsOnly')==='true';
    const features=qa.buildings.features.map((feature,i)=>({...feature,properties:{OBJECTID:i+1}}));
    return route.fulfill({json:ids?{objectIdFieldName:'OBJECTID',objectIds:[1,2,3]}:{type:'FeatureCollection',features}});
  });
  const live=await page.evaluate(async()=>{
    const l=await PortalLayers.add(PortalLayers.catalog.find(c=>c.id==='dc-government'),{throwOnError:true});
    return l.id;
  });
  await page.waitForFunction(id=>{const l=PortalLayers.layers.get(id);return l.loaded&&!l.viewLoading;},live);
  const initial=requests;
  ok(initial>=2 && await page.evaluate(async id=>{
    const l=PortalLayers.layers.get(id),data=l.data,[one,two]=PortalAtlas.maps();
    for(let i=0;i<3;i++){
      PortalLayers.setVisibility(id,false);
      if(l.loaded || l.viewLoading || l.data.features.length)return false;
      if(!PortalAtlas.addLayer(id) || !l.loaded || l.data!==data)return false;
      if(!await PortalAtlas.switchTo(two.id) || l.visible || l.viewLoading || l.loaded)return false;
      if(!await PortalAtlas.switchTo(one.id) || !l.visible || !l.loaded || l.data!==data)return false;
    }
    return true;
  },live) && requests===initial,'Complete viewport coverage survives repeated hide, reveal and map changes without new downloads');
  await page.evaluate(id=>PortalLayers.layers.get(id).reload(),live);
  ok(requests>initial,'An explicit refresh still reads a fresh copy from the provider');
  await page.evaluate(id=>PortalLayers.remove(id),live);
  await page.unroute(dc);

  ok(await page.evaluate(async data=>{
    const atlas=PortalAtlas,[origin,destination]=atlas.maps();
    let finish;
    const pending=PortalLayers.add({id:'late-fixture',name:'Late arrival',type:'geojson',load:()=>new Promise(resolve=>{finish=resolve;})});
    await atlas.switchTo(destination.id);
    const prior=PortalLayers.active;
    finish(data);
    const l=await pending;
    if (!l || atlas.current()!==destination || PortalLayers.active!==prior || l.visible ||
        atlas.contains(l.id) || !origin.layerIds.includes(l.id) ||
        portal.map.getLayoutProperty(l.id+'-fill','visibility')!=='none') return false;
    return await atlas.switchTo(origin.id) && atlas.contains(l.id) && l.visible &&
      portal.map.getLayoutProperty(l.id+'-fill','visibility')==='visible';
  },qa.buildings),'A delayed import goes to its original map without taking over the newly opened map');
  ok(await page.evaluate(async data=>{
    const atlas=PortalAtlas,[origin,destination,other]=atlas.maps();
    let finish,calls=0;
    const cfg={id:'concurrent-fixture',name:'Parallel',type:'geojson',load:()=>{calls++;return new Promise(resolve=>{finish=resolve;});}};
    const first=PortalLayers.add(cfg);
    await atlas.switchTo(destination.id);
    const second=PortalLayers.add(cfg),repeat=PortalLayers.add(cfg);
    finish(data);
    const [a,b,c]=await Promise.all([first,second,repeat]);
    return calls===1 && a && a===b && b===c && PortalLayers.active===a && a.visible &&
      !other.layerIds.includes(a.id) && [origin,destination].every(m=>m.layerIds.filter(id=>id===a.id).length===1);
  },qa.buildings),'Three requests from two maps join one in-flight source and attach precisely once to each requested map');

  const deleted=await page.evaluate(async data=>{
    const other=PortalLayers.loadContext();
    const m=await PortalAtlas.create({kind:'explore'});
    const cfg={id:'cancelled-frame',name:'Deleted map',type:'geojson',load:()=>new Promise(resolve=>{window.finishAtlasCheck=resolve;})};
    let attempted=false;
    const shared={id:'surviving-frame',name:'Still needed',type:'geojson',load:()=>{
      if(attempted)return data;
      attempted=true;
      return new Promise(resolve=>{window.finishSharedCheck=resolve;});
    }};
    window.pendingAtlasCheck=Promise.all([PortalLayers.add(cfg),PortalLayers.add(shared),PortalLayers.add(shared,{context:other})]);
    window.survivingMap=other.frame;
    return m.id;
  },qa.buildings);
  page.once('dialog',dialog=>dialog.accept());
  await page.locator('#project-maps [data-atlas-action=options]').click();
  await page.locator('#atlas-dialog [data-atlas-action=delete]').click();
  await page.waitForFunction(id=>!PortalAtlas.maps().some(m=>m.id===id),deleted);
  ok(await page.evaluate(async data=>{
    window.finishAtlasCheck(data);window.finishSharedCheck(data);
    const [cancelled,removed,retained]=await window.pendingAtlasCheck,other=window.survivingMap;
    delete window.pendingAtlasCheck;
    delete window.finishAtlasCheck;
    delete window.finishSharedCheck;
    delete window.survivingMap;
    return !cancelled && !removed && retained && other.layerIds.includes(retained.id) &&
      !PortalAtlas.contains(retained.id) && !retained.visible &&
      !Array.from(PortalLayers.layers.values()).some(l=>l.cfg.id==='cancelled-frame') &&
      PortalAtlas.maps().every(m=>m.layerIds.every(id=>PortalLayers.layers.has(id)));
  },qa.buildings),'Deleting a map discards its pending import while preserving a second map’s independent request');
  ok(!qa.errors.length,'The layer lifecycle has no uncaught browser errors');
};
