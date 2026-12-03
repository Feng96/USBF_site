/* Search and run original toolbar commands in the live workspace on desktop and phone. */
module.exports=async qa=>{
  const {page,ok}=qa,fs=require('node:fs'),path=require('node:path');
  const finder=page.locator('#tool-finder-dialog'),input=page.locator('#tool-finder-input');
  const options=page.locator('#tool-finder-results [role=option]');
  const entry=page.locator('.compact-toolbar [data-find-tool]'),toggle=page.locator('#workspace-tools-toggle');
  async function fromToolbar(){
    if(await toggle.getAttribute('aria-expanded')!=='true')await toggle.click();
    await entry.click();await input.waitFor();
  }
  async function escape(){await page.keyboard.press('Escape');await finder.waitFor({state:'hidden'});}
  async function firstLabel(){return options.first().locator('.finder-name').textContent();}
  const screenshot=name=>page.screenshot({path:path.join(qa.out,name),timeout:90000,animations:'disabled'});
  await qa.open();
  ok(await entry.isHidden(),'Find a tool uses the existing expandable GIS toolbar');
  await fromToolbar();
  ok(await input.evaluate(el=>document.activeElement===el)&&await options.count()>3,'The finder opens on its search field with common tools');
  const initialTop=(await finder.boundingBox()).y;
  await input.fill('Statistics');
  const disabled=options.first(),original=page.locator('#toolbar-analysis-menu [data-layer-action="statistics"]');
  ok(await disabled.getAttribute('aria-disabled')==='true'&&await disabled.locator('.finder-reason').innerText()===await original.getAttribute('title'),'An unavailable command shows the original toolbar reason');
  await page.keyboard.press('Enter');ok(await finder.isVisible(),'An unavailable result cannot launch a command');
  await input.fill('不存在xxxyyy');
  ok(await options.count()===0&&await page.locator('#tool-finder-status').innerText()==='No tools match. Try another name or action.','Empty searches explain how to try again');
  ok(Math.abs((await finder.boundingBox()).y-initialTop)<2,'Typing keeps the search field at a stable screen position');
  await escape();
  ok(await entry.evaluate(el=>document.activeElement===el),'Escape from a nonempty search closes it and restores toolbar focus');
  await page.keyboard.press('Control+k');
  await input.fill('project');
  ok(await firstLabel()==='Projects','The exact Project command takes precedence over category-wide matches');
  const active=await input.getAttribute('aria-activedescendant');await page.keyboard.press('ArrowDown');
  ok(active!==await input.getAttribute('aria-activedescendant'),'Arrow navigation updates the active screen-reader option');await page.keyboard.press('ArrowUp');
  await input.fill('框选建筑');
  ok(await firstLabel()==='Box selection'&&await options.first().locator('.finder-group').innerText()==='Select','A Chinese action finds its English tool and clean group name');
  await input.fill('Statistics');
  await qa.addBuildings();
  await options.first().waitFor();
  await page.waitForFunction(()=>document.querySelector('#tool-finder-results [role=option]')?.getAttribute('aria-disabled')==='false');
  ok(await finder.isVisible(),'Adding a real workset updates an open search result without reopening the finder');
  await escape();
  await fromToolbar();
  await input.fill('属性表');
  ok(await firstLabel()==='Attributes','The attribute-table search selects the full table before the selected-only table');
  await page.evaluate(()=>{
    window.finderActualClicks=[];
    window.addEventListener('click',e=>{
      const button=e.target.closest?.('#workspace-tool-groups .toolbar-popover button');
      if(button)window.finderActualClicks.push(button.textContent.trim());
    },true);
  });
  await page.keyboard.press('Enter');
  await page.locator('#attribute-table').waitFor();
  ok(await finder.isHidden()&&await page.evaluate(()=>finderActualClicks.includes('Attributes')),'Search activation clicks the original Attributes button and opens its table');
  await fromToolbar();await input.fill('count records');
  const stats=options.filter({hasText:/Statistics|Count & summarize/});
  ok(await stats.count()===1&&await stats.getAttribute('aria-disabled')==='false','Equivalent layer and Analysis menu entries resolve to one enabled count command');
  await stats.click();await page.locator('#analysis-workspace[open]').waitFor();
  ok(await page.evaluate(()=>finderActualClicks.some(label=>label==='Statistics'||label==='Count & summarize')),'The search opens the normal Statistics workspace');
  await page.keyboard.press('Control+k');
  ok(await finder.isHidden(),'A keyboard shortcut keeps an existing editing dialog in place');
  await page.locator('#analysis-workspace [data-analysis-close]').click();
  await page.locator('.workspace-help-button').click();
  const help=page.locator('#workspace-dialog[open] .launch-help'),helpButton=help.locator('[data-find-tool]');
  await helpButton.click();await input.fill('foo');await escape();
  ok(await helpButton.evaluate(el=>document.activeElement===el),'Cancel from Help restores the same help action');
  await helpButton.click();await input.fill('导入文件');await page.keyboard.press('Enter');
  await page.locator('#data-dialog[open]').waitFor();
  ok(await help.count()===0&&await finder.isHidden(),'Launching from Help leaves only the requested Add Data tool open');
  await page.locator('#close-data-dialog').click();
  const layout=[];
  async function measureRows(){
    return entry.evaluate(button=>{
      const toolbar=button.closest('.compact-toolbar'),withFinder=toolbar.getBoundingClientRect().height,previous=button.style.display;
      button.style.display='none';const without=toolbar.getBoundingClientRect().height;button.style.display=previous;
      return {lang:document.documentElement.lang,width:innerWidth,withFinder,without};
    });
  }
  for(const width of [320,375,390,480,540,700]){
    await page.setViewportSize({width,height:844});
    await page.waitForFunction(()=>document.querySelector('#workspace-tools-toggle').nextElementSibling?.hasAttribute('data-find-tool'));
    const heights=await measureRows();layout.push(heights);
    ok(heights.withFinder-heights.without<20,'The expanded English toolbar keeps its row count at '+width+'px');
  }
  await page.locator('#interface-language').selectOption('zh-CN');
  for(const width of [320,390]){
    await page.setViewportSize({width,height:844});
    await fromToolbar();
    await input.fill('Box selection');
    ok((await firstLabel()).includes('框选')||(await firstLabel()).includes('选择'),width+'px Chinese UI finds a command by its English name');
    await screenshot(width+'-tool-finder-zh.png');
    ok(await finder.evaluate(el=>el.scrollWidth<=el.clientWidth),'The '+width+'px finder fits without horizontal scrolling');
    await escape();
    const heights=await measureRows();layout.push(heights);
    ok(heights.withFinder-heights.without<20,'The finder fits the expanded '+width+'px toolbar without an additional row');
  }
  await fromToolbar();await input.fill('previous map view');
  const disabledHistory=options.first();
  if(await disabledHistory.getAttribute('aria-disabled')==='true'){
    ok((await disabledHistory.locator('.finder-reason').innerText()).includes('视图'),'A Chinese disabled history result explains its exact prerequisite');
  }
  await input.fill('Merge');
  await page.keyboard.press('Enter');
  await page.locator('#gis-processing-dialog[open]').waitFor();
  ok(await page.locator('[data-gis-operation]').inputValue()==='merge','The English merge search opens the original GIS tool in Chinese');
  ok(qa.errors.length===0,'Tool searching and activation have no uncaught browser errors');
  fs.writeFileSync(path.join(qa.out,'tool-finder-checks.json'),JSON.stringify({checks:qa.checks,layout},null,2));
};
