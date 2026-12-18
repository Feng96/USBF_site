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
  function setOpen(key, open) {
    const section = sections.get(key);
    if (!section) return;
    section.body.hidden = !open;
    section.toggle.setAttribute('aria-expanded', String(open));
  }
  function expand(key) { setOpen(key, true); }
  function show(key) {
    root.PortalInterface?.revealPanel('sidebar');
    root.PortalSidebar.open('layers');
    expand(key);
    sections.get(key)?.toggle.scrollIntoView({block: 'start'});
  }
  function section(key, title, addTitle, add, open) {
    const container = element('section', 'pc-section'), head = element('div', 'pc-heading');
    container.dataset.contentsSection = key;
    const body = element('div', 'pc-body'), count = element('span', 'pc-count', '0');
    body.id = 'contents-' + key;
    const toggle = button('pc-toggle', '', () => setOpen(key, body.hidden));
    toggle.setAttribute('aria-controls', body.id);
    const heading = element('span', '', title);
    heading.id = body.id + '-title';
    heading.setAttribute('data-i18n', '');
    container.setAttribute('aria-labelledby', heading.id);
    toggle.append(heading, count);
    const plus = button('pc-plus', '+', add);
    plus.setAttribute('aria-label', addTitle);
    plus.title = addTitle;
    plus.setAttribute('data-i18n-title', '');
    plus.setAttribute('data-i18n-aria-label', '');
    head.append(toggle, plus);
    container.append(head, body);
    panel.append(container);
    sections.set(key, {body, count, toggle, plus});
    setOpen(key, open);
    return body;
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
    if (current && !onMap && !root.PortalReadOnlyMode) {
      const quick = button('pc-quick', '+', () => addToMap(l, root.PortalAtlas.current(), true));
      quick.title = ui('Add to current map');
      quick.setAttribute('aria-label', quick.title + ' · ' + l.cfg.name);
      row.append(quick);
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
    sections.get('data').count.textContent = q ? shown + ' / ' + list.children.length : String(shown);
  }
  function render() {
    if (!panel) return;
    const all = library(), data = all.filter(l => !isArea(l)), allMaps = maps(), current = root.PortalAtlas?.current();
    const locked = !!root.PortalReadOnlyMode;
    for (const node of sections.values()) node.plus.hidden = locked;
    sections.get('areas').count.textContent = all.length - data.length;
    sections.get('map').count.textContent = current ? current.layerIds.length : all.length;
    if (!data.length) search.value = '';
    search.hidden = !data.length;
    const existing = new Map(Array.from(list.children, row => [row.dataset.projectDataset, row]));
    data.reverse().forEach((l, index) => {
      const row = datasetRow(l, allMaps, current), prev = existing.get(l.id);
      row.hidden = !!prev?.hidden;
      if (prev && prev.isEqualNode(row) && prev === list.children[index] && prev._source === l) return;
      const focus = prev?.contains(document.activeElement);
      row._source = l;
      prev?.remove();
      list.insertBefore(row, list.children[index] || null);
      if (focus) row.firstElementChild.focus({preventScroll: true});
    });
    for (const [id, row] of existing) if (!root.PortalLayers.layers.has(id) || isArea(root.PortalLayers.layers.get(id))) row.remove();
    filter();
    if (dialog.open && root.PortalLayers.layers.get(inspection.id) !== inspection) dialog.close();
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
    const data = section('data', 'Project Data', 'Add data to the project', () => root.PortalLayers.open('catalog'), true);
    const areas = section('areas', 'Study Areas', 'Create Study Area', () => {
      expand('areas');
      root.PortalStudyAreas.open();
    }, false);
    const map = section('map', 'Map Layers', 'Add a dataset to this map', () => {
      const available = list.querySelector('.pc-quick');
      if (!available) return root.PortalLayers.open('catalog');
      show('data');
      search.value = '';
      filter();
      available.focus();
    }, true);
    map.append(...controls);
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
    data.append(search, list, empty);
    dialog = element('dialog', 'pc-dialog');
    dialog.id = 'project-dataset-dialog';
    dialog.setAttribute('aria-labelledby', 'pc-dialog-name');
    dialog.setAttribute('data-i18n-ignore', '');
    dialog.addEventListener('close', () => { if (!dialog.open) { inspection = null; dialog.replaceChildren(); } });
    document.body.append(dialog);
    root.PortalStudyAreas.mount(areas);
    // Register after Atlas so a newly added dataset has its membership before we count it.
    for (const key of ['portal-layers-changed', 'portal-atlas-changed', 'portal-native-engine-changed', 'portal-language-changed']) {
      document.addEventListener(key, () => {
        render();
        if (dialog.open && key !== 'portal-layers-changed') inspect(inspection);
      });
    }
    render();
  }
  root.PortalProjectContents = {expand, show, render, inspect, removeFromProject};
  if (root.portal?.ready) mount();
  else document.addEventListener('portal-ready', mount, {once: true});
})(window);
