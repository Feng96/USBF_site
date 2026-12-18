/* Both runs use the installed engine and the same on-disk browser profile. */
const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');
const playwright = require(process.env.PLAYWRIGHT_PATH || 'playwright');
const [phase, engine, site, profile, report] = process.argv.slice(2);
const input = JSON.parse(fs.readFileSync(0, 'utf8'));
const results = {phase, checks:[]};
let context;

async function checkEmptyDCSource(page){
  const bounds=[-40.001,33.999,-39.999,34.001], started=Date.now();
  results.dcGovernment={provider:'dc-government',bounds};
  try{
    const result=await page.evaluate(async ([w,s,e,n])=>{
      const api=window.PortalNativeEngine;
      const scope={label:'DC source acceptance offshore',crs:'EPSG:4326',geometry:{type:'Polygon',coordinates:[[[w,s],[e,s],[e,n],[w,n],[w,s]]]}};
      let job=await api.create({schema:1,operation:'load',inputs:[{kind:'provider',providerId:'dc-government'}],scope},{timeout:45000});
      const deadline=Date.now()+60000;
      while(['queued','running','pending'].includes(job.status)&&Date.now()<deadline){
        await new Promise(done=>setTimeout(done,500));
        job=await api.job(job.id);
      }
      if(job.status!=='completed')throw Error('Local task '+job.status+': '+(job.error||job.phase||'no status detail'));
      const table=await api.table(job.id,0,1);
      return {rows:job.result?.rows,complete:job.coverage?.requestComplete,fields:table.columns.map(c=>c.name),tableRows:table.rows.length,sha256:job.result?.sha256};
    },bounds);
    Object.assign(results.dcGovernment,result,{ms:Date.now()-started});
    assert.equal(result.rows,0);assert.equal(result.complete,true);assert.equal(result.tableRows,0);
    assert.ok(result.fields.includes('OBJECTID'));assert.match(result.sha256,/^[a-f0-9]{64}$/);
    results.checks.push('The installed Linux engine completed a real DC government offshore query with zero rows and the original typed schema.');
  }catch(error){
    results.dcGovernment.error=error.message;
    const url=new URL('https://maps2.dcgis.dc.gov/dcgis/rest/services/DCGIS_DATA/Facility_and_Structure/MapServer/1/query');
    url.search=new URLSearchParams({where:'1=1',geometry:bounds.join(','),geometryType:'esriGeometryEnvelope',inSR:'4326',spatialRel:'esriSpatialRelIntersects',returnCountOnly:'true',f:'json'});
    try{
      const response=await fetch(url,{signal:AbortSignal.timeout(10000)});
      const data=await response.json();
      results.dcGovernment.officialProbe={status:response.status,count:data.count,error:data.error?.message};
    }catch(cause){results.dcGovernment.officialProbe={error:cause.message};}
    throw Error('Published engine DC source check failed. '+error.message+' Official probe '+JSON.stringify(results.dcGovernment.officialProbe));
  }
}

async function browserOnlyJourney(page){
  await page.locator('[data-engine-browser-recovery] [data-ds-action=browser-guide]').click();
  await page.locator('#task-guides-dialog [data-workflow=count]').click();
  const guideAction=name=>page.locator('[data-guide-action="'+name+'"]:visible').first();
  await guideAction('import').click();
  const points=[0,1,2].map(i=>({type:'Feature',properties:{source_id:'browser-'+i},geometry:{type:'Point',coordinates:[-77.04+i*.001,38.91]}}));
  await page.locator('#data-file').setInputFiles({name:'browser-example.geojson',mimeType:'application/geo+json',buffer:Buffer.from(JSON.stringify({type:'FeatureCollection',features:points}))});
  await page.locator('#data-local-form [type=submit]').click();
  await page.waitForFunction(()=>Array.from(PortalLayers.layers.values()).some(l=>l.cfg.name.includes('browser-example')));
  const back=page.locator('dialog[open] [data-guide-return]');
  if(await back.count())await back.last().click();else await page.locator('[data-workflow-resume]').click();
  await guideAction('use-file').click();
  const next=page.locator('[data-workflow-next]');
  await next.click();await page.locator('[data-workflow-run]').click();
  await page.waitForFunction(()=>document.querySelector('[data-workflow-result] dd')?.textContent==='3');
  await next.click();await page.locator('[data-workflow-reviewed]').check();await next.click();
  await guideAction('save').click();
  await page.waitForFunction(()=>PortalProjects.current.revision>0&&!PortalProjects.busy&&!PortalProjects.dirty);
  await page.locator('[data-workflow-finish]').click();
  await page.locator('[data-workflow-finished]').waitFor();
}

