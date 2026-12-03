/* Verify accessible names, contrast and semantics in the first-use workspace. */
const {writeFileSync} = require('node:fs');
const path = require('node:path');

module.exports = async qa => {
  if (!process.env.AXE_CORE_PATH) throw new Error('Set AXE_CORE_PATH to the installed axe.min.js test driver.');
  const results=[];
  for (const [locale,width,height] of [['en',1360,900],['zh-CN',390,844]]) {
    const context=await qa.browser.newContext({viewport:{width,height},reducedMotion:'reduce'});
    try {
      const page=await context.newPage();
      const scan=async name=>{
        const violations=await page.evaluate(async()=>{
          const audit=await axe.run(document,{runOnly:{type:'tag',values:['wcag2a','wcag2aa','wcag21a','wcag21aa']},resultTypes:['violations']});
          return audit.violations.map(rule=>({id:rule.id,description:rule.help,nodes:rule.nodes.map(node=>({target:node.target,reason:node.failureSummary}))}));
        });
        results.push({locale,name,violations});
        writeFileSync(path.join(qa.out,'accessibility.json'),JSON.stringify(results,null,2));
        if (violations.length) await page.screenshot({path:path.join(qa.out,'accessibility-failure-'+locale+'.png')});
        qa.ok(violations.length===0,locale+' '+name+' passes the automated accessibility checks'+(violations.length?' ('+violations.map(rule=>rule.id).join(', ')+')':''));
      };
      await page.goto(qa.base+'?empty=1#base=blank');
      await page.waitForFunction(()=>window.portal?.ready);
      await page.selectOption('#interface-language',locale);
      await page.addScriptTag({path:process.env.AXE_CORE_PATH});
      await scan('empty workspace');
      await page.locator('.toolbar-shortcuts [data-task-guides]').click();
      await scan('task guide');
      await page.locator('#task-guides-dialog [data-example-project]').click();
      await page.locator('#attribute-table').waitFor();
      await scan('example attribute table');
      await page.locator('#attribute-table [data-action=table]').click();
      if (!await page.locator('#toolbar-map-trigger').isVisible()) await page.locator('#workspace-tools-toggle').click();
      await page.locator('#toolbar-map-trigger').click();
      await page.locator('[data-map-coordinates]').click();
      await scan('map coordinates');
      await page.locator('[data-close-coordinates]').click();
      await page.locator('#toolbar-interface-trigger').click();
      await page.locator('[data-interface-open]').click();
      await page.locator('#interface-panel').waitFor();
      await scan('interface customization');
    } finally { await context.close(); }
  }
};
