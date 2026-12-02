/* Exercise the production MapLibre styles with small, deterministic MVT tiles. */
const fs=require('fs'),path=require('path'),{buildPMTiles}=require('./pmtiles-fixtures.cjs');
function enc(n){const b=[];do{b.push((n&127)|(n>127?128:0));n>>>=7;}while(n);return Buffer.from(b);}
const val=(k,n)=>Buffer.concat([enc(k*8),enc(n)]);
const block=(k,v)=>{v=Buffer.from(v);return Buffer.concat([enc(k*8+2),enc(v.length),v]);};
function cellTile(){
 const feature=Buffer.concat([val(1,1),block(2,[0,0]),val(3,1),block(4,Buffer.concat([enc(9),enc(4096),enc(4096)]))]);
 return block(3,Buffer.concat([val(15,2),block(1,'clusters'),block(2,feature),block(3,'count'),block(4,val(5,236)),val(5,4096)]));
}
module.exports=async qa=>{
 const p=qa.page,ok=qa.ok;
 await qa.open('?empty=1#base=blank');
 const fixture={cells:[...cellTile()],feature:[...buildPMTiles({sourceLayer:'buildings',properties:{nativeId:'qa:1',height_m:14}}).tile]};
 const glyphs=[];p.on('response',r=>{if(r.url().includes('/fonts/'))glyphs.push([r.url(),r.status()]);});
 const id=await p.evaluate(async fixture=>{
  Object.assign(PortalNativeEngine,{status:()=>({connected:true,information:{workspaceId:'qa',capabilities:{resultMap:true}}}),fileInfo:async()=>({available:true}),
   resultMap:async()=>({sourceLayer:'buildings',clusterSourceLayer:'clusters',detailMinZoom:14,maximumZoom:20,displayFields:['height_m']}),
   resultTile:async(job,z)=>new Uint8Array(z<14||z===15?fixture.cells:fixture.feature).buffer});
  const layer=await PortalLayers.addGeoJSON('Raw result QA',{type:'FeatureCollection',features:[],provenance:{geometryQuality:'bounded-native-preview',spatialEligible:false,limited:true,nativeJobStatus:'partial'}},{nativeSource:{workspaceId:'qa',jobId:'test',path:'Results/test.parquet',recordCount:90000},allowHeight:false},{restore:true});
  PortalLayers.selectLayer(layer.id);portal.map.jumpTo({center:[-77,39],zoom:10});
  return layer.id;
 },fixture);
 const mode=value=>p.waitForFunction(({value,id})=>PortalNativeResults.presentation(PortalLayers.layers.get(id))===value,{value,id},{timeout:25000});
 await mode('cells');await p.waitForFunction(id=>portal.map.queryRenderedFeatures({layers:[id+'-cell-labels']}).some(f=>f.properties.count===236),id);
 ok(glyphs.some(([u,s])=>u.endsWith('/USBF-Counts/0-255.pbf')&&s===200),'Actual native MVT count labels render with the bundled digit glyphs');
 const sample=await p.evaluate(async id=>{
  const m=portal.map,c=m.getContainer().getBoundingClientRect(),f=m.queryRenderedFeatures({layers:[id+'-clusters']}).map(f=>({point:m.project(f.geometry.coordinates),count:f.properties.count})).find(f=>f.point.x>45&&f.point.x<c.width-45&&f.point.y>45&&f.point.y<c.height-45);
  const x=Math.round(f.point.x),y=Math.round(f.point.y),sprite=id+'-cell-labels';
  const canvas=document.createElement('canvas');canvas.width=canvas.height=65;
  const ctx=canvas.getContext('2d'),gl=m.getCanvas(),scale=gl.width/c.width;
  const read=()=>{ctx.drawImage(gl,(x-32)*scale,(y-32)*scale,65*scale,65*scale,0,0,65,65);return ctx.getImageData(0,0,65,65).data;};
  const idle=()=>new Promise(resolve=>{m.once('idle',resolve);m.triggerRepaint();});
  const shown=read(),image=canvas.toDataURL(),opacity=m.getPaintProperty(sprite,'text-opacity');
  m.setPaintProperty(sprite,'text-opacity',0);await idle();const hidden=read();m.setPaintProperty(sprite,'text-opacity',opacity);await idle();
  let sumX=0,sumY=0,changed=0;
  for(let i=0;i<shown.length;i+=4)if(shown[i]>hidden[i]+30){sumX+=i/4%65-32;sumY+=Math.floor(i/4/65)-32;changed++;}
  return {dx:sumX/changed,dy:sumY/changed,changed,count:f.count,image};
 },id);
 fs.writeFileSync(path.join(qa.out,'count-symbol.png'),Buffer.from(sample.image.split(',')[1],'base64'));delete sample.image;
 console.log('Rendered glyph centroid',sample);
 ok(sample.changed>8&&Math.abs(sample.dx)<3&&Math.abs(sample.dy)<3,'Actual digit pixels are centered in the native count circle');
 ok(await p.locator('[data-native-view-state]').textContent()==='Map shows grid counts'&&await p.locator('.legend-body .map-cell-sizes i').count()===3,'Overview explains grid counts and draws three scaled size samples');
 const exportData=await p.evaluate(()=>PortalComposer.sources().layers[0]);ok(exportData.legend.kind==='counts'&&exportData.legend.cellKey.samples[2].count===10000&&exportData.coverageStatus.request==='partial','Captured metadata retains the actual size legend and the independent partial request');
 const exported=await p.evaluate(async()=>{
  const marks=[],paint=CanvasRenderingContext2D.prototype.fillText;
  let image;
  try{
   CanvasRenderingContext2D.prototype.fillText=function(value,...args){marks.push(String(value));return paint.call(this,value,...args);};
   image=await PortalComposer.createMap({title:'Native cells QA',ratio:1});
  }finally{CanvasRenderingContext2D.prototype.fillText=paint;}
  const pdf=await PortalComposer.createPDF(image,{}),lines=pdf.layout.pages.flatMap(page=>page.texts.map(line=>line.text));
  return {png:image.blob.size,pdf:pdf.blob.size,marks,lines};
 });
 ok(exported.png>100&&exported.pdf>100&&['Some requested source records were not loaded.','Records per grid cell'].every(text=>exported.marks.includes(text)&&exported.lines.includes(text)),'Rendered PNG and PDF both print the count key and partial-request notice');
 await p.locator('#interface-language').selectOption('zh-CN');
 ok((await p.locator('[data-native-view-rule]').textContent()).includes('网格')&&(await p.locator('.legend-body .map-cell-key').textContent()).includes('记录数'),'Chinese labels explain the same native count symbols');
 await p.evaluate(()=>portal.map.jumpTo({zoom:14}));await mode('features');
 ok(await p.locator('.legend-body .map-cell-key').count()===0,'Individual detail tiles restore the feature style key');
 await p.evaluate(()=>portal.map.jumpTo({zoom:15}));await mode('adaptive');
 ok(await p.locator('.legend-body .map-cell-key').count()===1,'Dense high-zoom tiles retain the cell-count key');
 await p.evaluate(id=>PortalLayers.setStyle(id,{minArea:5}),id);await mode('filtered');
 ok(await p.evaluate(id=>['-clusters','-cell-labels'].every(s=>portal.map.getLayoutProperty(id+s,'visibility')==='none'),id),'Display filters hide both unfiltered aggregate circles and count labels');
 await p.locator('[data-native-strip-close]').click();await p.evaluate(id=>PortalLayers.setStyle(id,{minArea:0}),id);await mode('adaptive');
 ok(await p.locator('.native-result-strip').isHidden(),'Closing the native status strip persists while the active layer changes display mode');
 await p.evaluate(()=>PortalInterface.set('nativeResults','show'));ok(await p.locator('.native-result-strip').isVisible(),'The Interface panel can reopen the native status strip');
 ok(qa.errors.length===0,'The live map completed all mode transitions without page errors');
 fs.writeFileSync(path.join(qa.out,'native-cells.json'),JSON.stringify({checks:qa.checks,glyphs,sample,errors:qa.errors},null,2));
};
