/* Local project identity, revisions and workflow. Portable files remain the sharing boundary. */
(function (root) {
  'use strict';
  const $ = selector => document.querySelector(selector),ui=s=>root.PortalI18n?.t(s)||s;
  const esc = value => String(value ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const copy = value => JSON.parse(JSON.stringify(value));
  const identity = (name = '', origin) => ({ id: crypto.randomUUID(), name, revision: 0, createdAt: new Date().toISOString(), ...(origin ? { origin } : {}) });
  let saveLocation=null,saveOutcome=null,active = identity(), baseline = '', ready = false, dirty = false, busy = false, switching = false, timer, muted = 0, dialog, library = [], libraryGeneration = 0, confirmation;
  // A blank draft has no stored name until its first save. User-supplied titles stay opaque.
  const projectTitle = (project = active) => project.name || ui('Untitled project');
  const localTime = value => new Date(value).toLocaleString(root.PortalI18n?.locale);
  let examplePending = false;
  const objects = new WeakMap(); let objectSequence = 0;
  const objectID = value => { if (!objects.has(value)) objects.set(value, ++objectSequence); return objects.get(value); };
  function releaseIdentity(layer) {
    if(layer.cfg.driver!=='usbf'&&layer.cfg.id!=='usbf-live')return null;
    const release=layer.renderTiled?layer.displayRelease:layer.release;
    return release?{name:release.name,updated:release.updated,buildings:release.buildings,tiles:release.tiles,archiveSha256:layer.renderTiled?layer.usbfConnection?.display?.sha256||null:null}:null;
  }
  function signature(name = active.name) {
    if (!root.portal?.ready) return '';
    const map = portal.map, center = map.getCenter(), round = value => Number(value.toFixed(7));
    return JSON.stringify({ name, camera: [center.lng, center.lat, map.getZoom(), map.getPitch(), map.getBearing()].map(round), basemap: portal.getBasemap(), customBasemap: root.PortalBasemaps?.current().config || null, basemapFile: root.PortalBasemaps?.current().file ? objectID(PortalBasemaps.current().file) : null, interface: root.PortalInterface?.getState() || null, view3d: portal.view3d, crs: PortalCRS.get(),
      active: PortalLayers.active?.id || null,
      layers: Array.from(PortalLayers.layers.values(), l => ({ id: l.id, name: l.cfg.name, visible: l.visible, color: l.color, opacity: l.opacity, symbology: l.symbology || null, mode: l.colorMode, filter: l.sourceFilter || '', area: l.minArea || 0, height: l.heightField || null, metric:l.colorField?[l.colorField,l.colorStops,l.colorUnit]:null, releaseRef:l.cfg.releaseRef||null,sourceRelease:releaseIdentity(l),data: l.cfg.type === 'geojson' ? objectID(l.data) : null, dataScope: l.cfg.type === 'geojson' ? [l.data?.provenance?.workspaceArea?.active||false,l.data?.provenance?.workspaceActiveWorkset||false] : null })),
      models: root.PortalLocalModels?.serializeModelEntries() || [],
      research: root.PortalModels?.enabled && PortalModels.current ? { id: PortalModels.current.id, method: PortalModels.method, edges: $('#model-edges').checked, roof: $('#model-roof-only').checked, visible: $('#model-visible').checked } : null,
      guideState: root.PortalTaskGuides?.signature?.()||null, outcomes:root.PortalWorkspaceActivity?.signature?.()||null,
      atlas: root.PortalAtlas?.signature()||0, bookmarks: root.PortalMapViews?.serialize() || [],
      legend: document.body.classList.contains('legend-visible'), layout: PortalComposer.projectOptions(), dataPolicy: root.PortalProject?.getDataPolicy?.() || 'latest'
    });
  }
  function update() {
    if (!ready || muted) return;
    dirty = signature() !== baseline;
    const label = $('#workspace-document'); if (label) {
      label.textContent = projectTitle();label.title=ui('Save or open a project');
      label.setAttribute('aria-label',label.textContent+' · '+label.title);label.setAttribute('aria-haspopup','dialog');
    }
    const exportButton=$('#project-export-button');
    if(exportButton){const native=Array.from(PortalLayers.layers.values()).some(l=>l.cfg.nativeSource);exportButton.textContent=ui(native?'Package project and results…':'Download project file');}
    for (const el of document.querySelectorAll('[data-project-status]')) el.textContent = ui(busy ? 'Working…' : dirty ? 'Unsaved changes' : active.revision ? saveLocation?.kind==='folder'&&saveLocation.projectId===active.id?'Saved in this browser and Projects folder':'Saved in this browser' : 'New project');
    for(const el of document.querySelectorAll('[data-project-save-location]'))el.textContent=saveLocation?.projectId===active.id?saveLocation.path:'';renderSaveOutcome();
    renderResume();
    $('#project-state-dot')?.classList.toggle('is-dirty', dirty);
    if ($('#project-current-revision')) $('#project-current-revision').textContent = active.revision ? 'Revision ' + active.revision : 'Not saved yet';
    document.dispatchEvent(new CustomEvent('portal-project-state-changed', { detail: { id: active.id, dirty, revision: active.revision } }));
  }
  function schedule() { if (muted) return; clearTimeout(timer); timer = setTimeout(update, 80); }
  function setBusy(value) {
    busy = value;
    dialog?.querySelectorAll('button,input').forEach(el => { el.disabled = value; });
    const folder=dialog?.querySelector('#project-save-folder');
    if(folder&&!value)folder.disabled=!root.PortalLocalFiles?.status().connected;
    update();
  }
  function message(text, error = false) {
    const el = $('#project-message');
    if (el) { el.textContent = text; el.classList.toggle('composer-error', error); }
    if (text && !dialog?.open) portal.toast(text);
  }
  function saveFile(name, json) {
    const url = URL.createObjectURL(new Blob([json], { type: 'application/json' }));
    const a = document.createElement('a'); a.href = url; a.download = (name.replace(/[^\p{L}\p{N}_.-]+/gu, '-') || 'building-project') + '.usbf.json'; a.click();
    setTimeout(() => URL.revokeObjectURL(url), 30000);return a.download;
  }
  function info(project = active, revision = project.revision) {
    return { id: project.id, revision, createdAt: project.createdAt, ...(project.origin ? { origin: copy(project.origin) } : {}) };
  }
  async function capture(project = active, revision = project.revision, draft = false) {
    const result = await PortalProject.collect(projectTitle(project));
    result.project.projectInfo = { ...info(project, revision), draft };
    PortalProjectCore.validate(result.project, { validateVector: PortalLayers.validateGeoJSON });
    result.json = JSON.stringify(result.project);
    if (new Blob([result.json]).size > PortalProjectCore.limits.file) throw Error('This map is too large. Save fewer layers or a smaller area.');
    return result;
  }
  async function saveCurrent(asCopy = false) {
    if (root.PortalReadOnlyMode || busy || !ready) return false;
    const name = projectTitle();
    const next = asCopy ? identity((name + ' copy').slice(0, 120), { id: active.id, revision: active.revision }) : { ...active, name };
    const before = signature(next.name);
    setBusy(true); message('Saving project…');
    try {
      const result = await capture(next, next.revision + 1), p = result.project;
      const metadata = await PortalProjectStore.put({ ...next, updatedAt: p.savedAt, layers: p.layers.length, models: p.models.length }, result.json, next.revision);
      active = { ...next, revision: metadata.revision };if(asCopy){root.PortalTaskGuides?.adoptProject?.(active.id);root.PortalWorkspaceActivity?.adoptProject?.(active.id);}baseline = before;
      if ($('#project-name')) $('#project-name').value = projectTitle();
      saveLocation={kind:'browser',path:'Browser project library',projectId:active.id,revision:active.revision};
      if (root.PortalLocalFiles?.status().connected) {
        try { const saved = await PortalLocalFiles.saveProject({ id: active.id, name: active.name, json: result.json });saveLocation={kind:'folder',path:folderPath(saved),projectId:active.id,revision:active.revision};message('Project saved in this browser and Projects folder.'); }
        catch (error) { message('Browser copy saved. Folder copy failed: ' + error.message, true); }
      } else message('Project saved in this browser. Connect a workspace folder to save project files there too.');
      setSaveOutcome(result.project,saveLocation);
      await renderLibrary(); return metadata;
    } catch (error) { message(error.message, true); return false; }
    finally { setBusy(false); }
  }
  async function saveToFolder() {
    if (root.PortalReadOnlyMode || busy || !ready) return false;
    setBusy(true); message('Saving project file to Projects folder…');
    try { update(); const result = await capture(active, active.revision, dirty || active.revision === 0);
      const saved = await PortalLocalFiles.saveProject({ id: active.id, name: result.project.name, json: result.json, snapshot: true });
      saveLocation={kind:'folder',path:folderPath(saved),projectId:active.id,revision:active.revision};setSaveOutcome(result.project,saveLocation);message('Project file saved to ' + saved.path.join('/') + '. Browser project revision is unchanged.');return saved;
    } catch (error) { message(error.message, true); throw error; } finally { setBusy(false); }
  }
  async function exportCurrent() {
    if (root.PortalReadOnlyMode || busy || !ready) return false;
    setBusy(true); message('Preparing project file…');
    try { update(); const result = await capture(active, active.revision, dirty || active.revision === 0); const filename=saveFile(result.project.name, result.json);setSaveOutcome(result.project,{kind:'download',path:filename,projectId:active.id,revision:active.revision}); message('Project file downloaded. Send it to a teammate to open the same map.');document.dispatchEvent(new CustomEvent('portal-workflow-output',{detail:{kind:'project-file',phase:'downloaded',projectId:result.project.projectInfo?.id||active.id,revision:result.project.projectInfo?.revision||active.revision,name:result.project.name,project:result.project}})); return result; }
    catch (error) { message(error.message, true); return false; }
    finally { setBusy(false); }
  }
  function folderPath(saved){const rootName=root.PortalLocalFiles?.status().rootName||'';return [rootName,...(Array.isArray(saved?.path)?saved.path:['Projects'])].filter(Boolean).join('/');}
  function setSaveOutcome(project,location){saveOutcome={location,savedAt:project.savedAt,projectId:active.id,layers:project.layers.length,guides:project.presentation?.guideState?.goals?.length||0,results:project.presentation?.outcomes?.items?.length||0,native:project.layers.filter(l=>l.meta?.nativeSource).length};renderSaveOutcome();}
  function renderSaveOutcome(){const el=$('[data-project-save-outcome]');if(!el)return;const value=saveOutcome?.projectId===active.id?saveOutcome:null;el.hidden=!value;if(!value)return;
    const location=value.location,title=location.kind==='download'?'Project file sent to browser downloads':location.kind==='folder'?'Project saved to the workspace folder':'Project saved in this browser';
    el.innerHTML='<strong>'+esc(ui(title))+'</strong><small>'+esc(ui('Last successful save or download'))+' · '+esc(localTime(value.savedAt))+'</small><p data-i18n-ignore>'+esc(location.path==='Browser project library'?ui(location.path):location.path)+'</p><dl><div><dt>'+esc(ui('Included map layers'))+'</dt><dd>'+value.layers+'</dd></div><div><dt>'+esc(ui('Saved task guides'))+'</dt><dd>'+value.guides+'</dd></div><div><dt>'+esc(ui('Available result snapshots'))+'</dt><dd>'+value.results+'</dd></div></dl><p>'+esc(ui(value.native?'Full native result files remain separate. Use a complete package to move them to another computer.':'Map settings, input layers, guide progress and available result snapshots are included.'))+'</p><p>'+esc(ui('Files already downloaded by your browser remain in its Downloads location. Saving a Project does not move those files.'))+'</p>';
  }
  async function handoff(){if(root.PortalReadOnlyMode||busy)return false;if(Array.from(root.PortalLayers.layers.values()).some(l=>l.cfg.nativeSource)){root.PortalProjectPackages?.open();return false;}return exportCurrent();}
  function ask(title, body, choices) {
    if (confirmation) return Promise.resolve('cancel');
    const d = document.createElement('dialog'); d.id = 'project-confirm-dialog'; d.className = 'workspace-dialog project-confirm-dialog'; d.setAttribute('aria-labelledby', 'project-confirm-title');
    d.innerHTML = '<div class="workspace-dialog-heading"><h2 id="project-confirm-title" data-i18n>' + esc(title) + '</h2></div><div class="workspace-dialog-body"><p data-i18n>' + esc(body) + '</p><div class="project-actions">' + choices.map(([key, label]) => '<button type="button" data-project-answer="' + key + '"' + (key === 'save' ? ' class="primary"' : '') + ' data-i18n>' + esc(label) + '</button>').join('') + '</div></div>';
    document.body.append(d); confirmation = d;
    return new Promise(resolve => {
      const finish = value => { d.close(); d.remove(); confirmation = null; resolve(value); };
      d.onclick = event => { const button = event.target.closest('[data-project-answer]'); if (button) finish(button.dataset.projectAnswer); };
      d.oncancel = event => { event.preventDefault(); finish('cancel'); };
      d.showModal();
      if(choices.some(([key])=>key==='delete'))d.querySelector('[data-project-answer="cancel"]').focus();
    });
  }
  async function guard() {
    update(); if (!dirty) return true;
    const result = await ask('Unsaved project changes', 'Save your current project before replacing this map?', [['save', 'Save and continue'], ['discard', 'Discard changes'], ['cancel', 'Cancel']]);
    if (result === 'save') return !!(await saveCurrent());
    return result === 'discard';
  }
  async function loadPrepared(prepared, next) {
    setBusy(true); muted++;
    try {
      const result = await PortalProject.restore(prepared,{deferWorkspaceState:true});
      active = next;saveLocation=active.revision?{kind:'browser',path:'Browser project library',projectId:active.id,revision:active.revision}:null;saveOutcome=null;const workspaceWarnings=await root.PortalProject.restoreWorkspaceState?.(result.workspaceState,{projectId:active.id})||[];result.warnings=[...(result.warnings||[]),...workspaceWarnings];baseline = signature();
      if ($('#project-name')) $('#project-name').value = projectTitle();
      message(result.dependencies?.some(d=>!d.available)?'Project opened. Some native files are unavailable; saved previews remain display-only.':'Project opened. Pinned sources retain their saved release; latest sources reconnect explicitly.');
      return result;
    } finally { muted--; setBusy(false); }
  }
  async function openSaved(id) {
    if (root.PortalReadOnlyMode || busy || switching || !ready) return false;
    switching = true; setBusy(true);
    try {
      // Validate every record and asset before asking to replace current work.
      const record = await PortalProjectStore.get(id), prepared = await PortalProject.prepare(JSON.parse(record.json));
      setBusy(false);
      if (!(await guard())) return false;
      await loadPrepared(prepared, { id: record.id, name: record.name, revision: record.revision, createdAt: record.createdAt, ...(prepared.project.projectInfo?.origin ? { origin: prepared.project.projectInfo.origin } : {}) });
      return true;
    } catch (error) { message(error.message, true); return false; }
    finally { switching = false; if (busy) setBusy(false); else renderResume(); }
  }
  async function openFile(file) {
    if (root.PortalReadOnlyMode || busy || switching || !file || !ready) return false;
    switching = true; setBusy(true);
    try {
      if (file.size > PortalProjectCore.limits.file) throw Error('Choose a saved map smaller than 80 MB.');
      const prepared = await PortalProject.prepare(JSON.parse(await file.text()));
      setBusy(false);
      if (!(await guard())) return false;
      const p = prepared.project;
      await loadPrepared(prepared, identity(p.name, p.projectInfo ? { id: p.projectInfo.id, revision: p.projectInfo.revision } : undefined));
      // An imported file is a separate local project until explicitly saved.
      baseline = ''; update();
      message(prepared.dependencies?.some(d=>!d.available)?'Project file opened as a separate copy. Some native files are unavailable; saved previews remain display-only.':'Project file opened as a separate copy. Save it to keep it in this browser.');
      return true;
    } catch (error) { message(error instanceof SyntaxError ? 'This file is not a valid USBF map. Choose a .usbf.json file.' : error.message, true); return false; }
    finally { switching = false; if (busy) setBusy(false); else renderResume(); if ($('#project-file')) $('#project-file').value = ''; }
  }
  async function openExample(button) {
    if (root.PortalReadOnlyMode || examplePending || busy || switching || !ready) return;
    const origin = button.closest('dialog'), projectId = active.id;
    const status = button.closest('[data-example-entry]').querySelector('[data-example-status]');
    const buttons = document.querySelectorAll('[data-example-project]');
    let opened = false, failure = '';
    examplePending = true;
    buttons.forEach(el => { el.disabled = true; });
    status.textContent = 'Opening example Project…';
    try {
      const url = new URL('data/examples/dupont-circle.usbf.json', document.baseURI);
      const response = await fetch(url);
      if (!response.ok) throw Error('The example file could not be loaded. Try again.');
      const file = new File([await response.blob()], 'dupont-circle.usbf.json', {type:'application/json'});
      if (!origin?.open || projectId !== active.id) return;
      if (!await openFile(file)) return;
      opened = true;
      if (origin.open) origin.close();
      const layer = root.PortalLayers.active;
      if (layer) await root.PortalLayerActions.run('table', layer.id);
      const hint = 'Click a row to highlight it on the map. Use Locate to move the view.';
      $('#status-message').textContent = hint;
      $('#attribute-table [data-table-locate]')?.focus({preventScroll:true});
      root.portal.toast(hint);
    } catch (_) {
      failure = opened ? 'Example opened. Choose Attribute table on the building layer to see its records.' : 'The example file could not be loaded. Try again.';
      if (!origin?.open) root.portal.toast(failure);
    } finally {
      status.textContent = failure;
      buttons.forEach(el => { el.disabled = false; });
      examplePending = false;
      if (!opened && origin?.open && !document.querySelector('#project-confirm-dialog[open]')) button.focus({preventScroll:true});
    }
  }
  async function newProject() {
    if (busy || !ready || !(await guard())) return false;
    setBusy(true); muted++;
    try {
      document.querySelectorAll('dialog[open]').forEach(d => { if (d !== dialog) d.close(); });
      portal.cancelPlaceSearch?.(); PortalLayers.invalidatePending();
      root.PortalImport?.cancelPending?.(); root.PortalLocalModels?.cancelPending?.(); root.PortalLoD1?.cancel?.({ clear: true });
      await root.PortalAnalysis?.cancel({ clear: true }); root.PortalDraw?.cancel(); root.PortalExplorer?.clearLocation();
      PortalLayers.clear(); root.PortalLocalModels?.clear(); root.PortalModels?.clearCache({ reset: true });
      PortalProject.forget(); PortalProject.setPresentation(null);
      portal.resetWorkspace(); PortalCRS.set('EPSG:4326'); portal.setBasemap('light'); portal.setViewMode(false, false);
      portal.map.jumpTo({ center: [-98.5, 39.5], zoom: 3.8, pitch: 0, bearing: 0 });
      $('#map-place-name').textContent = 'United States'; active = identity();saveLocation=null;saveOutcome=null;await root.PortalProject.restoreWorkspaceState?.(null,{projectId:active.id});
      if ($('#project-name')) $('#project-name').value = projectTitle();
      portal.saveView(); baseline = signature();
      message('New blank project ready. Your saved projects are kept.');
      return true;
    } catch (error) { message(error.message, true); return false; }
    finally { muted--; setBusy(false); }
  }
  function clearCache(options={}) {
    if (!ready || busy) return false;
    let activeRead=false;
    // Refreshing a source can reorder the live layer registry during cleanup.
    for (const layer of Array.from(PortalLayers.layers.values())) {
      if(layer.clearCache?.({preserveActive:true})===false)activeRead=true;
    }
    root.PortalModels?.clearCache();
    const report=typeof options.report==='function'?options.report:message;
    report(activeRead?'Temporary caches cleared except for sources still loading. Your map, saved projects and local files were kept.':'Temporary map cache cleared. Your map, saved projects and local files were kept.');
    return true;
  }
  async function deleteSaved(id) {
    if (busy) return;
    const record = library.find(row => row.id === id); if (!record) return;
    const answer = await ask('Delete saved project?', 'This removes the saved copy from this browser. The open map and downloaded files are kept.', [['delete', 'Delete saved copy'], ['cancel', 'Cancel']]);
    if (answer !== 'delete') return;
    setBusy(true);
    try {
      await PortalProjectStore.remove(id, record.revision);
      if (active.id === id) { active = identity(active.name, { id, revision: record.revision }); baseline = ''; }
      await renderLibrary(); message('Saved copy deleted.');
    } catch (error) { message(error.message, true); }
    finally { setBusy(false); }
  }
  function renderResume() {
    const recent = library[0];
    const available = !!recent && (recent.id !== active.id || recent.revision > active.revision);
    for (const button of document.querySelectorAll('[data-project-resume]')) {
      button.hidden = !available;
      button.disabled = !available || busy || switching;
      if (!available) continue;
      button.dataset.projectResume = recent.id;
      const label = ui('Continue recent Project') + ' · ' + recent.name;
      if (button.textContent !== label) button.textContent = label;
      button.title = ui('Last saved in this browser') + ' · ' + localTime(recent.updatedAt);
    }
  }
  async function renderLibrary() {
    const generation = ++libraryGeneration, list = $('#project-library-list');
    try {
      const rows = await PortalProjectStore.list(); if (generation !== libraryGeneration) return;
      library = rows; renderResume();
      if (!list) return;
      list.innerHTML = rows.length ? rows.map(row => '<article class="project-card"><div><strong data-i18n-ignore>' + esc(row.name) + '</strong><p><time>' + esc(localTime(row.updatedAt)) + '</time><span data-i18n-system>Revision ' + row.revision + '</span><span>' + (row.bytes < 1048576 ? (row.bytes / 1024).toFixed(1) + ' KB' : (row.bytes / 1048576).toFixed(2) + ' MB') + '</span></p></div><div class="project-card-actions"><button type="button" data-project-load="' + row.id + '" data-i18n>Open</button><button type="button" data-project-download="' + row.id + '" data-i18n>Export file</button><button type="button" data-project-delete="' + row.id + '" data-i18n>Delete</button></div></article>').join('') : '<p class="project-empty" data-i18n>No saved projects yet. Save your first project above.</p>';
    } catch (error) { if (generation !== libraryGeneration) return; library = []; renderResume(); if (list) { list.textContent = error.message; list.setAttribute('data-i18n-system', ''); } }
  }
  function ensureDialog() {
    if (dialog) return dialog;
    dialog = document.createElement('dialog'); dialog.id = 'map-project-dialog'; dialog.className = 'workspace-dialog project-dialog'; dialog.setAttribute('aria-labelledby', 'map-project-title');
    dialog.innerHTML = `<div class="workspace-dialog-heading"><div><h2 id="map-project-title" data-i18n>Projects</h2><p class="project-subheading" data-project-status data-i18n-system></p></div><button type="button" data-close-project aria-label="Close saved maps" data-i18n-aria-label>×</button></div>
      <div class="workspace-dialog-body"><button class="project-resume-entry" type="button" data-project-resume hidden></button><div class="project-current-heading"><h3 data-i18n>Current project</h3><span id="project-current-revision" data-i18n-system></span><button type="button" id="project-new" data-i18n>New project</button></div>
      <form id="project-save-form" class="workspace-form"><label data-i18n>Project name<input id="project-name" maxlength="120" required></label><div class="project-actions"><button class="primary" id="project-save-button" type="submit" data-i18n>Save project</button><button type="button" id="project-save-copy" data-i18n>Duplicate project</button><button type="button" id="project-export-button">Download project file</button><button type="button" id="project-file-picker" data-i18n>Open project file</button><input id="project-file" type="file" hidden accept=".usbf.json,.json,application/json"></div><details class="project-advanced"><summary data-i18n>Advanced source settings</summary><label><span data-i18n>Online data policy</span><select id="project-data-policy"><option value="pinned" data-i18n>Keep this data version</option><option value="latest" data-i18n>Follow latest sources</option></select></label><p class="project-note" data-i18n>A saved version verifies its original checksums. Remote source files may become unavailable; package local results to keep a portable copy.</p></details></form>
      <section class="project-save-outcome" data-project-save-outcome role="status" hidden></section><p class="project-note" data-i18n>Save before closing. You can reopen this Project in the same browser profile. A connected workspace also gets a .usbf.json file in Projects.</p><p id="project-folder-note" class="project-note" data-i18n-system></p><div class="project-actions"><button type="button" id="project-save-folder" data-i18n>Save project file to folder</button><button type="button" data-device-settings data-device-tab="files" data-i18n>Manage local files</button></div>
      <details class="project-advanced"><summary data-i18n>Moving to another computer</summary><p class="project-note" data-i18n>Team cloud sync is not connected. Opening a shared file creates a separate project copy.</p><div class="project-actions"><button type="button" data-project-dependencies data-i18n>Project dependencies</button></div><p class="project-note" data-i18n>Package full native results or verify and relink a missing file when moving to another computer.</p></details>
      <p class="project-note" data-i18n>Layers, styles, view, drawings, models and map layout are included. Supported sources use the saved pinned or latest policy. Native previews require their original workspace for full analysis.</p>
      <p id="project-message" role="status" aria-live="polite" data-i18n-system></p><hr><div class="project-library-heading"><h3 data-i18n>Saved projects in this browser</h3><button type="button" id="project-library-refresh" data-i18n>Refresh</button></div><div id="project-library-list" class="project-library-list"></div><div class="project-example-entry" data-example-entry><button type="button" data-example-project data-i18n>Open an example Project</button><span data-i18n>Explore 30 DC GIS building records with a study area and attribute table.</span><small data-example-status role="status" data-i18n-system></small></div><hr>
      <div class="project-actions"><button type="button" id="project-clear-cache" aria-describedby="project-cache-note" data-i18n>Clear temporary map cache</button></div><p id="project-cache-note" class="project-note" data-i18n>Clears temporary source data and 3D model caches. Your map, saved projects and local files are kept. Choose New project to start with an empty map.</p></div>`;
    document.body.append(dialog);
    dialog.querySelector('[data-close-project]').onclick = () => dialog.close();
    $('#project-data-policy').onchange=event=>PortalProject.setDataPolicy(event.target.value);
    $('#project-name').oninput = event => { active.name = event.target.value.trim().slice(0, 120); schedule(); };
    $('#project-save-form').onsubmit = event => { event.preventDefault(); saveCurrent(); };
    $('#project-save-copy').onclick = () => saveCurrent(true);
    $('#project-export-button').onclick = handoff;
    $('#project-file-picker').onclick = () => $('#project-file').click();
    $('#project-file').onchange = event => openFile(event.target.files[0]);
    $('#project-save-folder').onclick = () => saveToFolder().catch(() => {});$('#project-new').onclick = newProject; $('#project-clear-cache').onclick = clearCache;
    $('#project-library-refresh').onclick = renderLibrary;
    dialog.addEventListener('cancel', event => { if (busy) event.preventDefault(); });
    dialog.addEventListener('click', async event => {
      const button = event.target.closest('[data-project-load],[data-project-download],[data-project-delete]'); if (!button || busy) return;
      if (button.dataset.projectLoad) await openSaved(button.dataset.projectLoad);
      else if (button.dataset.projectDelete) await deleteSaved(button.dataset.projectDelete);
      else { try { const record = await PortalProjectStore.get(button.dataset.projectDownload); saveFile(record.name, record.json); } catch (error) { message(error.message, true); } }
    });
    return dialog;
  }
  function open() { if (!ready) return; ensureDialog();const folder=root.PortalLocalFiles?.status();$('#project-folder-note').textContent=folder?.connected?folder.rootName+'/Projects':'No workspace folder connected. Choose one in Files & device.';$('#project-save-folder').disabled=!folder?.connected; $('#project-name').value = projectTitle();$('#project-data-policy').value=PortalProject.getDataPolicy(); update(); renderLibrary(); if (!dialog.open) dialog.showModal(); }
  function init() {
    if (root.PortalReadOnlyMode || ready || !root.portal?.ready) return;
    ready = true; baseline = signature(); update(); renderLibrary();
    portal.map.on('moveend', schedule);
    document.addEventListener('click', event => {
      const button = event.target.closest('[data-example-project]');
      if (button) openExample(button);
    });
    for (const name of ['portal-atlas-changed','portal-layers-changed', 'portal-style-changed', 'portal-models-changed', 'portal-crs-changed', 'portal-presentation-changed','portal-basemap-changed','portal-interface-changed','portal-release-changed','portal-guide-state-changed','portal-workspace-activity-changed']) document.addEventListener(name, schedule);
    document.addEventListener('click', event => { if (event.target.closest('[data-action=legend],.legend-title')) schedule(); if (event.target.closest('[data-clear-cache]')) { document.querySelectorAll('details.tools-menu[open]').forEach(el => { el.open = false; }); clearCache(); } });
    document.addEventListener('click', async event => {
      const button = event.target.closest('[data-project-resume]');
      if (!button || button.hidden || button.disabled) return;
      const origin = button.closest('dialog');
      if (await openSaved(button.dataset.projectResume)) {
        if (origin?.open) origin.close();
      }
      renderResume();
    });
    document.addEventListener('portal-language-changed',()=>{
      const input=$('#project-name');
      if(input&&!active.name&&document.activeElement!==input)input.value=projectTitle();
      update();
      if(dialog?.open)renderLibrary();
    });
    document.addEventListener('portal-project-library-changed', event => { renderLibrary(); if (event.detail?.id === active.id && event.detail.revision > active.revision && !busy) message('This project changed in another tab. Reopen it or save a copy.', true); });
    window.addEventListener('beforeunload', event => { update(); if (dirty) { event.preventDefault(); event.returnValue = ''; } });
    document.addEventListener('keydown', event => {
      if (!(event.ctrlKey || event.metaKey) || event.altKey || confirmation || document.querySelector('dialog[open]:not(#map-project-dialog)')) return;
      if (event.key.toLowerCase() === 's') { event.preventDefault(); saveCurrent(event.shiftKey); }
      else if (event.key.toLowerCase() === 'o') { event.preventDefault(); open(); }
    });
    const serviceBusy = Object.getOwnPropertyDescriptor(PortalProject, 'busy').get;
    Object.defineProperty(PortalProject, 'busy', { get: () => busy || serviceBusy() });
    Object.assign(PortalProject, { save: saveCurrent, openFile, saveLocal: saveCurrent, exportFile: exportCurrent, saveToFolder, newProject, openSaved, importFile: openFile, clearCache });
  }
  root.PortalProjects = { open, renderResume, handoff, save: saveCurrent, exportFile: exportCurrent, saveToFolder, newProject, openSaved, openFile, clearCache, refresh: update, get current() { return { ...active, name:projectTitle() }; }, get dirty() { update(); return dirty; }, get busy() { return busy; } };
  document.addEventListener('portal-ready', init); init();
})(globalThis);
