/* A retained feature index can answer hit tests even when the rendered map is blank. Check pixels. */
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

module.exports = async qa => {
  const page=qa.page;
  await page.goto(qa.base+'?empty=1#base=blank');
  await page.waitForFunction(()=>window.portal?.ready);
  await page.locator('.toolbar-shortcuts [data-task-guides]').click();
  await page.locator('#task-guides-dialog [data-example-project]').click();
  await page.locator('#attribute-table').waitFor();
  await page.selectOption('#interface-language','zh-CN');
  await page.evaluate(()=>{
    const map=portal.map,layer=PortalLayers.active;
    PortalBasemaps.set('blank');
    PortalGISSelection.set(layer,layer.data.features.slice(0,2),'replace');
    const image=new Uint8Array(4*4*4);image.fill(220);
    map.addImage('recovery-test-annotation',{width:4,height:4,data:image},{pixelRatio:2});
    window.recoveryFixture={layer:layer.id,data:layer.data,extension:map.getCanvas().getContext('webgl2').getExtension('WEBGL_lose_context')};
    if(!window.recoveryFixture.extension)throw new Error('The browser needs the WEBGL_lose_context test extension.');
  });
  const capture=()=>page.evaluate(()=>{
    const map=portal.map,f=window.recoveryFixture,l=PortalLayers.layers.get(f.layer);
    const c=document.createElement('canvas');c.width=c.height=64;const ctx=c.getContext('2d');
    ctx.drawImage(map.getCanvas(),0,0,c.width,c.height);const d=ctx.getImageData(0,0,c.width,c.height).data;
    const samples=[];let opaque=0,featurePixels=0;
    for(let i=0;i<d.length;i+=4){
      if(d[i+3]>128)opaque++;
      if(d[i+3]>128 && Math.min(d[i],d[i+1],d[i+2])<210)featurePixels++;
      samples.push(Array.from(d.slice(i,i+4)));
    }
    return {opaque,featurePixels,samples,identity:[PortalProjects.current.id,PortalDataWorkspace.area()?.id,l.id,l.data===f.data,l.data.features.length,PortalGISSelection.count(l)],
      view:[...map.getCenter().toArray(),map.getZoom(),map.getBearing(),map.getPitch()],order:map.getLayersOrder(),image:map.getImage('recovery-test-annotation')?.pixelRatio};
  });
  async function repaint(){
    await page.evaluate(()=>new Promise(resolve=>{portal.map.once('render',()=>resolve(true));portal.map.triggerRepaint();}));
  }
  await page.waitForFunction(()=>portal.map.loaded());
  await repaint();
  const before=await capture(),receipts=[];
  qa.ok(before.opaque===4096 && before.featurePixels>20,'The baseline has an opaque basemap with visible building pixels');
  for(let attempt=1;attempt<=2;attempt++){
    await page.evaluate(()=>recoveryFixture.extension.loseContext());
    await page.locator('#map[aria-busy=true]').waitFor();
    qa.ok(await page.locator('#map-graphics-status').innerText()==='地图绘制已暂停。你仍可使用属性表和保存项目。' && await page.locator('#attribute-table').isVisible(),'The Chinese workspace explains a graphics interruption while the table remains available');
    await page.waitForTimeout(200);
    await page.evaluate(()=>recoveryFixture.extension.restoreContext());
    await page.waitForFunction(()=>!document.querySelector('#map').hasAttribute('aria-busy') && document.querySelector('#map-graphics-status').hidden && portal.map.loaded(),null,{timeout:25000});
    await repaint();const after=await capture();
    const same=after.samples.filter((rgba,i)=>rgba.every((v,k)=>Math.abs(v-before.samples[i][k])<=8)).length;
    qa.ok(after.opaque===4096 && after.featurePixels>20 && same>before.samples.length*.97,'The drawn buildings and basemap return after graphics interruption '+attempt);
    assert.deepEqual(after.identity,before.identity);assert.deepEqual(after.view,before.view);assert.deepEqual(after.order,before.order);
    qa.ok(after.image===2,'Layer order, camera, project, two selected original records and the runtime image survive recovery '+attempt);
    receipts.push({attempt,opaque:after.opaque,featurePixels:after.featurePixels,matchingPixels:same});
  }
  qa.ok(qa.errors.length===0,'Repeated map graphics recovery completes without a page exception');
  fs.writeFileSync(path.join(qa.out,'graphics-recovery.json'),JSON.stringify(receipts,null,2));
};