function isWebKitHealthDiagnostic(error,endpoint){
  // Playwright's WebKit adapter splits console errors at the first colon and
  // discards the next character, even when that colon belongs to "http://".
  const original=error.name==='Fetch API cannot load http'
    ? 'Fetch API cannot load http://'+String(error.message).replace(/^\/{1,2}/,'')
    : String(error.message);
  const prefix='Fetch API cannot load '+endpoint+'/v1/health ';
  if(!original.startsWith(prefix))return false;
  return /^due to (?:access control checks|mixed content)\.?$/i.test(original.slice(prefix.length).trim());
}

async function verifyWebKitRecovery(page,url,signals){
  // Browser automation never relaxes mixed-content, certificate or CORS policy.
  // Distinguish a refusal on the HTTPS page from a stopped engine or invalid code.
  assert.equal(phase,'create');assert.equal(url.protocol,'https:');
  const endpoint=new URL(input.endpoint);assert.equal(endpoint.protocol,'http:');assert.equal(endpoint.hostname,'127.0.0.1');
  const health=new URL('/v1/health',endpoint).href;
  const r=await fetch(health,{headers:{Origin:url.origin},signal:AbortSignal.timeout(8000),redirect:'error'});
  assert.equal(r.status,200);assert.equal(r.headers.get('Access-Control-Allow-Origin'),url.origin);
  assert.equal((await r.json()).service,'USBF Local Engine');
  const visibleGuide=page.locator('[data-engine-browser-recovery]');
  await visibleGuide.waitFor();assert.match(await visibleGuide.textContent(),/Chrome.*Edge/);
  assert.equal(await page.evaluate(()=>isSecureContext&&!PortalNativeEngine.status().paired&&!PortalNativeEngine.status().connected),true);
  // Check the top-level navigation in the same unmodified browser. This request
  // carries no code, token or private data and cannot complete native pairing.
  const diagnostic=await context.newPage();
  try{
    const navigation=await diagnostic.goto(health,{waitUntil:'domcontentloaded'});
    assert.equal(navigation.status(),200);assert.equal((await navigation.json()).service,'USBF Local Engine');
  }finally{await diagnostic.close();}
  assert.equal(signals.pageHealthResponse,false,'A normal response to the site health request requires investigation.');
  // WebKit may reject the fetch before sending a request to the network process.
  // Independent scope diagnostics: HTTP engine and its exact-origin CORS are
  // healthy, and the browser can navigate to health but its secure-page fetch fails.
  results.loopbackEvidence={verifiedEngineHealth:true,exactOriginCors:true,topLevelWebKitHealth:true,securePageHealthFailed:true,mixedContentMessage:signals.mixedContent,healthFetchDiagnostics:signals.healthDiagnostics};
  results.checks.push('The secure public page could not read loopback health; the same healthy installed engine was reachable by top-level WebKit navigation with the correct CORS origin.');
  await page.bringToFront();await browserOnlyJourney(page);
  results.checks.push('The displayed browser recovery action opened the guide; importing three records, counting, reviewing and saving the browser Project completed.');
  results.outcome='browser-only-webkit-loopback-blocked';
}

