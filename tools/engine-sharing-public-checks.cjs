/* Actual deployed release, public building data, opaque sharing and phone controls. */
const fs=require('fs'),path=require('path'),{isDeepStrictEqual}=require('node:util');
const installers={
 'linux-x64':'linux-x86_64.run',
 'windows-x64':'windows-x86_64.exe',
 'macos-arm64':'darwin-arm64.dmg',
 'macos-x64':'darwin-x86_64.dmg'
};

async function checkInstallers({page,ok}){
 const expected=JSON.parse(fs.readFileSync(path.join(__dirname,'../data/engine-releases.json'),'utf8'));
 await page.evaluate(()=>PortalDeviceSettings.open('engine'));
 const manifest=await page.evaluate(async()=>{
  const response=await fetch('data/engine-releases.json',{cache:'no-store'});
  if(!response.ok)throw Error('Cannot read deployed engine manifest. HTTP '+response.status);
  return response.json();
 });
 ok(isDeepStrictEqual(manifest,expected),'The deployed installer manifest matches the release in this checkout');
 const {version,tag,platforms}=manifest;
 ok(manifest.schema===1&&/^\d+\.\d+\.\d+(?:-[\w.-]+)?$/.test(version)&&
    (tag==='engine-v'+version||tag.startsWith('engine-v'+version+'-r'))&&/^[a-f0-9]{40}$/.test(manifest.revision)&&
    isDeepStrictEqual(Object.keys(platforms).sort(),Object.keys(installers).sort()),
    'The native release identifies the version, source revision and all four supported platforms');
 const links=await page.locator('.device-engine-downloads a').evaluateAll(nodes=>nodes.map(n=>({url:n.href,text:n.textContent})));
 const details=await page.locator('.device-engine-package').evaluateAll(nodes=>nodes.map(n=>({title:n.querySelector('summary').textContent,text:n.textContent})));
 ok(links.length===4&&details.length===4,'The website exposes four preview installers and their verification details');
 for(const [platform,suffix] of Object.entries(installers)){
  const pkg=platforms[platform],url='https://github.com/Feng96/USBF_site/releases/download/'+tag+'/usbf-engine-'+version+'-'+suffix;
  ok(pkg.url===url&&Number.isInteger(pkg.testedChecks)&&pkg.testedChecks>=22&&/^[a-f0-9]{64}$/.test(pkg.sha256)&&
     Number.isSafeInteger(pkg.bytes)&&pkg.bytes>1000000&&pkg.label&&links.some(link=>link.url===url&&link.text.includes(pkg.label))&&
     details.some(d=>d.title===pkg.label+' · '+version&&d.text.includes('SHA256: '+pkg.sha256)),
     platform+' shows the tested installer URL, version and matching SHA256');
 }
 await page.locator('[data-ds-action=close]').first().click();
 return manifest;
}

async function checkPhoneTasks({page,ok}){
 await page.setViewportSize({width:390,height:844});
 await page.locator('#interface-language').selectOption('zh-CN');
 // A fresh browser profile may have no history yet. Exercise View task even then.
 await page.evaluate(async()=>{
  await PortalTasks.ready();
  if(!PortalTasks.list().length){
   const id=await PortalTasks.startBrowser({name:'Phone task history check'});
   await PortalTasks.finishBrowser(id,null,{emptyProvenance:{}});
  }
 });
 const project=page.locator('#toolbar-project-trigger');
 if(!await project.isVisible())await page.locator('#workspace-tools-toggle').click();
 await project.click();
 await page.locator('#toolbar-project-menu [data-workspace-activity]').click();
 const panel=page.locator('#workspace-activity-panel');
 await panel.locator('[data-activity-tab=tasks]').click();
 const fitsPhone=el=>{
  const rect=el.getBoundingClientRect();
  return rect.left>=0&&rect.right<=innerWidth&&document.documentElement.scrollWidth<=innerWidth;
 };
 ok(await panel.isVisible()&&await panel.evaluate(fitsPhone),'Tasks and results opens from the phone Project menu without horizontal overflow');
 await panel.locator('[data-activity-action=task]').first().click();
 const dialog=page.locator('#task-center-dialog');
 await dialog.waitFor();
 ok(await dialog.evaluate(fitsPhone)&&await page.locator('#interface-language').inputValue()==='zh-CN',
    'The Chinese task center opens from View task and fits a phone');
 await dialog.locator('[data-task-action=close]').click();
 await panel.locator('[data-activity-close]').click();
}

module.exports=async qa=>{
 qa.fixtures=false;qa.base=process.env.PORTAL_PUBLIC_URL||'https://feng96.github.io/USBF_site/';process.env.PORTAL_PM_LIVE_URL=qa.base;
 await qa.open('?empty=1&acceptance='+Date.now()+'#base=blank');
 const manifest=await checkInstallers(qa);
 await qa.run('tools/usbf-public-pmtiles-checks.cjs');
 await qa.run('tools/releases-sharing-workflow-checks.cjs');
 await checkPhoneTasks(qa);
 await qa.screenshot('public-engine-sharing-phone.png');
 qa.ok(!qa.errors.length,'The final live map, native settings and readonly sharing have no uncaught browser errors');
 fs.writeFileSync(qa.out+'/engine-sharing-public-final.json',JSON.stringify({passed:true,checks:qa.checks,errors:qa.errors,base:qa.base,release:manifest.tag},null,2));
};

// Allow offline checks of the deployed UI paths without requesting public data.
module.exports.checkInstallers=checkInstallers;
module.exports.checkPhoneTasks=checkPhoneTasks;
