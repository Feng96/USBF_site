/* The project owns each source once. Maps reference it by ID and never duplicate the records. */
(function (root) {
  'use strict';
  const $ = selector => document.querySelector(selector);
  const ui = (key, values) => root.PortalI18n?.t(key, values) || key;
  const library = () => Array.from(root.PortalLayers.layers.values());
  const isArea = l => root.PortalDataWorkspace.isArea(l);
  const maps = () => root.PortalAtlas?.maps() || [];
  const mapName = m => m.defaultName ? ui(m.name) : m.name;
  const inMap = (m, l) => m.layerIds.includes(l.id);
  const sections = new Map();
  let panel, dialog, inspection, search, list, empty;
  function element(tag, cls, value) {
    const node = document.createElement(tag);
    if (cls) node.className = cls;
    if (value != null) node.textContent = value;
    return node;
  }
  function button(cls, title, action) {
    const node = element('button', cls, title);
    node.type = 'button';
    node.addEventListener('click', action);
    return node;
  }
  let view = 'map', lastMap, nav, frameTools, sourceLink;
  function expand(key) {
    if (!sections.has(key)) return;
    const switched = key !== view;
    view = key;
    for (const [id, section] of sections) section.hidden = id !== view;
    panel.dataset.contentsView = view;
    if (switched) {
      panel.scrollTop = 0;
      if (key === 'data') { search.value = ''; filter(); }
      navigation();
    }
  }
  function show(key) {
    root.PortalInterface?.revealPanel('sidebar');
    root.PortalSidebar.open('layers');
    expand(key);
  }
  function section(key, title) {
    const container = element('section', 'pc-section');
    container.dataset.contentsSection = key;
    container.id = 'contents-' + key;
    container.hidden = key !== view;
    container.setAttribute('aria-label', title);
    container.setAttribute('data-i18n-aria-label', '');
    panel.append(container);
    sections.set(key, container);
    return container;
  }
  function navigation() {
    const current = root.PortalAtlas?.current(), kind = current?.kind || 'explore';
    const total = library().length, areas = library().filter(isArea).length;
    const locked = !!root.PortalReadOnlyMode;
    panel.dataset.frameKind = kind;
    const key = JSON.stringify([view, kind, total, areas, current?.id, current?.name, ui('Map Layers'), locked]);
    if (nav.dataset.state === key) return;
    nav.dataset.state = key;
    const links = [];
    function link(target, label, count) {
      const node = button('pc-destination', '', () => {
        show(target);
        if (target === 'data' && !search.hidden && innerWidth > 700) search.focus({preventScroll:true});
        else nav.querySelector('button')?.focus({preventScroll:true});
      });
      node.dataset.contentsOpen = target;
      node.setAttribute('aria-controls','contents-' + target);
      node.append(element('span', '', (target === 'map' ? '‹ ' : '') + ui(label)));
      if (count != null) node.append(element('span','pc-count',String(count)));
      links.push(node);
    }
    if (view !== 'map') link('map', 'Map Layers');
    if (view !== 'data' && !locked) link('data', 'Project Data', total - areas);
    if (view !== 'areas' && !locked && (view !== 'map' || kind === 'analysis')) link('areas', 'Study Areas', areas);
    // Only one destination is needed while browsing or designing a page.
    const inline = view === 'map' && kind !== 'analysis';
    if (inline) $('#sidebar-heading').after(nav);
    else if (nav.parentElement !== panel) panel.prepend(nav);
    nav.replaceChildren(...links);
    nav.hidden = !links.length;
    sourceLink.hidden = locked || total === 0;
    frameTools.replaceChildren();
    if (!locked && kind === 'analysis') {
      const load = element('button', 'pc-main-action', ui('Load records'));
      load.type = 'button';
      load.dataset.layerLoad = '';
      const guide = element('button', 'pc-guide', ui('Count records step by step'));
      guide.type = 'button';
      guide.dataset.layerCountGuide = '';
      frameTools.append(load, guide);
    } else if (!locked && kind === 'layout') {
      frameTools.append(button('pc-main-action', ui('Design page'), () => root.PortalComposer.open('map')));
    }
    frameTools.hidden = !frameTools.childElementCount;
    for (const name of panel.querySelectorAll('[data-pc-target]')) {
      name.textContent = current ? mapName(current) : ui('Current map');
    }
  }
  function setMembership(l, m) {
    if (root.PortalReadOnlyMode || root.PortalLayers.layers.get(l.id) !== l ||
        root.PortalAtlas.current() !== m) return;
    if (inMap(m,l) && l.visible) {
      root.PortalLayers.setVisibility(l.id, false);
    } else {
      root.PortalLayers.clearFilter();
      addToMap(l, m, false);
    }
  }
  function addToMap(l, m, reveal) {
    if (!m || root.PortalReadOnlyMode || !root.PortalAtlas.addLayer(l.id, m.id)) return;
    if (reveal) {
      dialog.close();
      root.PortalLayers.revealLayer(l.id);
    }
  }
  function removeFromProject(l) {
    if (root.PortalReadOnlyMode || !l || root.PortalLayers.layers.get(l.id) !== l) return false;
    const names = maps().filter(m => inMap(m, l)).map(mapName);
    const prompt = [ui('Remove “{name}” from the project?', {name: l.cfg.name})];
    if (names.length) prompt.push(ui('It will also be removed from these maps.') + '\n' + names.join(', '));
    prompt.push(ui('This cannot be undone. Original files on your computer will stay in place.'));
    if (!root.confirm(prompt.join('\n\n'))) return false;
    if (dialog.open && inspection === l) dialog.close();
    root.PortalLayers.remove(l.id);
    return true;
  }
  function facts(l) {
    const purpose = root.PortalLayerPurpose.describe(l), analysis = root.PortalLayerPurpose.section(l) === 'analysis';
    const p = l.data?.provenance || {}, partial = l.viewLimited || p.limited || p.nativeJobStatus === 'partial' || p.workspaceWorkset?.coverage === 'partial';
    const role = analysis ? 'Analysis data' : 'Map preview';
    const format = l.cfg.nativeSource?.format || (l.cfg.nativeSource ? 'GeoParquet' : l.cfg.geoparquet ? 'GeoParquet' : purpose.format);
    const status = l.error ? 'Source unavailable' : partial ? 'Partial coverage' : '';
    return {purpose, role, format, status, analysis};
  }
  function datasetRow(l, allMaps, current) {
    const {role, format, status, analysis} = facts(l);
    const uses = allMaps.filter(m => inMap(m, l)), onMap = current && inMap(current, l);
    const row = element('li', 'pc-row');
    row.dataset.projectDataset = l.id;
    const info = button('pc-info', '', () => inspect(l));
    info.setAttribute('aria-haspopup', 'dialog');
    info.title = ui('Dataset details') + ' · ' + l.cfg.name;
    const label = element('strong', 'pc-name', l.cfg.name);
    const purpose = element('span', 'pc-kind', ui(role));
    if (analysis) purpose.classList.add('pc-ready');
    const formatInfo = element('span', 'pc-format');
    formatInfo.append(purpose, element('span', '', format));
    info.append(label, formatInfo);
    const location = ui(l.visible ? 'On this map' : 'Hidden on this map');
    let membership = current ? ui('Project only') : location;
    if (uses.length === 1) membership = onMap ? location : mapName(uses[0]);
    if (uses.length > 1) membership = ui('Used on {count} maps', {count: uses.length}) + (onMap ? ' · ' + location : '');
    const state = element('span', 'pc-location', membership);
    if (status) state.prepend(element('b', '', ui(status) + ' · '));
    info.append(state);
    row.append(info);
    if (current && !root.PortalReadOnlyMode) {
      const action = !onMap ? 'add' : l.visible ? 'hide' : 'show';
      const quick = button('pc-quick', ui({add:'Add',hide:'Hide',show:'Show'}[action]), () => setMembership(l,current));
      quick.dataset.pcAction = action;
      quick.title = ui({add:'Add to current map',hide:'Hide on this map',show:'Show layer'}[action]);
      quick.setAttribute('aria-label', quick.title + ' · ' + l.cfg.name);
      row.append(quick);
      row._map = current;
    }
    const p = l.data?.provenance?.workspaceWorkset;
    row.dataset.search = [l.cfg.name, role, ui(role), format, p?.sourceFormat, p?.sourceName, ...uses.map(mapName)].join(' ').toLowerCase();
    return row;
  }
  function filter() {
    const q = search.value.trim().toLowerCase();
    let shown = 0;
    for (const row of list.children) {
      row.hidden = !!q && !row.dataset.search.includes(q);
      if (!row.hidden) shown++;
    }
    empty.hidden = shown > 0;
    empty.textContent = ui(list.children.length ? 'No matching datasets.' : 'Data added to any map will appear here.');
    search.setAttribute('aria-describedby','pc-search-summary');
    $('#pc-search-summary').textContent = ui('Project Data') + ' · ' + shown + ' / ' + list.children.length;
  }
  function render() {
    if (!panel) return;
    const all = library(), data = all.filter(l => !isArea(l)), allMaps = maps(), current = root.PortalAtlas?.current();
    if (lastMap !== current) {
      lastMap = current;
      expand('map');
      panel.scrollTop = 0;
      root.PortalLayers.clearFilter();
    }
    navigation();
    if (!data.length) search.value = '';
    search.hidden = !data.length;
    const existing = new Map(Array.from(list.children, row => [row.dataset.projectDataset, row]));
    // The project list must not reorder itself when a map changes draw order.
    data.sort((a,b) => a.cfg.name.localeCompare(b.cfg.name) || a.id.localeCompare(b.id)).forEach((l, index) => {
      const row = datasetRow(l, allMaps, current), prev = existing.get(l.id);
      row.hidden = !!prev?.hidden;
      if (prev && prev.isEqualNode(row) && prev === list.children[index] && prev._source === l && prev._map === row._map) return;
      const focus = prev?.contains(document.activeElement) && (document.activeElement.matches('.pc-quick') ? '.pc-quick' : '.pc-info');
      row._source = l;
      prev?.remove();
      list.insertBefore(row, list.children[index] || null);
      if (focus) row.querySelector(focus)?.focus({preventScroll: true});
    });
    for (const [id, row] of existing) if (!root.PortalLayers.layers.has(id) || isArea(root.PortalLayers.layers.get(id))) row.remove();
    filter();
    if (dialog.open && root.PortalLayers.layers.get(inspection?.id) !== inspection) dialog.close();
  }

  // An extract can be loaded elsewhere only through the original source.
  // Without it, offer a smaller extract from the available features.
  function loadingOption(l) {
    const workspace = root.PortalDataWorkspace, source = root.PortalDataSources.describe(l);
    const original = l.data?.provenance?.workspaceWorkset?.sourceId;
    let options, label, provider = source;
    if (source.kind === 'provider' && source.originalAvailable) {
      label = 'Choose area & load records';
      options = {layer: l};
    } else if (original) {
      const origin = library().find(other => other !== l && other.cfg.id === original);
      const cfg = origin?.cfg || root.PortalLayers.catalog.find(c => c.id === original);
      if (cfg) {
        const adapter = root.PortalDataSources.describe(origin || {cfg});
        if (adapter.kind === 'provider' && adapter.originalAvailable) {
          label = 'Load another area';
          provider = adapter;
          options = origin ? {layer: origin} : {sourceId: 'catalog:' + original};
        }
      }
    }
    if (!options && (workspace.ready(l) || l.cfg.nativeSource)) {
      label = 'Extract by area';
      options = {layer: l};
    }
    if (!options) return null;
    return {label, options: {...options, focus: 'area', execution: provider.nativeLoad && !provider.browserLoad ? 'native' : 'browser'}};
  }
  function mapTools(l) {
    const box = element('section', 'pc-maps');
    box.append(element('h3', '', ui('Maps in this project')));
    const current = root.PortalAtlas.current();
    for (const m of maps()) {
      const selected = m.id === current.id, used = inMap(m, l);
      const row = element('div', 'pc-map-row');
      row.dataset.contentsMap = m.id;
      const name = element('span', '', mapName(m));
      if (selected) name.append(element('small', '', ui('Current map')));
      row.append(name);
      if (used) {
        const go = button('pc-link', ui('Show layer'), async () => {
          dialog.close();
          if (!selected && !await root.PortalAtlas.switchTo(m.id)) return;
          root.PortalLayers.revealLayer(l.id);
        });
        go.setAttribute('aria-label', ui('Show layer') + ' · ' + mapName(m));
        row.append(go);
      }
      if (!root.PortalReadOnlyMode) {
        const change = button('pc-action', ui(used ? 'Remove from map' : 'Add to map'), () => {
          if (used) {
            root.PortalAtlas.removeLayer(l.id, m.id);
          } else addToMap(l, m, false);
        });
        change.dataset.contentsMembership = used ? 'remove' : 'add';
        change.setAttribute('aria-label', change.textContent + ' · ' + mapName(m));
        row.append(change);
      }
      box.append(row);
    }
    return box;
  }
  function inspect(l) {
    if (root.PortalLayers.layers.get(l.id) !== l) return;
    const {purpose, role, format, analysis} = facts(l), p = l.data?.provenance || {}, native = l.cfg.nativeSource;
    const workspace = root.PortalDataWorkspace, w = p.workspaceWorkset, source = root.PortalDataSources.describe(l);
    let range;
    try { range = workspace.loadingRange(l); } catch { /* Imported provenance can lack usable coordinates. */ }
    const previousMap = dialog.querySelector(':focus')?.closest('[data-contents-map]')?.dataset.contentsMap;
    inspection = l;
    const header = element('div', 'dialog-heading'), heading = element('div');
    const name = element('h2', '', l.cfg.name);
    name.id = 'pc-dialog-name';
    heading.append(element('span', 'eyebrow', ui('Project Data')), name);
    const close = button('icon-button', '×', () => dialog.close());
    close.setAttribute('aria-label', ui('Close'));
    header.append(heading, close);
    const meta = element('dl', 'pc-meta');
    function field(label, value) {
      if (value !== '' && value != null) meta.append(element('dt', '', ui(label)), element('dd', '', value));
    }
    field('Use', ui(role));
    field('Format', format);
    if (!native && analysis && format !== 'GeoJSON') field('Working format', 'GeoJSON');
    if (l.error || role !== purpose.label) field('Status', ui(l.error ? 'Source unavailable' : purpose.label));
    const provenance = w?.sourceName || p.sourceLayer || l.cfg.originalFile?.name || l.cfg.provider || native?.providerId;
    if (typeof provenance === 'string') field('Source', provenance);
    const sourceFormat = w?.sourceFormat || (source.kind === 'provider' && source.originalAvailable ? source.format : null);
    if (sourceFormat && sourceFormat !== format) field('Original format', sourceFormat);
    field('Release', l.displayRelease?.name || l.release?.name || p.release?.name || source.releaseId);
    if (analysis) {
      const desc = workspace.describe(l);
      field('Records', desc.count.toLocaleString());
      field('Coverage', ui(desc.coverage));
      field('Loading boundary', w?.area?.label || p.scope?.label || p.range?.label);
      if (range) field('Bounds (EPSG:4326)', range.bounds.map(v => v.toFixed(5)).join(', '));
      else if (!native && l.cfg.type === 'geojson' && Array.isArray(l.bounds)) {
        const box = l.bounds.flat();
        if (box.length === 4 && box.every(Number.isFinite)) {
          field('Data extent (EPSG:4326)', box.map(v => v.toFixed(5)).join(', '));
          field('Extent type', ui('Bounding box of the records. Saving a Study Area is optional.'));
        }
      }
    }
    const bytes = native?.bytes || l.cfg.originalFile?.size;
    if (bytes > 0) field('File size', (bytes / 1048576).toLocaleString(undefined, {maximumFractionDigits: 3}) + ' MiB');
    dialog.replaceChildren(header, meta, element('p', 'pc-note', ui(purpose.note)));
    const tools = element('div', 'pc-tools');
    function tool(id, label, action) {
      const node = button('pc-action', ui(label), async () => {
        node.disabled = true;
        try {
          dialog.close();
          await action();
        } catch (error) {
          root.portal?.toast(ui(error.message));
        } finally { node.disabled = false; }
      });
      node.dataset.contentsAction = id;
      tools.append(node);
    }
    if (!root.PortalReadOnlyMode) {
      const load = loadingOption(l);
      if (load) tool('load', load.label, () => workspace.open(load.options));
      if (range) tool('zoom', 'Zoom to loading boundary', () => root.PortalLayers.fitFeatureBounds(range.bounds));
      if (range) tool('keep', 'Save loading boundary as Study Area', async () => {
        const area = await workspace.keepLoadingArea(l);
        show('areas');
        root.PortalStudyAreas.render();
        root.portal?.toast(ui('Study Area saved') + ' · ' + area.cfg.name);
      });
      if (workspace.ready(l)) tool('area', 'Create Study Area', () => root.PortalStudyAreas.open({layer: l, method: 'extent'}));
    }
    tool('details', 'Source details', () => root.PortalLayers.details(l));
    dialog.append(tools);
    if (root.PortalAtlas) dialog.append(mapTools(l));
    if (!root.PortalReadOnlyMode) dialog.append(button('pc-delete', ui('Remove from project'), () => removeFromProject(l)));
    if (!dialog.open) dialog.showModal();
    else if (previousMap) {
      for (const row of dialog.querySelectorAll('[data-contents-map]')) {
        if (row.dataset.contentsMap === previousMap) row.querySelector('[data-contents-membership]')?.focus({preventScroll:true});
      }
    }
  }
  function mount() {
    if (panel) return;
    panel = $('#layers-panel');
    const controls = Array.from(panel.childNodes);
    panel.dataset.contentsView = 'map';
    nav = element('nav', 'pc-nav');
    nav.setAttribute('aria-label','Contents');
    nav.setAttribute('data-i18n-aria-label','');
    nav.setAttribute('data-i18n-ignore','');
    panel.append(nav);
    const map = section('map', 'Map Layers'), data = section('data', 'Project Data'), areas = section('areas', 'Study Areas');
    frameTools = element('div', 'pc-frame-tools');
    frameTools.setAttribute('data-i18n-ignore','');
    map.append(frameTools, ...controls);
    for (const [container, title, action] of [[data,'Project Data','Add data'],[areas,'Study Areas','Create Study Area']]) {
      const header = element('div','pc-heading'), titles = element('div');
      const name = element('strong','',title), target = element('span','pc-target');
      target.dataset.pcTarget = '';
      target.setAttribute('data-i18n-ignore','');
      name.setAttribute('data-i18n','');
      titles.append(name, target);
      const add = button('pc-plus',action,()=> container === data ? root.PortalLayers.open('catalog') : root.PortalStudyAreas.open());
      add.setAttribute('data-i18n','');
      add.hidden = !!root.PortalReadOnlyMode;
      header.append(titles,add);
      container.append(header);
    }
    sourceLink = button('pc-reuse', 'Use project data', () => {
      $('#data-dialog').close();
      show('data');
    });
    sourceLink.setAttribute('data-i18n','');
    $('#data-dialog .data-dialog-header').insertBefore(sourceLink,$('#close-data-dialog'));
    search = element('input', 'pc-search');
    search.type = 'search';
    search.placeholder = 'Search project data…';
    search.setAttribute('aria-label', 'Search project data');
    search.setAttribute('data-i18n-placeholder', '');
    search.setAttribute('data-i18n-aria-label', '');
    search.addEventListener('input', filter);
    list = element('ul', 'pc-list');
    list.setAttribute('data-i18n-ignore', '');
    empty = element('p', 'pc-empty');
    const summary = element('span','sr-only');
    summary.id = 'pc-search-summary';
    summary.setAttribute('aria-live','polite');
    data.append(search, summary, list, empty);
    dialog = element('dialog', 'pc-dialog');
    dialog.id = 'project-dataset-dialog';
    dialog.setAttribute('aria-labelledby', 'pc-dialog-name');
    dialog.setAttribute('data-i18n-ignore', '');
    dialog.addEventListener('close', () => { if (!dialog.open) { inspection = null; dialog.replaceChildren(); } });
    document.body.append(dialog);
    root.PortalStudyAreas.mount(areas);
    $('#tab-layers').addEventListener('click', () => expand('map'));
    panel.addEventListener('keydown', e => {
      if (e.key === 'Escape' && view !== 'map' && !document.querySelector('dialog[open]')) {
        e.stopPropagation(); expand('map'); nav.querySelector('button')?.focus();
      }
    });
    // Register after Atlas so a newly added dataset has its membership before we count it.
    for (const key of ['portal-layers-changed', 'portal-atlas-changed', 'portal-native-engine-changed', 'portal-language-changed']) {
      document.addEventListener(key, () => {
        render();
        if (dialog.open && inspection && key !== 'portal-layers-changed') inspect(inspection);
      });
    }
    render();
  }
  root.PortalProjectContents = {expand, show, render, inspect, removeFromProject};
  if (root.portal?.ready) mount();
  else document.addEventListener('portal-ready', mount, {once: true});
})(window);