async function run() {
  const url = new URL(site.endsWith('/') ? site : site+'/');
  if(engine==='msedge' && url.protocol==='https:' && phase==='create'){
    assert.equal(url.origin,'https://feng96.github.io');
    // Chromium stores a normal top-level site permission under this preference.
    // Seed only the new CI profile; the second browser session reuses the same one.
    const folder=path.join(profile,'Default');
    fs.mkdirSync(folder,{recursive:true});
    const pattern=url.origin+':443,*';
    const permission={profile:{content_settings:{exceptions:{loopback_network:{[pattern]:{setting:1}}}}}};
    fs.writeFileSync(path.join(folder,'Preferences'),JSON.stringify(permission),{flag:'wx'});
  }
  const driver = engine === 'webkit' ? playwright.webkit : playwright.chromium;
  const chromium = driver === playwright.chromium;
  context = await driver.launchPersistentContext(profile, {
    headless:true, viewport:{width:1360,height:920},
    ...(engine === 'msedge' ? {channel:'msedge'} : {}),
    ...(chromium && process.env.PORTAL_CHROMIUM_PATH ? {executablePath:process.env.PORTAL_CHROMIUM_PATH} : {}),
    ...(chromium ? {args:['--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader']} : {})
  });
  if(chromium && engine!=='msedge' && url.protocol==='https:')await context.grantPermissions(['local-network-access'],{origin:url.origin});
  url.search='?empty=1';url.hash='base=blank';
  const page = context.pages()[0] || await context.newPage();
  const errors = [],signals={mixedContent:false,pageHealthResponse:false,healthDiagnostics:0};
  let pairingProbe=false;
  page.on('pageerror',err=>{
    if(pairingProbe&&isWebKitHealthDiagnostic(err,input.endpoint))signals.healthDiagnostics++;
    else errors.push(err.name);
  });
  page.setDefaultTimeout(60000);
  await page.goto(url.href,{waitUntil:'domcontentloaded'});
  await page.waitForFunction(()=>window.portal?.ready&&window.PortalProjects&&window.PortalTasks);
  results.browserVersion = context.browser()?.version() || await page.evaluate(()=>navigator.userAgent);
  if(engine==='msedge'){
    const requests={};
    results.edgePairing={requests};
    if(url.protocol==='https:'){
      results.edgePairing.permissionBefore=await page.evaluate(async()=>{
        try{return (await navigator.permissions.query({name:'loopback-network'})).state;}catch{return 'unavailable';}
      });
    }
    function route(request){
      const u=new URL(request.url());
      return u.origin===input.endpoint&&['/v1/health','/v1/pair','/v1/status'].includes(u.pathname)?u.pathname:null;
    }
    page.on('response',response=>{const key=route(response.request());if(key)requests[key]=response.status();});
    page.on('requestfailed',request=>{const key=route(request);if(key)requests[key]=request.failure()?.errorText?.match(/net::ERR_[A-Z_]+/)?.[0]||'request failed';});
  }
  if(phase==='resume') {
    await page.locator('.workspace-resume-project').waitFor();
    assert.match(await page.locator('.workspace-resume-project').textContent(), /Installer acceptance Project/);
    assert.equal(await page.evaluate(()=>PortalNativeEngine.status().paired),false);
    results.checks.push('Fresh browser session found the named saved Project and required a fresh pairing.');
  }
  const menu=page.locator('#toolbar-project-trigger');
  if(!await menu.isVisible())await page.locator('#workspace-tools-toggle').click();
  await menu.click();
  await page.locator('#toolbar-project-menu [data-device-settings]:not([data-device-tab])').click();
  await page.locator('[data-ds-tab=engine]').click();
  await page.locator('#device-engine-address').fill(input.endpoint);
  // Never allow a Playwright action trace containing this one-use code into CI logs.
  try { await page.locator('#device-engine-code').fill(input.code); }
  catch { throw Error('The pairing-code input could not be filled.'); }
  pairingProbe=engine==='webkit'&&url.protocol==='https:'&&phase==='create';
  page.on('console',message=>{
    const text=message.text();
    if(text.includes(input.endpoint)&&/mixed content|not allowed to (?:display|run|load) insecure content|blocked.*insecure resource/i.test(text))signals.mixedContent=true;
  });
  page.on('response',r=>{if(r.url()===input.endpoint+'/v1/health')signals.pageHealthResponse=true;});
  if(engine==='msedge'){
    assert.ok(await page.locator('#device-engine-address').inputValue()===input.endpoint,'Engine address changed before pairing.');
    assert.ok(await page.locator('#device-engine-code').inputValue()===input.code,'Pairing input changed before submission.');
  }
  await page.locator('[data-ds-action=native-pair]').click();
  if(engine==='msedge'){
    await page.waitForFunction(()=>PortalNativeEngine.status().connected||PortalNativeEngine.status().error||document.querySelector('#device-settings-message.device-error')?.textContent);
    const state=await page.evaluate(()=>({connected:PortalNativeEngine.status().connected,message:PortalNativeEngine.status().error||document.querySelector('#device-settings-message.device-error')?.textContent||''}));
    results.edgePairing.permissionAfter=await page.evaluate(async()=>{
      try{return (await navigator.permissions.query({name:'loopback-network'})).state;}catch{return 'unavailable';}
    });
    if(!state.connected){
      results.edgePairing.reason=/invalid or expired/i.test(state.message)?'desktop code rejected':/permission|allow local network|loopback access/i.test(state.message)?'network permission':/local engine did not respond/i.test(state.message)?'engine timed out':'connection failed';
      throw Error('Edge pairing failed: '+results.edgePairing.reason);
    }
  }
  if(engine==='webkit'&&url.protocol==='https:'&&phase==='create'){
    await page.waitForFunction(()=>PortalNativeEngine.status().connected||PortalNativeEngine.status().browserRecovery==='webkit-loopback');
    pairingProbe=false;
    if(!await page.evaluate(()=>PortalNativeEngine.status().connected)){
      await verifyWebKitRecovery(page,url,signals);
      assert.deepEqual(errors,[]);
      return;
    }
  }
  assert.equal(signals.healthDiagnostics,0,'Unexpected failed loopback health check on a paired native journey.');
  await page.locator('[data-ds-action=native-tasks]').waitFor();
  const version=await page.evaluate(()=>PortalNativeEngine.status().information?.build?.version);
  assert.equal(version,input.releaseVersion);
  const hasKey=await page.evaluate(()=>PortalNativeEngine.status().information?.capabilities?.worldview);
  assert.equal(hasKey,false,'The installed WorldView integration must start disabled on a clean machine.');
  results.checks.push('The new runtime reports WorldView support without making a paid imagery request.');
  await page.evaluate(()=>PortalWorkspaceHelp.open());
  const diagnostic=JSON.parse(await page.locator('[data-help-diagnostic]').textContent());
  assert.equal(diagnostic.localEngineConnected,true);
  assert.equal(diagnostic.localEngineVersion,input.releaseVersion);
  await page.keyboard.press('Escape');
  results.checks.push('Help reports the exact installed build for reproducible feedback.');

  results.checks.push('The browser paired with the installed executable and verified the released version.');
  if(phase==='create'&&engine==='chromium'&&process.platform==='linux')await checkEmptyDCSource(page);
  if(phase==='create') {
    await page.locator('[data-ds-action=native-tasks]').click();
    await page.locator('[data-task-action=new-native]').click();
    await page.locator('#native-task-operation').selectOption('load');
    await page.locator('#native-task-paths').fill('Files/acceptance-buildings.geojson');
    await page.locator('#native-task-form button[type=submit]').click();
    await page.locator('[data-task-action=start-native]').click();
    await page.locator('[data-task-action=add-result]').waitFor({timeout:150000});
    await page.locator('[data-task-action=add-result]').click();
    await page.waitForFunction(()=>PortalLayers.active?.cfg?.nativeSource?.recordCount===3);
    results.checks.push('A real native file task completed; its three records were added to analysis layers.');
  } else {
    await page.getByRole('button',{name:'Close settings',exact:true}).click();
    await page.locator('.workspace-resume-project').click();
    await page.waitForFunction(()=>!PortalProjects.busy&&PortalProjects.current.name==='Installer acceptance Project'&&PortalLayers.active?.cfg?.nativeSource?.recordCount===3);
    results.checks.push('Explicit resume reopened the Project and reconnected its saved native file.');
  }
  const identity=await page.evaluate(()=>{
    const n=PortalLayers.active.cfg.nativeSource;
    return {jobId:n.jobId,workspaceId:n.workspaceId,path:n.path,sha256:n.sha256};
  });
  assert.ok(identity.jobId&&identity.workspaceId&&identity.path&&/^[a-f0-9]{64}$/i.test(identity.sha256));
  results.identity=identity;
  const row=page.locator('[data-layer-content-section=analysis] [data-added-row]').filter({has:page.locator('[data-layer-activate]')}).first();
  await row.locator('.layer-purpose-actions [data-layer-action=table]').click();
  await page.waitForFunction(()=>document.querySelectorAll('#native-result-table tbody tr').length===3);
  const table=await page.locator('#native-result-table tbody').innerText();
  for(const value of ['sample-a','sample-b','sample-c'])assert.ok(table.includes(value), 'Native table preserves original IDs');
  await page.locator('[data-native-table-close]').click();
  results.checks.push('The native attribute table returned all three original IDs.');
  if(phase==='create') {
    await page.locator('#workspace-document').click();
    await page.locator('#project-name').fill('Installer acceptance Project');
    await page.locator('#project-save-button').click();
    await page.waitForFunction(()=>PortalProjects.current.revision===1&&!PortalProjects.busy&&!PortalProjects.dirty);
    results.checks.push('Save wrote the Project to the persistent browser profile.');
  }
  assert.deepEqual(errors,[]);
  results.checks.push('No uncaught browser exception.');
  results.outcome='completed-native-journey';
}
(async()=>{
  try { await run(); }
  catch (error) { process.exitCode=1;results.error=String(error.message).split(input.code).join('[removed]').slice(0,3000); }
  finally {
    if(context)await context.close();
    fs.writeFileSync(path.resolve(report),JSON.stringify(results,null,2));
    delete results.identity;
    console.log(JSON.stringify(results));
  }
})().catch(()=>{ console.error('Browser acceptance could not finish.');process.exitCode=1; });
