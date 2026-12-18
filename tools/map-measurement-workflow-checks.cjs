/* Actual map clicks, independent spherical reference values and both unit systems. */
const fs=require('fs'),path=require('path');
module.exports=async qa=>{
 const p=qa.page,{ok}=qa;
 await qa.open('?empty=1#base=blank');
 const enter=async()=>{
  if(!await p.locator('#toolbar-map-trigger').isVisible())await p.locator('#workspace-tools-toggle').click();
  await p.locator('#toolbar-map-trigger').click();await p.locator('[data-tool=measure]').click();
 };
 // MapLibre can publish the preceding setData result between two quick interactions.
 const waitSketch=(count,polygon,caption='')=>p.waitForFunction(({count,polygon,caption})=>{
  const features=portal.map.getSource('measurement').serialize().data.features;
  return features.filter(f=>f.geometry.type==='Point').length===count&&
   features.some(f=>f.geometry.type==='Polygon')===polygon&&
   document.querySelector('#measure-text').textContent.includes(caption);
 },{count,polygon,caption},{timeout:6000});
 const count=()=>p.evaluate(()=>portal.map.getSource('measurement').serialize().data.features.filter(f=>f.geometry.type==='Point').length);
 const shape=()=>p.evaluate(()=>portal.map.getSource('measurement').serialize().data.features.some(f=>f.geometry.type==='Polygon'));
 const text=()=>p.locator('#measure-text').innerText(),numbers=async()=>(await text()).replace(/,/g,'').match(/\d+(?:\.\d+)?/g)?.map(Number)||[];
 const units=p.locator('#measure-units'),kind=p.locator('#measure-kind');
 await enter();
 ok(await p.locator('#measure-card').isVisible()&&await p.evaluate(()=>portal.getTool()==='measure'&&portal.map.getCanvas().style.cursor==='crosshair'&&!portal.map.doubleClickZoom.isEnabled()),'A single Map menu entry opens measurement and keeps map clicks under the ruler');
 await p.evaluate(()=>portal.map.jumpTo({center:[-77,39],zoom:18,pitch:0,bearing:0}));
 const screen=await p.evaluate(()=>{
  const m=portal.map,rect=m.getCanvas().getBoundingClientRect(),x=Math.round(rect.width*.40),y=Math.round(rect.height*.50),coords=[[x,y],[x+140,y],[x+140,y-95],[x,y-95]];
  return {points:coords.map(c=>[rect.left+c[0],rect.top+c[1]]),geographic:coords.map(c=>m.unproject(c).toArray())};
 });
 const [a,b,c,d]=screen.geographic,rad=Math.PI/180,r=6371008.8;
 const hav=(from,to)=>{const lat=(to[1]-from[1])*rad,lon=(to[0]-from[0])*rad,h=Math.sin(lat/2)**2+Math.cos(from[1]*rad)*Math.cos(to[1]*rad)*Math.sin(lon/2)**2;return 2*r*Math.asin(Math.sqrt(h));};
 const referenceArea=r*r*Math.abs((b[0]-a[0])*rad*(Math.sin(c[1]*rad)-Math.sin(a[1]*rad)));
 const click=i=>p.mouse.click(...screen.points[i]);
 await click(0);ok(await count()===1&&(await text()).includes('another point'),'One click identifies the starting point and explains the next step');
 await click(1);ok(await count()===2&&Math.abs((await numbers())[0]-hav(a,b))<.15&&(await text()).includes(' m'),'Two actual map clicks report the spherical distance in metres');
 await units.selectOption('us');ok(Math.abs((await numbers())[0]-hav(a,b)/.3048)<.3&&(await text()).includes(' ft'),'Changing to US customary units converts the same measured distance to feet');
 await kind.selectOption('area');await waitSketch(2,false,'third corner');ok(await count()===2&&!await shape()&&(await text()).includes('third corner'),'Switching to Area reuses both corners and waits for a third point');
 await click(2);await waitSketch(3,true,'ft²');ok(await shape()&&Math.abs((await numbers())[0]-referenceArea/2/.09290304)<2&&(await text()).includes('ft²'),'Three corners form a triangle with the expected area in square feet');
 await click(3);await units.selectOption('metric');const metric=await numbers(),perimeter=hav(a,b)+hav(b,c)+hav(c,d)+hav(d,a);
 ok(Math.abs(metric[0]-referenceArea)<.2&&Math.abs(metric[1]-perimeter)<.2,'A fourth corner updates square metres and the complete closed perimeter');
 await p.locator('[data-action=undo-measure]').click();ok(await count()===3&&Math.abs((await numbers())[0]-referenceArea/2)<.2,'Undo returns to the exact three-corner measurement');
 await p.locator('[data-action=clear-measure]').click();ok(!await shape()&&await count()===0&&await p.locator('[data-action=clear-measure]').isDisabled(),'Clear removes points and the polygon while leaving the tool ready for another reading');
 await click(0);await click(2);await click(1);await click(3);ok(!await shape()&&(await text()).includes('without crossing'),'Crossing edges give a correction message instead of a misleading numerical area');
 await p.locator('[data-action=clear-measure]').click();
 await p.evaluate(()=>{for(const xy of [[179.99,0],[-179.99,0],[-179.99,.01],[179.99,.01]])portal.map.fire('click',{lngLat:{lng:xy[0],lat:xy[1]}});});
 ok((await text()).includes('km²')&&Math.abs((await numbers())[0]-r*r*.02*rad*Math.sin(.01*rad)/1e6)<.01,'A small rectangle crossing the date line measures the local area and uses square kilometres');
 await units.selectOption('us');ok((await text()).includes('ac')&&Math.abs((await numbers())[0]-r*r*.02*rad*Math.sin(.01*rad)/4046.8564224)<.02,'A land parcel converts to acres without redrawing');
 await p.locator('#interface-language').selectOption('zh-CN');await p.setViewportSize({width:390,height:844});
 ok((await text()).includes('面积')&&(await p.locator('#measure-card').innerText()).includes('地图估算值')&&await p.locator('#measure-card').evaluate(el=>{const b=el.getBoundingClientRect();return b.left>=0&&b.right<=innerWidth&&el.scrollWidth<=el.clientWidth+1;}),'Chinese controls, units and the estimate are visible on a 390px phone');
 await p.locator('[data-action=clear-measure]').click();await p.evaluate(()=>portal.map.resize());
 const phoneCorners=await p.evaluate(()=>{const rect=portal.map.getCanvas().getBoundingClientRect();return [[.23,.54],[.72,.54],[.68,.76],[.26,.77]].map(([x,y])=>[rect.left+rect.width*x,rect.top+rect.height*y]);});
 for(const point of phoneCorners)await p.mouse.click(...point);
 await waitSketch(4,true,'ft²');
 ok(await shape()&&(await text()).includes('ft²'),'Four map clicks draw a visible outline around the phone-sized measurement card');
 ok((await p.locator('label:has(#measure-kind)>span').innerText()).includes('测量类型'),'The Chinese type control names the choice between distance and area');
 await qa.screenshot('measure-phone-zh.png');
 await p.locator('#measure-card [data-interface-close]').click();ok(await count()===0&&await p.evaluate(()=>portal.getTool()==='explore'&&portal.map.doubleClickZoom.isEnabled())&&!await p.locator('#measure-card').isVisible(),'Done on a phone clears temporary geometry and restores map exploration');
 await enter();await p.evaluate(()=>portal.map.fire('click',{lngLat:{lng:-77,lat:39}}));await p.keyboard.press('Escape');
 ok(await count()===0&&!await p.locator('#measure-card').isVisible(),'Escape leaves a fresh ruler for the next use');
 await p.setViewportSize({width:1440,height:960});await enter();await p.evaluate(()=>portal.map.fire('click',{lngLat:{lng:-77,lat:39}}));
 await p.evaluate(()=>PortalProjects.open());await p.locator('#project-new').click();
 const discard=p.locator('[data-project-answer=discard]');if(await discard.isVisible())await discard.click();
 await p.waitForFunction(()=>portal.getTool()==='explore'&&!portal.map.getSource('measurement').serialize().data.features.length);
 ok(await count()===0&&!await p.locator('#measure-card').isVisible(),'Starting a new Project removes the old measurement');
 const mobile=await qa.browser.newContext({viewport:{width:390,height:844},isMobile:true,hasTouch:true});
 try{
  const phone=await mobile.newPage(),errors=[];phone.on('pageerror',error=>errors.push(error.message));
  await phone.route('**/*',route=>new URL(route.request().url()).origin===new URL(qa.base).origin?route.continue():route.abort());
  await phone.goto(qa.base+'?empty=1#base=blank');await phone.waitForFunction(()=>window.portal?.ready);
  await phone.locator('#interface-language').selectOption('zh-CN');await phone.locator('#workspace-tools-toggle').tap();
  await phone.locator('#toolbar-map-trigger').tap();await phone.locator('[data-tool=measure]').tap();await phone.locator('#measure-kind').selectOption('area');
  const taps=await phone.evaluate(()=>{portal.map.jumpTo({center:[-77,39],zoom:18,pitch:0,bearing:0});const rect=portal.map.getCanvas().getBoundingClientRect();return [[.23,.55],[.72,.55],[.68,.75],[.26,.76]].map(([x,y])=>[Math.round(rect.left+rect.width*x),Math.round(rect.top+rect.height*y)]);});
  for(const pos of taps)await phone.touchscreen.tap(...pos);
  await phone.waitForFunction(()=>portal.map.getSource('measurement').serialize().data.features.filter(f=>f.geometry.type==='Point').length===4);
  ok((await phone.locator('#measure-text').innerText()).includes('m²')&&!errors.length,'A touch-enabled mobile browser draws and measures four tapped corners');
  await phone.screenshot({path:path.join(qa.out,'measure-touch-phone-zh.png')});await phone.locator('#measure-card [data-interface-close]').tap();
  ok(await phone.evaluate(()=>portal.getTool()==='explore'&&!portal.map.getSource('measurement').serialize().data.features.length),'A touchscreen tap on Done restores map navigation');
 }finally{await mobile.close();}
 ok(!qa.errors.length,'Map measurement completes without uncaught browser errors');
 fs.writeFileSync(path.join(qa.out,'map-measurement.json'),JSON.stringify({checks:qa.checks,referenceArea,perimeter},null,2));
};
