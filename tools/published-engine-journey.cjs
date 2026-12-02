/* Both runs use the installed engine and the same on-disk browser profile. */
const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');
const playwright = require(process.env.PLAYWRIGHT_PATH || 'playwright');
const [phase, engine, site, profile, report] = process.argv.slice(2);
const input = JSON.parse(fs.readFileSync(0, 'utf8'));
const results = {phase, checks:[]};
let context;

async function run() {
  const driver = engine === 'webkit' ? playwright.webkit : playwright.chromium;
  const chromium = driver === playwright.chromium;
  context = await driver.launchPersistentContext(profile, {
    headless:true, viewport:{width:1360,height:920},
    ...(engine === 'msedge' ? {channel:'msedge'} : {}),
    ...(chromium && process.env.PORTAL_CHROMIUM_PATH ? {executablePath:process.env.PORTAL_CHROMIUM_PATH} : {}),
    ...(chromium ? {args:['--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader']} : {})
  });
  const url = new URL(site.endsWith('/') ? site : site+'/');
  if(chromium && url.protocol==='https:')await context.grantPermissions(['local-network-access'],{origin:url.origin});
  url.search='?empty=1';url.hash='base=blank';
  const page = context.pages()[0] || await context.newPage();
  const errors = [];
  page.on('pageerror', err => errors.push(err.name));
  page.setDefaultTimeout(60000);
  await page.goto(url.href,{waitUntil:'domcontentloaded'});
  await page.waitForFunction(()=>window.portal?.ready&&window.PortalProjects&&window.PortalTasks);
  results.browserVersion = context.browser()?.version() || await page.evaluate(()=>navigator.userAgent);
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
  await page.locator('[data-ds-action=native-pair]').click();
  await page.locator('[data-ds-action=native-tasks]').waitFor();
  const version=await page.evaluate(()=>PortalNativeEngine.status().information?.build?.version);
  assert.equal(version,input.releaseVersion);
  results.checks.push('The browser paired with the installed executable and verified the released version.');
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
