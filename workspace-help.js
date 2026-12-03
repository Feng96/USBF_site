/* Workspace help reads the small local release catalog. Feedback is shared by the user. */
(function(root){
 'use strict';
 const $=s=>document.querySelector(s);
 const version=()=>$('meta[name="application-version"]').content;
 function diagnostic(){
  const engine=root.PortalNativeEngine?.status(),v=engine?.information?.build?.version||engine?.information?.version;
  return {
   siteVersion:version(),
   language:document.documentElement.lang==='zh-CN'?'zh-CN':'en',
   localEngineConnected:!!engine?.connected,
   localEngineVersion:typeof v==='string'&&/^\d+\.\d+\.\d+(?:-[\w.-]{1,30})?$/.test(v)?v:null,
   webgl2:!!root.portal?.map?.getCanvas?.().getContext('webgl2')
  };
 }
 function releaseRow(dl,label,value){
  const dt=document.createElement('dt'),dd=document.createElement('dd');
  dt.dataset.i18n='';dt.textContent=label;dd.dataset.i18nIgnore='';dd.textContent=value;
  dl.append(dt,dd);
 }
 async function showRelease(panel){
  const facts=panel.querySelector('[data-release-facts]'),status=panel.querySelector('[data-release-status]');
  try{
   const [entries,original]=await Promise.all([root.PortalReleases.catalog(),root.PortalReleases.latestIndexedOriginal()]);
   if(!panel.isConnected)return;
   const entry=entries.filter(r=>r.sourceId==='usbf-live'&&r.release).sort((a,b)=>String(b.release.updated).localeCompare(String(a.release.updated)))[0];
   if(!entry)throw Error();
   releaseRow(facts,'Catalog release',entry.release.name);
   const countAndDate=row=>Number(row.buildings).toLocaleString('en-US')+' · '+row.updated.slice(0,10);
   releaseRow(facts,'Buildings in the map preview (PMTiles)',countAndDate(entry.release));
   if(original)releaseRow(facts,'Original buildings indexed for analysis',countAndDate(original));
   releaseRow(facts,'Coverage',entry.coverage.scope);
   panel.querySelector('[data-contiguous]').hidden=entry.coverage.scope!=='CONUS48+DC';
   releaseRow(facts,'Component terms',entry.rights.components.join(' · '));
   releaseRow(facts,'Suggested citation',entry.rights.citation);
   const link=panel.querySelector('[data-rights-link]');
   const url=new URL(entry.rights.snapshotUrl,document.baseURI);
   if(url.origin===location.origin){link.href=url.href;link.hidden=false;}
   panel.querySelector('[data-mutable-note]').hidden=entry.original.immutable!==false;
   status.hidden=true;
  }catch(_){if(panel.isConnected)status.textContent='Release details are unavailable. Open the dataset page for source information.';}
 }
 function open(kind='help'){
  const dialog=$('#workspace-dialog');
  $('#dialog-title').textContent='Workspace help and feedback';
  $('#dialog-eyebrow').textContent='USBF · '+version();
  $('#dialog-content').innerHTML=`<section class="launch-help">
   <p data-i18n>Choose a goal in Start a task for step-by-step help. Open GIS tools to work directly with the map, layers or analysis tools.</p>
   <div class="finder-help-actions"><button type="button" data-help-start data-i18n>Choose a guided task</button>
   <button type="button" data-find-tool aria-keyshortcuts="Control+k Meta+k" data-i18n>Find a tool</button></div>
   <details data-about-release><summary data-i18n>About the building data</summary>
    <p data-i18n>PMTiles draws the map. For a table or analysis, choose a study area and load original building records.</p>
    <p data-release-status data-i18n-system>Loading release details…</p><dl data-release-facts></dl>
    <p data-contiguous hidden data-i18n>The catalog release covers the contiguous U.S. and Washington, DC.</p><p data-i18n>Local coverage varies by source. Cite the release, area and access date when using it.</p>
    <p data-mutable-note hidden data-i18n>The original files can change upstream. Keep your extracted data with your Project to reproduce a result.</p>
    <a href="https://source.coop/opengeos/us-buildings" target="_blank" rel="noopener" data-i18n>Dataset on Source Cooperative</a> · <a data-rights-link hidden target="_blank" rel="noopener" data-i18n>Source attribution and component terms</a>
   </details>
   <details><summary data-i18n>Where my work is saved</summary>
    <p data-i18n>Save Project keeps your map and study area in this browser profile. With a workspace folder connected, Save also writes a Project file under Projects. Download a Project file for a separate copy.</p>
    <p data-i18n>The browser requests map tiles and source data from their providers. Local engine jobs run on your computer and keep their full results there. Use a Project package to transfer those result files.</p>
   </details>
   <details><summary data-i18n>Report a problem</summary>
    <p data-i18n>Describe the step, what you clicked and what happened. GitHub issues are public. You can review and copy the technical details below.</p>
    <button type="button" data-help-copy data-i18n>Copy technical details</button>
    <output data-help-diagnostic data-i18n-ignore></output><span data-copy-status role="status" data-i18n-system></span>
    <a href="https://github.com/Feng96/USBF_site/issues/new" target="_blank" rel="noopener noreferrer" data-i18n>Open a GitHub issue</a>
   </details></section>`;
  const panel=dialog.querySelector('.launch-help');
  const start=panel.querySelector('[data-help-start]');
  if(document.body.classList.contains('map-unavailable')){
   start.hidden=true;panel.querySelector('[data-find-tool]').hidden=true;
   panel.querySelector('p').textContent='You can read about the dataset and report a problem here.';
  }else start.onclick=()=>{dialog.close();root.PortalTaskGuides.open();};
  panel.querySelector('[data-about-release]').open=kind==='about';
  const output=panel.querySelector('[data-help-diagnostic]');
  output.textContent=JSON.stringify(diagnostic(),null,2);
  panel.querySelector('[data-help-copy]').onclick=async()=>{
   output.textContent=JSON.stringify(diagnostic(),null,2);
   const status=panel.querySelector('[data-copy-status]');
   try{await navigator.clipboard.writeText(output.textContent);status.textContent='Technical details copied.';}
   catch(_){const range=document.createRange();range.selectNodeContents(output);const selection=root.getSelection();selection.removeAllRanges();selection.addRange(range);status.textContent='Technical details selected. Use Copy to copy them.';}
  };
  showRelease(panel);
  if(!dialog.open)dialog.showModal();
 }
 root.PortalWorkspaceHelp={open};
})(globalThis);
