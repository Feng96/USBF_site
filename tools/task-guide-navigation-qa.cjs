/* Test the real toolbar-to-map journey using keyboard activation on desktop and mobile. */
module.exports=async qa=>{
  const {page,ok}=qa;
  const path=require('node:path'),fs=require('node:fs');
  const capture=name=>page.screenshot({path:path.join(qa.out,name),timeout:90000,animations:'disabled'});
  const dialog=page.locator('#task-guides-dialog');
  const focused=selector=>page.waitForFunction(s=>document.activeElement.matches(s),selector,{timeout:15000});
  async function press(selector){
    await page.locator(selector+':visible').first().focus();
    await page.keyboard.press('Enter');
  }
  for(const [locale,width,height] of [['en',1440,960],['zh-CN',390,844]]){
    await page.setViewportSize({width,height});
    await qa.open();
    await page.evaluate(locale=>PortalI18n.setLocale(locale),locale);
    await press('[data-task-guides]');
    await focused('[data-workflow-question]');
    await press('[data-workflow-category="analyze"]');
    await focused('[data-workflow-category="analyze"][aria-pressed=true]');
    await page.evaluate(()=>document.dispatchEvent(new CustomEvent('portal-layers-changed')));
    await focused('[data-workflow-category="analyze"]');
    await press('[data-workflow="count"]');
    await focused('[data-workflow-step-title]');
    const title=locale==='en'?'Choose an area or import a file':'选择研究区域或导入文件';
    ok(await dialog.locator('[data-workflow-step-title]').innerText()===title,locale+' shows both paths for the first step');
    ok(await dialog.locator('[data-workflow-coverage-details]').isHidden(),locale+' hides coverage until an input exists');
    const progress=dialog.locator('[data-workflow-progress]');
    ok(await progress.getAttribute('value')==='1'&&(await progress.getAttribute('aria-valuetext')).includes('1 / 5'),locale+' describes the current step consistently in the progress bar');
    await page.keyboard.press('Tab');
    await focused('[data-guide-action="area"]');
    await page.keyboard.press('Tab');
    await focused('[data-guide-action="import"]');
    await page.keyboard.press('Enter');
    const returnButton=page.locator('#data-dialog[open] [data-guide-return]');
    await returnButton.waitFor();
    ok((await returnButton.getAttribute('aria-label')).includes('1/5'),locale+' names the returning step in the file tool');
    await returnButton.focus();
    await page.keyboard.press('Enter');
    await focused('[data-workflow-step-title]');
    await press('[data-guide-action="import"]');
    await page.keyboard.press('Escape');
    await press('[data-workflow-resume]');
    await focused('[data-workflow-step-title]');
    ok(await dialog.locator('[data-workflow-next]').isDisabled(),locale+' returns from a canceled import without changing the chosen area');
    await capture(locale+'-task-after.png');
    await press('[data-workflow-change]');
    await focused('[data-workflow-question]');
    await press('[data-workflow-category="all"]');
    await press('[data-workflow="map"]');
    await press('[data-guide-action="use-view"]');
    await focused('[data-workflow-next]');
    await page.keyboard.press('Enter');
    await focused('[data-workflow-step-title]');
    ok((await dialog.locator('[data-workflow-progress-label]').innerText()).includes('2 / 5'),locale+' advances from the confirmed map view');
    await press('[data-workflow-back]');
    await focused('[data-workflow-step-title]');
    await press('[data-workflow-change]');
    await qa.addBuildings();
    await press('[data-workflow="count"]');
    await press('[data-guide-action="use-file"]');
    await focused('[data-workflow-step-title]');
    await press('[data-workflow-next]');
    await press('[data-workflow-run]');
    await page.waitForFunction(()=>document.querySelector('[data-workflow-result] dd')?.textContent==='3');
    await press('[data-workflow-next]');
    await page.locator('[data-workflow-reviewed]').check();
    await press('[data-workflow-next]');
    await press('[data-workflow-finish]');
    await focused('[data-workflow-done-title]');
    ok(await dialog.locator('[data-workflow-finish]').isHidden(),locale+' removes the completed Finish action');
    await page.keyboard.press('Tab');
    await focused('[data-workflow-map]');
    await capture(locale+'-finished.png');
    ok(await dialog.evaluate(d=>d.scrollWidth<=d.clientWidth),locale+' keeps finish actions within the viewport');
    ok(qa.errors.length===0,locale+' completes without an uncaught page error');
    if(locale==='en'){
      await page.keyboard.press('Enter');
      await focused('canvas.maplibregl-canvas');
      ok(await dialog.isHidden(),'Return to map closes the guide and focuses the map');
      await press('[data-task-guides]');
    }else{
      await press('[data-workflow-another]');
    }
    await focused('[data-workflow-question]');
    ok(await dialog.locator('[data-workflow-cards]').isVisible(),locale+' can start another task after finishing');
  }
  fs.writeFileSync(path.join(qa.out,'navigation-checks.json'),JSON.stringify({checks:qa.checks},null,2));
};
