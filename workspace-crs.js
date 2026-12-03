/* Coordinate conversion for import, readouts and exports. Rendering stays in Web Mercator. */
(function () {
  'use strict';
  const WGS84='EPSG:4326', STORAGE='us-buildings-crs-v1';
  let selected=WGS84, lastPoint=null, attached=false;
  const $=s=>document.querySelector(s);
  const normalize=code=>{const s=String(code||WGS84).trim();return /^\d+$/.test(s)?'EPSG:'+s:/^epsg:\d+$/i.test(s)?s.toUpperCase():/^(WGS84|CRS:84)$/i.test(s)?WGS84:s;};
  function library(){if(typeof globalThis.proj4!=='function')throw Error('The coordinate conversion library has not loaded.');return globalThis.proj4;}
  function horizontalProjection(p,key){
    let parsed;if(key.startsWith('+')){
      // Proj4js parses repeated +proj tokens as the final one, rather than a
      // PROJ pipeline. A chain must not sneak through as its last 2D step.
      const tokens=key.split('+').map(s=>s.trim());if(tokens.filter(t=>/^proj=/i.test(t)).length!==1||tokens.some(t=>/^(?:proj=pipeline|step)$/i.test(t)))throw Error('Projection pipelines are not supported by this horizontal coordinate tool. Reproject the source to a horizontal 2D CRS first.');
      const temporary='__us_buildings_horizontal_crs_check__',existed=Object.prototype.hasOwnProperty.call(p.defs,temporary),previous=p.defs(temporary);
      try{p.defs(temporary,key);parsed=p.defs(temporary);}finally{if(existed)p.defs(temporary,previous);else delete p.defs[temporary];}
    }else parsed=p.defs(key);
    const check=projection=>{if(projection&&Object.prototype.hasOwnProperty.call(projection,'step'))throw Error('Projection pipelines are not supported by this horizontal coordinate tool. Reproject the source to a horizontal 2D CRS first.');const name=String(projection?.projName||'').toLowerCase().replace(/[\s_-]/g,'');if(['geocent','geocentric','topocent','topocentric','cart'].includes(name))throw Error('This workspace does not support this 3D coordinate conversion. Reproject geocentric / topocentric data to a horizontal CRS first.');};
    check(parsed);check(new p.Proj(key));
  }
  function definition(code=WGS84){
    const p=library(),key=normalize(code),utm=/^EPSG:(326|327)(\d\d)$/.exec(key);
    if(utm){const zone=Number(utm[2]);if(zone<1||zone>60)throw Error('UTM zone must be between 1 and 60.');if(!p.defs(key))p.defs(key,'+proj=utm +zone='+zone+(utm[1]==='327'?' +south':'')+' +datum=WGS84 +units=m +no_defs');}
    if(key.startsWith('+')){if(!/(?:^|\s)\+proj=/.test(key))throw Error('Enter a complete PROJ definition beginning with +proj=.');if(key.length>4000)throw Error('The custom CRS definition is too long.');try{horizontalProjection(p,key);}catch(e){throw Error('Invalid custom CRS: '+(e.message||e));}return key;}
    if(!p.defs(key))throw Error('Unknown CRS '+key+'. Use EPSG:4326, EPSG:3857, a WGS84 UTM code, or a custom PROJ definition.');
    horizontalProjection(p,key);
    return key;
  }
  function point(value){if(!Array.isArray(value)||value.length<2||!Number.isFinite(value[0])||!Number.isFinite(value[1]))throw Error('Coordinates must be finite numbers in x, y order.');return value;}
  function convert(coords,from=WGS84,to=WGS84){
    point(coords);const source=definition(from),target=definition(to);
    if(source===WGS84&&(Math.abs(coords[0])>180||Math.abs(coords[1])>90))throw Error('EPSG:4326 expects longitude and latitude, in that order. Check the source CRS.');
    if(target==='EPSG:3857'&&source===WGS84&&Math.abs(coords[1])>85.05112878)throw Error('This latitude is outside the Web Mercator display range.');
    let result;try{result=source===target?coords.slice(0,2):library()(source,target,coords.slice(0,2));}catch(e){throw Error('Coordinate conversion failed: '+(e.message||e));}
    point(result);if(target===WGS84&&(Math.abs(result[0])>180.0000001||Math.abs(result[1])>90.0000001))throw Error('The source CRS produced invalid longitude / latitude.');
    return [result[0],result[1],...coords.slice(2)];
  }
  function transformGeoJSON(input,from=WGS84,to=WGS84){
    definition(from);definition(to);const data=JSON.parse(JSON.stringify(input));let positions=0;
    function coordinates(c){if(!Array.isArray(c))throw Error('Invalid geometry coordinates.');if(typeof c[0]==='number'){if(++positions>1000000)throw Error('Coordinate conversion is limited to one million positions.');return convert(c,from,to);}return c.map(coordinates);}
    function visit(obj){if(!obj||typeof obj!=='object')throw Error('Choose a GeoJSON object.');delete obj.bbox;
      if(obj.type==='FeatureCollection'){if(!Array.isArray(obj.features))throw Error('Invalid feature collection.');obj.features.forEach(visit);}
      else if(obj.type==='Feature'){if(obj.geometry!==null)visit(obj.geometry);}
      else if(obj.type==='GeometryCollection'){if(!Array.isArray(obj.geometries))throw Error('Invalid geometry collection.');obj.geometries.forEach(visit);}
      else if(['Point','MultiPoint','LineString','MultiLineString','Polygon','MultiPolygon'].includes(obj.type))obj.coordinates=coordinates(obj.coordinates);
      else throw Error('Unsupported GeoJSON type: '+obj.type);
    }
    visit(data);delete data.crs;return data;
  }
  function label(code=selected){const key=normalize(code);if(key.startsWith('+'))return 'Custom CRS';const utm=/^EPSG:(326|327)(\d\d)$/.exec(key);return utm?'WGS84 / UTM '+Number(utm[2])+(utm[1]==='327'?'S':'N')+' · '+key:key===WGS84?'WGS84 · EPSG:4326':key==='EPSG:3857'?'Web Mercator · EPSG:3857':key;}
  function format(lngLat,code=selected){const c=convert(lngLat,WGS84,code);return normalize(code)===WGS84?c[0].toFixed(5)+'°, '+c[1].toFixed(5)+'°':c[0].toFixed(2)+', '+c[1].toFixed(2);}
  function update() {
    const readout = $('#coordinates'), crsLabel = $('#workspace-crs-label');
    const name = label();
    if(crsLabel){
      const text = selected.startsWith('+') ? 'Custom CRS' : selected;
      const title = name+' · coordinate readout / export CRS; map renders in EPSG:3857';
      if(crsLabel.textContent !== text) crsLabel.textContent = text;
      if(crsLabel.title !== title) crsLabel.title = title;
    }
    if (!readout || !lastPoint) return;
    let text, title;
    try {
      text = selected === WGS84 ? lastPoint[0].toFixed(5)+'°, '+lastPoint[1].toFixed(5)+'°' : format(lastPoint);
      title = name+' · x / y';
    } catch(error) {
      text = 'Outside selected CRS';
      title = error.message;
    }
    if(readout.textContent !== text) readout.textContent = text;
    if(readout.title !== title) readout.title = title;
  }
  function set(code){selected=definition(code);try{if(!globalThis.PortalReadOnlyMode)localStorage.setItem(STORAGE,selected);}catch(e){}update();document.dispatchEvent(new CustomEvent('portal-crs-changed',{detail:{code:selected}}));return selected;}
  function init() {
    if (attached || !globalThis.portal?.map) return;
    attached = true;
    try {
      const saved = globalThis.PortalReadOnlyMode ? null : localStorage.getItem(STORAGE);
      if(saved) selected = definition(saved);
    } catch { selected = WGS84; }
    const map = portal.map;
    let frame;
    const storePoint = point => {
      const lng = point.lng < -180 || point.lng > 180 ? ((point.lng+180)%360+360)%360-180 : point.lng;
      lastPoint = [lng,point.lat];
    };
    storePoint(map.getCenter());
    update();
    map.on('mousemove', e => {
      storePoint(e.lngLat);
      if (!frame) frame = requestAnimationFrame(() => { frame = 0; update(); });
    });
    map.on('moveend', () => { storePoint(map.getCenter()); update(); });
  }
  function settings(){
    let dialog=$('#workspace-settings-dialog');if(!dialog){dialog=document.createElement('dialog');dialog.id='workspace-settings-dialog';dialog.className='workspace-dialog composer-dialog';dialog.setAttribute('aria-labelledby','workspace-settings-title');dialog.innerHTML='<header class="composer-heading"><div><span class="composer-kicker" data-i18n>WORKSPACE</span><h2 id="workspace-settings-title" data-i18n>Settings</h2></div><button type="button" data-close-settings aria-label="Close settings" data-i18n-aria-label>×</button></header><div class="composer-form"><button type="button" data-device-settings data-device-tab="storage" data-i18n>Files, cache &amp; local engine</button></div><form id="workspace-crs-form" class="composer-form"><label data-i18n>Coordinate readout &amp; export CRS<select id="workspace-crs-preset"><option value="EPSG:4326">WGS84 · longitude / latitude</option><option value="EPSG:3857">Web Mercator · metres</option><option value="utm">WGS84 / UTM</option><option value="custom" data-i18n>Custom PROJ definition</option></select></label><div id="workspace-utm-fields" class="composer-row" hidden><label data-i18n>Zone<input id="workspace-utm-zone" type="number" min="1" max="60" value="17" required></label><label data-i18n>Hemisphere<select id="workspace-utm-hemisphere"><option value="north" data-i18n>North</option><option value="south" data-i18n>South</option></select></label></div><label id="workspace-custom-field" hidden>PROJ definition<textarea id="workspace-custom-proj" rows="3" spellcheck="false" placeholder="+proj=utm +zone=17 +datum=WGS84 +units=m +no_defs"></textarea></label><p class="composer-note" data-i18n>The map renders in EPSG:3857. This setting converts coordinate readouts and data exports. Each imported file keeps its own declared source CRS. Area and distance analysis use geodesic calculations.</p><p class="composer-note">Coordinates use x / y order: longitude / latitude for WGS84; easting / northing for projected data. Custom transformations requiring grid files need those grids and are not supplied by this browser workspace.</p><div id="workspace-crs-example" class="composer-scope" data-i18n-system></div><p id="workspace-settings-message" role="status" aria-live="polite" data-i18n-system></p><div class="composer-actions"><button type="submit" class="composer-primary" data-i18n>Apply CRS</button><button type="button" data-reset-crs data-i18n>Reset to WGS84</button></div></form>';document.body.append(dialog);
      dialog.querySelector('[data-close-settings]').onclick=()=>dialog.close();const preset=$('#workspace-crs-preset');preset.onchange=()=>{$('#workspace-utm-fields').hidden=preset.value!=='utm';$('#workspace-custom-field').hidden=preset.value!=='custom';$('#workspace-utm-zone').disabled=preset.value!=='utm';};
      $('#workspace-crs-form').onsubmit=e=>{e.preventDefault();try{let code=preset.value;if(code==='utm'){const zone=Number($('#workspace-utm-zone').value);if(!Number.isInteger(zone)||zone<1||zone>60)throw Error('Choose a UTM zone between 1 and 60.');code='EPSG:'+($('#workspace-utm-hemisphere').value==='south'?'327':'326')+String(zone).padStart(2,'0');}else if(code==='custom')code=$('#workspace-custom-proj').value.trim();set(code);$('#workspace-settings-message').textContent='Coordinate readouts and default exports now use '+label()+'.';$('#workspace-settings-message').className='';example();}catch(err){$('#workspace-settings-message').textContent=err.message;$('#workspace-settings-message').className='composer-error';}};
      dialog.querySelector('[data-reset-crs]').onclick=()=>{set(WGS84);preset.value=WGS84;preset.onchange();example();$('#workspace-settings-message').textContent='Using WGS84 longitude / latitude.';};
    }
    const utm=/^EPSG:(326|327)(\d\d)$/.exec(selected),preset=$('#workspace-crs-preset');preset.value=utm?'utm':selected.startsWith('+')?'custom':selected;if(utm){$('#workspace-utm-zone').value=Number(utm[2]);$('#workspace-utm-hemisphere').value=utm[1]==='327'?'south':'north';}if(selected.startsWith('+'))$('#workspace-custom-proj').value=selected;preset.onchange();$('#workspace-settings-message').textContent='';example();if(!dialog.open)dialog.showModal();
  }
  function example(){const p=lastPoint||[-77.071,38.912];try{$('#workspace-crs-example').textContent='Map position: '+format(p)+' · '+label();}catch(e){$('#workspace-crs-example').textContent=e.message;}}
  let coordinateDialog, coordinatePoint, coordinateOrigin;
  const ui = text => globalThis.PortalI18n?.t(text) || text;

  function updateCoordinatePair() {
    const target = $('#coordinate-reference').value;
    const output = $('#coordinate-pair'), copy = $('#copy-coordinate-pair');
    try {
      const values = convert(coordinatePoint, WGS84, target);
      const projection = library();
      const geographic = target === WGS84 || new projection.Proj(target).projName === 'longlat';
      $('#coordinate-axis').textContent = ui(geographic ? 'Longitude, latitude' : 'X, Y in the selected coordinate system');
      output.value = values.slice(0, 2).map(n => n.toFixed(geographic ? 6 : 2)).join(', ');
      $('#coordinate-feedback').textContent = '';
      copy.disabled = false;
    } catch {
      output.value = '';
      $('#coordinate-feedback').textContent = ui('This point is outside the selected coordinate system. Choose WGS84 to copy it.');
      copy.disabled = true;
    }
  }

  function openCoordinates(location, invoker) {
    if (!globalThis.portal?.ready || globalThis.PortalReadOnlyMode) return;
    const map = portal.map;
    const point = location || map.getCenter();
    const {lng, lat} = point.wrap();
    coordinatePoint = [lng, lat];
    coordinateOrigin = invoker || map.getCanvas();
    if (!coordinateDialog) {
      coordinateDialog = document.createElement('dialog');
      coordinateDialog.id = 'map-coordinates-dialog';
      coordinateDialog.className = 'workspace-dialog composer-dialog';
      coordinateDialog.setAttribute('aria-labelledby','map-coordinates-title');
      coordinateDialog.innerHTML = `<header class="composer-heading"><h2 id="map-coordinates-title" data-i18n>Get map coordinates</h2><button type="button" data-close-coordinates aria-label="Close" data-i18n-aria-label>×</button></header>
        <div class="composer-form"><p id="coordinate-location"></p>
          <label id="coordinate-reference-label"><span data-i18n>Coordinate system</span><select id="coordinate-reference"></select></label>
          <span id="coordinate-single-reference" hidden></span>
          <label><span id="coordinate-axis"></span><input type="text" id="coordinate-pair" readonly spellcheck="false"></label>
          <div class="coordinate-actions"><button type="button" class="accent" id="copy-coordinate-pair" data-i18n>Copy coordinates</button><button type="button" data-pick-coordinate data-i18n>Choose a point on the map</button></div>
          <p id="coordinate-feedback" role="status"></p></div>`;
      document.body.append(coordinateDialog);
      $('[data-close-coordinates]').onclick = () => coordinateDialog.close();
      $('#coordinate-reference').onchange = updateCoordinatePair;
      $('[data-pick-coordinate]').onclick = () => {
        coordinateDialog.close();
        portal.setTool('coordinates');
        map.getCanvas().focus({preventScroll:true});
      };
      $('#copy-coordinate-pair').onclick = async () => {
        const output = $('#coordinate-pair'), value = output.value;
        try {
          await navigator.clipboard.writeText(value);
          if (coordinateDialog.open && output.value === value) $('#coordinate-feedback').textContent = ui('Coordinates copied.');
        } catch {
          if (!coordinateDialog.open || output.value !== value) return;
          output.focus();
          output.select();
          $('#coordinate-feedback').textContent = ui('Coordinates selected. Use Copy on your device.');
        }
      };
      coordinateDialog.addEventListener('close', () => {
        if (coordinateDialog.open || portal.getTool() === 'coordinates') return;
        (coordinateOrigin?.getClientRects().length ? coordinateOrigin : map.getCanvas()).focus({preventScroll:true});
      });
    }
    const reference = $('#coordinate-reference');
    reference.replaceChildren(new Option(label(WGS84), WGS84));
    if (selected !== WGS84) reference.add(new Option(label(selected), selected));
    reference.value = selected;
    $('#coordinate-reference-label').hidden = selected === WGS84;
    $('#coordinate-single-reference').hidden = selected !== WGS84;
    $('#coordinate-single-reference').textContent = label(WGS84);
    $('#coordinate-location').textContent = ui(location ? 'Coordinates of the point you chose.' : 'Coordinates of the current map center.');
    updateCoordinatePair();
    globalThis.PortalI18n?.refresh(coordinateDialog);
    if (!coordinateDialog.open) coordinateDialog.showModal();
    $('#copy-coordinate-pair').focus();
  }
  globalThis.PortalMapCoordinates = {open:openCoordinates};
  document.addEventListener('click', event => {
    const button = event.target.closest('[data-map-coordinates]');
    if (button) openCoordinates(null, button);
  });
  document.addEventListener('portal-ready', () => {
    if (globalThis.PortalReadOnlyMode) return;
    portal.map.on('contextmenu', event => {
      if (portal.getTool() !== 'explore' || globalThis.PortalGISSelection?.active || globalThis.PortalDraw?.active) return;
      event.preventDefault();
      event.originalEvent?.preventDefault();
      openCoordinates(event.lngLat);
    });
  });
  globalThis.PortalCRS={definition,normalize,convert,toWGS84:(coords,source=WGS84)=>convert(coords,source,WGS84),fromWGS84:(coords,target=selected)=>convert(coords,WGS84,target),transformGeoJSON,set,get:()=>selected,label,format,init};
  globalThis.PortalSettings={open:settings};
  document.addEventListener('portal-ready',init);if(globalThis.portal?.ready)init();
})();
