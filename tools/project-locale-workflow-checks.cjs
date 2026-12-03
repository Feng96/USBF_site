/* System suggestions follow the interface. User and file titles stay unchanged. */
const fs=require('node:fs'),path=require('node:path');
module.exports=async({page:p,base,out,ok,download,errors})=>{
 await p.setViewportSize({width:390,height:844});await p.goto(base+'#base=blank',{waitUntil:'domcontentloaded'});
 await p.waitForFunction(()=>window.portal?.ready&&window.PortalProjects?.current?.id);
 const title=p.locator('#workspace-document'),language=p.locator('#interface-language'),dialog=p.locator('#map-project-dialog'),name=p.locator('#project-name');
 const switchTo=locale=>language.selectOption(locale),dismiss=()=>dialog.locator('[data-close-project]').click();
 ok(await title.innerText()==='Untitled project','The English starting suggestion remains available');
 await switchTo('zh-CN');ok(await title.innerText()==='未命名项目'&&(await title.getAttribute('aria-label')).startsWith('未命名项目')&&!await p.evaluate(()=>PortalProjects.dirty),'A fresh Chinese project has a localized title and stays pristine after a language change');
 await title.click();ok(await name.inputValue()==='未命名项目'&&await dialog.getByRole('button',{name:'管理本地文件'}).count()===1,'The name field and Manage local files action read in Chinese');
 const file=await download(()=>p.locator('#project-export-button').click());const json=fs.readFileSync(file,'utf8');const contents=JSON.parse(json);
 ok(path.basename(file)==='未命名项目.usbf.json'&&contents.name==='未命名项目'&&await p.evaluate(()=>PortalProjects.current.revision===0&&!PortalProjects.dirty),'The suggested file and its title agree when an unnamed draft is downloaded');
 await p.locator('#project-save-button').click();await p.waitForFunction(()=>PortalProjects.current.revision===1&&!PortalProjects.busy);
 const record=await p.evaluate(async()=>{const r=await PortalProjectStore.get(PortalProjects.current.id);return{id:r.id,name:r.name,at:r.updatedAt,json:r.json};});
 const time=dialog.locator('article.project-card time').first(),expected=locale=>p.evaluate(({time,locale})=>new Date(time).toLocaleString(locale),{time:record.at,locale});
 ok(record.name==='未命名项目'&&JSON.parse(record.json).name==='未命名项目'&&await time.innerText()===await expected('zh-CN'),'First save keeps the visible suggested title and shows the project date in the selected locale');
 await dismiss();await switchTo('en');await title.click();
 ok(await name.inputValue()==='未命名项目'&&await time.innerText()===await expected('en')&&await p.evaluate(async id=>(await PortalProjectStore.get(id)).json,record.id)===record.json,'Switching to English preserves the saved title and stored bytes while formatting the library date in English');
 await p.locator('#project-new').click();await p.waitForFunction(()=>PortalProjects.current.revision===0&&!PortalProjects.busy);await dismiss();await switchTo('zh-CN');await title.click();
 await name.fill('Untitled project');await dismiss();await switchTo('en');await switchTo('zh-CN');
 ok(await title.innerText()==='Untitled project'&&await p.evaluate(()=>PortalProjects.dirty),'An explicitly typed title identical to the English suggestion remains the user’s name in Chinese');
 await title.click();await p.locator('#project-save-button').click();await p.waitForFunction(()=>PortalProjects.current.revision===1&&!PortalProjects.busy);
 const imported={...contents,name:'Untitled project'};const picker=p.waitForEvent('filechooser');await p.locator('#project-file-picker').click();await(await picker).setFiles({name:'existing.usbf.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify(imported))});
 await p.waitForFunction(()=>PortalProjects.current.name==='Untitled project'&&PortalProjects.current.revision===0&&PortalProjects.dirty);
 ok(await title.innerText()==='Untitled project'&&await name.inputValue()==='Untitled project','An imported project named Untitled project stays verbatim even before its browser copy is saved');
 ok(!errors.length,'The complete localized project journey has no uncaught errors');
};
