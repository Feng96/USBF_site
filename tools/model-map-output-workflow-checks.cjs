/* Compare exported map pixels against the actual rendered model and its hidden control. */
const fs=require('node:fs'),path=require('node:path');
module.exports=async qa=>{
 const p=qa.page,{ok}=qa;
 async function reveal(selector){
  const closed=p.locator('details:not([open])').filter({has:p.locator(selector)});
  while(await closed.count())await closed.first().locator(':scope > summary').click();
 }
 await qa.open('?empty=1&case=model-output#base=blank');
 const first=await p.evaluate(()=>PortalModels.manifest.models.find(m=>m.collection==='us-experiment'));
 await p.locator('#tab-models').click();await p.locator('#research-model-controls summary').click();await p.locator('#model-view-map').click();
 await p.waitForFunction(id=>PortalModels.enabled&&PortalModels.current?.id===id&&PortalModels.renderCount>0,first.id);
 await p.locator('#model-method').selectOption('ours');await p.locator('#model-roof-only').check();await p.locator('#model-edges').uncheck();
 if(!await p.locator('#toolbar-map-trigger').isVisible())await p.locator('#workspace-tools-toggle').click();
 await p.locator('#toolbar-map-trigger').click();await p.locator('#toolbar-map-menu [data-workspace-tool=map]').click();
 await p.waitForFunction(()=>PortalComposer.isOpen&&document.querySelector('#composer-live-map').width>1);
 await p.locator('#composer-title').fill('Research roof proof');await p.locator('#composer-subtitle').fill('');
 await reveal('#composer-resolution');await p.locator('#composer-resolution').selectOption('1');
 for(const selector of ['#composer-north','#composer-scale','#composer-legend']){await reveal(selector);await p.locator(selector).uncheck();}
 const camera=await p.evaluate(()=>PortalComposer.camera());
 async function reference(state){await p.evaluate(async state=>{
  const map=portal.map,source=map.getCanvas();
  await new Promise(resolve=>{map.once('render',()=>{const copy=document.createElement('canvas');copy.width=source.width;copy.height=source.height;const ctx=copy.getContext('2d',{willReadFrequently:true});ctx.drawImage(source,0,0);(window.__modelMapPixels||={})[state]=ctx.getImageData(0,0,copy.width,copy.height);resolve();});map.triggerRepaint();});
 },state);}
 await reference('shown');
 async function output(selector,name){await reveal(selector);return fs.readFileSync(await qa.download(()=>p.locator(selector).click(),name));}
 const png=await output('#composer-download-png','sample-visible.png'),pdf=await output('#composer-download-pdf','sample-visible.pdf'),meta=JSON.parse((await output('#composer-map-metadata','sample-visible.map.json')).toString());
 // map-paper writes actual DCT image data and a JSON attachment with an explicit PDF stream length.
 function pdfStream(buffer,pattern){
  const source=buffer.toString('latin1'),match=pattern.exec(source);if(!match)throw Error('Expected PDF stream is missing');
  const start=match.index+match[0].length;return buffer.subarray(start,start+Number(match[1]));
 }
 const jpg=pdfStream(pdf,/\/Subtype \/Image \/Width \d+ \/Height \d+ \/ColorSpace \/DeviceRGB \/BitsPerComponent 8 \/Filter \/DCTDecode \/Length (\d+) >>\r?\nstream\r?\n/);
 const pdfDetails=JSON.parse(pdfStream(pdf,/\/Type \/EmbeddedFile \/Subtype \/application#2Fjson \/Length (\d+) >>\r?\nstream\r?\n/).toString());
 await p.locator('#model-visible').uncheck();await reference('hidden');
 const hidden=await output('#composer-download-png','sample-hidden.png'),hiddenMeta=JSON.parse((await output('#composer-map-metadata','sample-hidden.map.json')).toString());
 const pixels=await p.evaluate(async input=>{
  async function decode(base64,type){const bytes=Uint8Array.from(atob(base64),c=>c.charCodeAt(0));return createImageBitmap(new Blob([bytes],{type}));}
  const {shown,hidden}=window.__modelMapPixels,w=shown.width,h=shown.height;
  async function read(base64,type,offset){
   const image=await decode(base64,type),canvas=document.createElement('canvas');canvas.width=w;canvas.height=h;const ctx=canvas.getContext('2d',{willReadFrequently:true});
   if(image.width!==w||image.height<h+offset)throw Error('The exported map dimensions differ from the live view');
   ctx.drawImage(image,0,offset,w,h,0,0,w,h);image.close();return ctx.getImageData(0,0,w,h).data;
  }
  const png=await read(input.png,'image/png',78),jpg=await read(input.jpg,'image/jpeg',0),off=await read(input.hidden,'image/png',78);
  const diff=(a,b,i)=>Math.abs(a[i]-b[i])+Math.abs(a[i+1]-b[i+1])+Math.abs(a[i+2]-b[i+2]);
  let pixels=0,pngMatches=0,pdfMatches=0,hiddenMatches=0;
  for(let i=0;i<shown.data.length;i+=4){
   if(diff(shown.data,hidden.data,i)<80)continue;
   pixels++;if(diff(png,shown.data,i)<diff(png,hidden.data,i))pngMatches++;
   if(diff(jpg,shown.data,i)<diff(jpg,hidden.data,i))pdfMatches++;
   if(diff(off,hidden.data,i)<diff(off,shown.data,i))hiddenMatches++;
  }
  return {width:w,height:h,changed:pixels,png:pngMatches/Math.max(1,pixels),pdf:pdfMatches/Math.max(1,pixels),hidden:hiddenMatches/Math.max(1,pixels)};
 },{png:png.toString('base64'),jpg:jpg.toString('base64'),hidden:hidden.toString('base64')});
 ok(pixels.changed>350&&pixels.png>.96,'The PNG reproduces the live research roof pixels at the current map scale and camera');
 ok(pixels.pdf>.96&&JSON.stringify(pdfDetails.camera)===JSON.stringify(meta.camera),'The PDF embeds the same rendered model and current camera as the PNG');
 ok(pixels.hidden>.96,'The map image responds to hiding the model and omits the previous roof surface');
 ok(JSON.stringify(meta.camera)===JSON.stringify(camera)&&await p.evaluate(c=>JSON.stringify(PortalComposer.camera())===JSON.stringify(c),camera),'Preparing PNG and PDF preserves the current working camera');
 ok(meta.sources.model?.id===first.id&&meta.sources.model.method==='ours'&&meta.sources.model.roofOnly===true&&meta.sources.model.edges===false&&meta.sources.model.sampleSha256===first.sha256&&JSON.stringify(meta.sources.model)===JSON.stringify(pdfDetails.sources.model),'The PNG details and attached PDF metadata preserve the exact sample, content hash, method, roof scope and edge visibility');
 ok(hiddenMeta.sources.model===null,'A hidden research model contributes neither a geometry nor a model credit to an exported map');
 ok(!qa.errors.length,'Rendering and downloading the current model through the map designer produces no browser errors');
 fs.writeFileSync(path.join(qa.out,'model-map-output.json'),JSON.stringify({pixels,sample:meta.sources.model,camera,checks:qa.checks},null,2));
};
