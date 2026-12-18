/* Run with tools/overnight-browser.cjs. Dependencies are served entirely from this site. */
'use strict';
const fs=require('fs');
module.exports=async qa=>{
  const p=qa.page;
  await qa.open('?empty=1#base=blank');
  p.setDefaultTimeout(30000);
  const rows=()=>p.evaluate(()=>PortalDataWorkspace.areas().map(a=>({id:a.id,name:a.cfg.name,type:a.data.features[0].geometry.type,
    props:a.data.features[0].properties,meta:a.data.provenance.workspaceArea.range.meta,area:turf.area(a.data.features[0])})));
  const modal=p.locator('.sa-dialog[open]');
  const button=id=>modal.locator('[data-sa="'+id+'"]');
  const check=async()=>{
    await p.waitForFunction(()=>document.querySelector('.sa-dialog[open]')?.getAttribute('aria-busy')!=='true');
    const error=await modal.locator('.sa-error').allTextContents();
    if(error.length)throw Error(error.join('; '));
  };
  async function submit(id){await button(id).click();await check();}
  const source=await p.evaluate(async()=>{
    const points=[[-84,36],[-84,36.04],[-84.04,36.04],[-84.04,36],[-85,38]];
    const layer=await PortalLayers.addGeoJSON('Knox <points>',turf.featureCollection(points.map((xy,i)=>turf.point(xy,{id:i}))));
    PortalGISSelection.set(layer,layer.data.features.slice(0,4),'replace');
    PortalProjectContents.show('areas');
    return layer.id;
  });
  const derive=async(method,name,layerId=source)=>{
    await p.evaluate(({method,layerId})=>PortalStudyAreas.open({layer:PortalLayers.layers.get(layerId),method}),{method,layerId});
    qa.ok(await modal.locator('[data-sa-method]').inputValue()===method,'Method available '+method);
    if(layerId===source)qa.ok(await modal.locator('[data-sa-scope]').inputValue()==='selected','Explicit selected records');
    await submit('preview');
    await modal.locator('[data-sa-name]').fill(name);
    if(process.env.PORTAL_STUDY_SHOTS&&method==='hull')await p.screenshot({path:qa.out+'/area-preview.png',timeout:60000});
    await submit('save');
    return (await rows()).at(-1);
  };
  const hull=await derive('hull','Knoxville');
  qa.ok(hull.meta.recordCount===4&&hull.meta.areaId&&hull.area>1e7&&hull.area<2e7,'Hull only uses selected points');
  const buffer=await derive('buffer','Nearby buildings');
  qa.ok(buffer.type==='MultiPolygon'&&buffer.meta.distanceM===100&&buffer.area>1e5&&buffer.area<1.3e5,'Disjoint metric buffer');
  const overlap=await derive('intersection','Overlap',hull.id);
  qa.ok(overlap.area>2e4&&overlap.area<4e4,'Intersection of two saved study areas');
  if(process.env.PORTAL_STUDY_SHOTS)await p.screenshot({path:qa.out+'/area-list.png',timeout:60000});
  const exported=async format=>{
    await p.locator('.sa-library [data-sa="export-all"]').click();
    await modal.locator('[data-sa-format]').selectOption(format);
    return qa.download(()=>submit('download'),'areas.'+format);
  };
  const geo=await exported('geojson');
  qa.ok(JSON.parse(fs.readFileSync(geo)).features.length===3,'Export GeoJSON');
  const gpkg=await exported('gpkg');
  qa.ok(fs.readFileSync(gpkg).toString('ascii',68,72)==='GPKG','Export a GeoPackage SQLite file');
  async function load(file){
    await p.locator('.sa-library [data-sa="import"]').click();
    await modal.locator('[data-sa-file]').setInputFiles(file);
    await check();
    await submit('save');
  }
  await p.evaluate(()=>{for(const l of PortalDataWorkspace.areas())PortalLayers.remove(l.id);});
  await load(gpkg);
  const reloaded=await rows();
  qa.ok(reloaded.length===3&&reloaded[0].meta.areaId===hull.meta.areaId&&Math.abs(reloaded[1].area-buffer.area)<.01,'GeoPackage preserves id, boundaries and multipart geometry');
  await load(geo);
  const all=await rows();
  qa.ok(all.length===6&&new Set(all.map(a=>a.meta.areaId)).size===6,'GeoJSON import keeps project IDs unique');
  if(process.env.PORTAL_STUDY_DEMO){await load(process.env.PORTAL_STUDY_DEMO);qa.ok((await rows()).length>6,'Imports an external GeoPackage');}
  qa.ok(reloaded[1].meta.distanceM===100&&reloaded[1].meta.recordScope==='selected'&&reloaded[1].meta.layer==='Knox <points>', 'Restores buffer parameters and source names');
  const initialCount=(await rows()).length;
  const first=p.locator('.sa-library [data-sa-id]').first();
  await first.locator('summary').click();
  await first.locator('[data-sa="toggle"]').click();
  qa.ok(await p.evaluate(()=>!PortalAtlas.contains(PortalDataWorkspace.areas()[0].id)),'Hiding only removes the boundary from this map');
  await first.locator('[data-sa="zoom"]').click();
  qa.ok(await p.evaluate(()=>PortalAtlas.contains(PortalDataWorkspace.areas()[0].id)),'Zoom shows the saved boundary');
  await first.locator('[data-sa="load"]').click();
  qa.ok(await p.evaluate(()=>PortalDataWorkspace.area().id===document.querySelector('.sa-library [data-sa-id]').dataset.saId&&
    document.querySelector('[data-dw-range] [data-range-kind]')?.value==='saved'),'Load data starts with the chosen boundary');
  await p.evaluate(()=>PortalDataWorkspace.hide());
  await p.locator('.sa-library [data-sa="import"]').click();
  await modal.locator('[data-sa-file]').setInputFiles({name:'missing.gpkg',mimeType:'application/geopackage+sqlite3',buffer:Buffer.from('bad')});
  await modal.locator('.sa-error').waitFor();
  qa.ok(!(await button('save').count())&&(await rows()).length===initialCount,'Corrupt file is rejected without creating areas');
  await button('close').click();
  if(process.env.PORTAL_STUDY_PROJECTED){
    await load(process.env.PORTAL_STUDY_PROJECTED);
    const a=await p.evaluate(()=>{
      const l=PortalDataWorkspace.area(),mask=l.data.features[0];
      return {name:l.cfg.name,bounds:turf.bbox(mask),props:mask.properties,rings:mask.geometry.coordinates.length};
    });
    qa.ok(a.name==='Knoxville <park>'&&a.props.city==='Knoxville'&&a.props.height===32&&a.rings===2&&
      a.bounds.every((x,i)=>Math.abs(x-[-84.01,35.94,-83.98,35.97][i])<1e-8),'External EPSG:3857 Polygon with a hole and source fields');
  }
  await p.evaluate(()=>{
    // Emulate an already granted local directory; the same worker writes the real bytes.
    const files=PortalLocalFiles,original={status:files.status,writeResult:files.writeResult};
    files.status=()=>({connected:true});
    files.writeResult=async(name,blob)=>{
      window.studyFile={name,signature:await blob.slice(68,72).text()};
      Object.assign(files,original);
      return {path:['Results',name]};
    };
  });
  await p.locator('.sa-library [data-sa="export-all"]').click();
  await submit('local');
  qa.ok(await p.evaluate(()=>window.studyFile?.signature==='GPKG'&&window.studyFile?.name==='study_areas.gpkg'),'Writes GeoPackage bytes to the connected local file API');
  await button('close').click();
  await p.evaluate(id=>{
    const l=PortalLayers.layers.get(id);
    PortalGISSelection.set(l,l.data.features.slice(0,3),'replace');
    PortalStudyAreas.open({layer:l,method:'hull'});
  },source);
  await submit('preview');
  await p.evaluate(id=>PortalGISSelection.clear(PortalLayers.layers.get(id)),source);
  await button('save').click();
  await modal.locator('.sa-error').waitFor();
  qa.ok(!(await button('save').count()),'Selection changes invalidate the previous preview');
  await button('close').click();
  await p.evaluate(()=>PortalI18n.setLocale('zh-CN'));
  await p.locator('.sa-library [data-sa="import"]').click();
  qa.ok((await modal.locator('h2').textContent()).includes('导入'),'Chinese interface');
  await button('close').click();
  qa.ok((await rows()).some(l=>l.name==='Knoxville'),'Boundary names are not translated');
  await p.setViewportSize({width:390,height:760});
  await p.evaluate(()=>PortalStudyAreas.open({method:'buffer',layer:PortalDataWorkspace.area()}));
  await submit('preview');
  qa.ok(await modal.evaluate(el=>el.scrollWidth<=el.clientWidth+1&&el.getBoundingClientRect().right<=innerWidth),'Boundary preview fits mobile width');
  if(process.env.PORTAL_STUDY_SHOTS)await p.screenshot({path:qa.out+'/area-mobile.png',timeout:60000});
  await button('close').click();
  qa.ok(!qa.errors.length,'No JS errors');
};
