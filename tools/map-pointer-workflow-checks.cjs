const fs = require('node:fs');
const path = require('node:path');

module.exports = async qa => {
  const p=qa.page;
  await qa.open('?empty=1#base=blank');
  const probe = () => p.evaluate(async()=>{
    const map=portal.map, readout=document.querySelector('#coordinates');
    let queries=0, writes=0;
    const original=map.queryRenderedFeatures;
    map.queryRenderedFeatures=function(...args){queries++;return original.apply(this,args);};
    const observer=new MutationObserver(rows=>writes+=rows.length);
    observer.observe(readout,{childList:true,attributes:true});
    try {
      for(let i=0;i<12;i++){
        const point={x:150+i,y:160+i};
        map.fire('mousemove',{point,lngLat:map.unproject([point.x,point.y])});
      }
      await new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)));
      return {queries,writes,text:readout.textContent,point:map.unproject([161,171]).wrap().toArray()};
    } finally {observer.disconnect();map.queryRenderedFeatures=original;}
  });
  const empty=await probe();
  qa.ok(empty.queries===0,'Pointer movement with no demo or address performs no hidden-layer picking');
  qa.ok(empty.writes===1 && empty.text===empty.point.map(n=>n.toFixed(5)+'°').join(', '),'A burst of pointer input displays the final longitude and latitude with one coordinate readout change');

  await p.evaluate(()=>PortalCRS.set('EPSG:3857'));
  const projected=await probe();
  const expected=await p.evaluate(point=>PortalCRS.fromWGS84(point).map(n=>n.toFixed(2)).join(', '),projected.point);
  qa.ok(projected.text===expected && projected.writes<=1,'The status bar preserves projected coordinates and avoids redundant writes');

  await p.evaluate(()=>{
    const result=PortalExplorer.parseAddress({result:{addressMatches:[{matchedAddress:'Test address',coordinates:{x:-77.06,y:38.91}}]}},'Test address');
    PortalExplorer.navigate(result[0].action);
  });
  await p.waitForFunction(()=>!portal.map.isMoving() && portal.map.isSourceLoaded('explorer-address-location'));
  const screen=await p.evaluate(()=>{
    const point=portal.map.project(PortalExplorer.metadata().coordinates);
    const b=portal.map.getCanvas().getBoundingClientRect();
    return [b.left+point.x,b.top+point.y];
  });
  await p.mouse.move(screen[0]-35,screen[1]+40);
  await p.mouse.move(...screen);
  await p.locator('.maplibregl-popup-content').filter({hasText:'Approximate address location'}).waitFor();
  qa.ok(true,'Hovering an active address marker still identifies it as an approximate Census location');
  await p.evaluate(()=>PortalExplorer.clearLocation());
  qa.ok(await p.locator('.maplibregl-popup-content').filter({hasText:'Approximate address location'}).count()===0,'Clearing the address closes its tooltip');
  qa.ok((await probe()).queries===0,'Removing the location detaches its two feature queries');
  await p.evaluate(()=>{
    portal.setTool('coordinates');
    portal.map.fire('mousemove',{point:{x:100,y:100},lngLat:portal.map.getCenter()});
  });
  qa.ok(await p.locator('.maplibregl-canvas').evaluate(canvas=>canvas.style.cursor==='crosshair'),'The map pointer keeps the active coordinate-picking cursor');
  await p.keyboard.press('Escape');
  fs.writeFileSync(path.join(qa.out,'pointer.json'),JSON.stringify({empty,projected},null,2));
};
