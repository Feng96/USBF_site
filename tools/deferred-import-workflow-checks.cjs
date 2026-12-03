const fs=require('node:fs'),path=require('node:path');
// One EPSG:4326 point at (-77.04,38.91) with LABEL=Original, as SHP/SHX/DBF.
const zippedPoint='UEsDBBQAAAAIAAAAIVyFROSRLAAAAIAAAAAJAAAAcG9pbnQuc2hwY2BQ52LADhxeMDMwMAIZh79qxPQ7BR8QWef+sKrE2QGdj0M/MgAZw4XNLABQSwMEFAAAAAgAAAAhXH2p+GsqAAAAbAAAAAkAAABwb2ludC5zaHhjYFDnYsAOzF4wMzAwAhmHv2rE9DsFHxBZ5/6wqsTZAZ2PQz8yMAJiLgBQSwMEFAAAAAgAAAAhXK9/gkYpAAAATwAAAAkAAABwb2ludC5kYmZjruNhZmRgYHBk4GXABnwcnVx9IExnEMGDJs+r4F+UmZ6Zl5ijAARSAFBLAQIUAxQAAAAIAAAAIVyFROSRLAAAAIAAAAAJAAAAAAAAAAAAAACAAQAAAABwb2ludC5zaHBQSwECFAMUAAAACAAAACFcfan4ayoAAABsAAAACQAAAAAAAAAAAAAAgAFTAAAAcG9pbnQuc2h4UEsBAhQDFAAAAAgAAAAhXK9/gkYpAAAATwAAAAkAAAAAAAAAAAAAAIABpAAAAHBvaW50LmRiZlBLBQYAAAAAAwADAKUAAAD0AAAAAAA=';
module.exports=async qa=>{
  const {page,ok}=qa,requests=[];
  page.on('request',r=>{if(/vendor\/(geotiff-2\.1\.3|shp-6\.2\.0)\.js/.test(r.url()))requests.push(r.url());});
  await qa.open('?empty=1#base=blank');
  ok(!requests.length && await page.evaluate(()=>!window.GeoTIFF && !window.shp),'Map-only startup downloads neither optional import parser');
  const point=await page.evaluate(async b64=>{
    const bytes=Uint8Array.from(atob(b64),c=>c.charCodeAt(0));
    const result=await PortalImport.importData({type:'shapefile',file:new File([bytes],'point.zip'),crs:'EPSG:4326',name:'Worker point'});
    const f=result.data.features[0];
    return {label:f.properties.LABEL,coordinates:f.geometry.coordinates,mainThreadParser:!!window.shp};
  },zippedPoint);
  ok(point.label==='Original' && point.coordinates[0]===-77.04 && point.coordinates[1]===38.91 && !point.mainThreadParser,'A real zipped Shapefile keeps geometry and DBF values using only its worker parser');
  const file='**/vendor/geotiff-2.1.3.js';
  await page.route(file,r=>r.abort());
  ok(await page.evaluate(()=>PortalImport.loadGeoTIFF().then(()=>false,e=>/try again/i.test(e.message))),'A failed GeoTIFF reader download gives an actionable error');
  await page.unroute(file);
  const before=requests.length;
  const result=await page.evaluate(async()=>{
    const [a,b]=await Promise.all([PortalImport.loadGeoTIFF(),PortalImport.loadGeoTIFF()]);
    const bytes=a.writeArrayBuffer([2,4,8,16],{width:2,height:2,ModelPixelScale:[.0001,.0001,0],ModelTiepoint:[0,0,0,-77.04,38.91,0],GeographicTypeGeoKey:4326});
    const file=new File([bytes],'example.tif',{type:'image/tiff'});
    const layer=await PortalImport.importData({type:'geotiff',file,name:'Local raster',crs:'auto'});
    return {same:a===b,layer:layer?.cfg.name,width:layer.rasterResource?.metadata?.width||layer.cfg.raster?.width};
  });
  ok(result.same && requests.length-before===1,'Retry and simultaneous readers share one successful parser download');
  ok(result.layer==='Local raster','The normal local GeoTIFF import displays the raster after retry');
  ok(!qa.errors.length,'Deferred file imports finish without browser errors');
  fs.writeFileSync(path.join(qa.out,'deferred-import.json'),JSON.stringify({checks:qa.checks,requests},null,2));
};
