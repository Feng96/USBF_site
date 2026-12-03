/* A navigation step changes the camera. Named views travel with an editable Project. */
(function (root) {
  'use strict';
  const $ = selector => document.querySelector(selector);
  const ui = text => root.PortalI18n?.t(text) || text;
  let map, history = [], cursor = -1, pausing = false, jumping = false;
  let bookmarks = [], editing = null, invoker = null, removed = null;

  function camera() {
    const center = map.getCenter().wrap();
    return {center: [center.lng, center.lat], zoom: map.getZoom(), pitch: map.getPitch(), bearing: map.getBearing(), view3d: root.portal.view3d};
  }
  function same(a, b) {
    return a && b && a.view3d === b.view3d && ['zoom','pitch','bearing'].every(k => Math.abs(a[k] - b[k]) < 1e-7)
      && a.center.every((n, i) => Math.abs(n - b.center[i]) < 1e-7);
  }
  function controls() {
    const previous = $('[data-map-history="previous"]'), next = $('[data-map-history="next"]');
    previous.disabled = cursor < 1;
    next.disabled = cursor + 1 >= history.length;
    previous.title = previous.disabled ? ui('Pan or zoom to build your map history.') : '';
    next.title = next.disabled ? ui('Return to a previous view first.') : '';
  }
  function remember() {
    if (!map || pausing || jumping) return;
    const view = camera();
    if (same(history[cursor], view)) return;
    history.splice(cursor + 1);
    history.push({...view, place: $('#map-place-name').textContent});
    if (history.length > 64) history.shift();
    cursor = history.length - 1;
    controls();
  }
  function resetHistory() {
    history = map ? [{...camera(), place: $('#map-place-name').textContent}] : [];
    cursor = history.length - 1;
    controls();
  }
  function jump(view) {
    map.stop();
    if (root.portal.view3d !== view.view3d) root.portal.setViewMode(view.view3d, false);
    map.jumpTo({center: view.center, zoom: view.zoom, bearing: view.bearing, pitch: view.pitch});
    if (view.name || view.place) $('#map-place-name').textContent = view.name || view.place;
    map.getCanvas().focus({preventScroll: true});
  }
  function step(offset) {
    const index = cursor + offset;
    if (!map || index < 0 || index >= history.length || pausing) return;
    history[cursor].place = $('#map-place-name').textContent;
    jumping = true;
    try { jump(history[index]); cursor = index; }
    finally { jumping = false; controls(); }
  }
  function setMessage(text) {
    $('#map-bookmark-status').textContent = text;
  }
  function endEdit() {
    editing = null;
    $('#map-bookmark-form').reset();
    $('#map-bookmark-edit-options').hidden = true;
    $('#map-bookmark-save').textContent = 'Bookmark current view';
  }
  function list() {
    const target = $('#map-bookmark-list');
    target.replaceChildren();
    $('#map-bookmark-empty').hidden = bookmarks.length > 0;
    for (const [index, item] of bookmarks.entries()) {
      const row = document.createElement('li');
      const go = document.createElement('button'), edit = document.createElement('button');
      go.type = edit.type = 'button';
      go.className = 'bookmark-location';
      go.dataset.bookmarkGo = index;
      go.dataset.i18nIgnore = '';
      go.textContent = item.name;
      edit.dataset.bookmarkEdit = index;
      edit.textContent = ui('Edit');
      edit.setAttribute('aria-label', ui('Edit bookmark') + ' · ' + item.name);
      row.append(go, edit);
      target.append(row);
    }
  }
  function changed(message) {
    endEdit();
    list();
    setMessage(message);
    $('#map-bookmark-handoff').hidden = false;
    $('#map-bookmark-undo').hidden = !removed;
    document.dispatchEvent(new CustomEvent('portal-presentation-changed'));
  }
  function edit(index) {
    editing = index;
    $('#map-bookmark-name').value = bookmarks[index].name;
    $('#map-bookmark-update-camera').checked = false;
    $('#map-bookmark-edit-options').hidden = false;
    $('#map-bookmark-save').textContent = 'Save changes';
    $('#map-bookmark-name').focus();
    $('#map-bookmark-name').select();
    setMessage('');
  }
  function save(event) {
    event.preventDefault();
    const field = $('#map-bookmark-name'), name = field.value.trim();
    const fail = message => { setMessage(message); field.focus(); };
    if (!name) return fail('Enter a name for this view.');
    if (bookmarks.some((item, i) => i !== editing && item.name.toLowerCase() === name.toLowerCase()))
      return fail('A bookmark already has that name. Choose another name.');
    if (editing === null) {
      if (bookmarks.length >= root.PortalProjectCore.limits.bookmarks) return fail('This Project has reached its bookmark limit.');
      bookmarks.push({name, ...camera()});
    } else {
      bookmarks[editing] = {...($('#map-bookmark-update-camera').checked ? camera() : bookmarks[editing]), name};
    }
    removed = null;
    changed('Bookmark saved in the open map. Save the Project to keep it.');
    field.focus();
  }
  function open(button) {
    if (!map || root.PortalReadOnlyMode) return;
    invoker = button.closest('details')?.querySelector('summary') || button;
    removed = null;
    $('#map-bookmark-undo').hidden = true;
    $('#map-bookmark-handoff').hidden = !root.PortalProjects?.dirty;
    endEdit(); list(); setMessage('');
    $('#map-bookmarks-dialog').showModal();
    (bookmarks.length ? $('[data-bookmark-go]') : $('#map-bookmark-name')).focus();
  }
  function init() {
    if (map || !root.portal?.ready || root.PortalReadOnlyMode) return;
    map = root.portal.map;
    resetHistory();
    map.on('movestart', () => {
      if (!pausing && !jumping && history[cursor]) history[cursor].place = $('#map-place-name').textContent;
    });
    map.on('moveend', remember);
    const dialog = $('#map-bookmarks-dialog');
    $('#map-bookmark-form').addEventListener('submit', save);
    $('#map-bookmark-handoff').addEventListener('click', () => { invoker = null; dialog.close(); });
    dialog.addEventListener('close', () => {
      if (invoker?.getClientRects().length) invoker.focus({preventScroll: true});
      invoker = null;
    });
    document.addEventListener('click', event => {
      const button = event.target.closest('button');
      if (!button) return;
      if (button.dataset.mapHistory) return step(button.dataset.mapHistory === 'previous' ? -1 : 1);
      if (button.hasAttribute('data-open-bookmarks')) return open(button);
      if (!dialog.contains(button)) return;
      if (button.hasAttribute('data-bookmarks-close')) { dialog.close(); return; }
      if (button.hasAttribute('data-bookmark-go')) {
        const view = bookmarks[Number(button.dataset.bookmarkGo)];
        if (view) {
          invoker = null; dialog.close();
          jumping = true;
          try { jump(view); } finally { jumping = false; remember(); }
        }
      } else if (button.hasAttribute('data-bookmark-edit')) {
        edit(Number(button.dataset.bookmarkEdit));
      } else if (button.hasAttribute('data-bookmark-cancel')) {
        const index = editing;
        endEdit(); setMessage('');
        dialog.querySelector('[data-bookmark-edit="'+index+'"]')?.focus();
      } else if (button.hasAttribute('data-bookmark-delete') && editing !== null) {
        const index = editing;
        removed = {index, view: bookmarks.splice(index, 1)[0]};
        changed('Bookmark removed from the open map.');
        (dialog.querySelector('[data-bookmark-edit="'+Math.min(index,bookmarks.length-1)+'"]') || $('#map-bookmark-name')).focus();
      } else if (button.id === 'map-bookmark-undo' && removed) {
        const {index, view} = removed;
        bookmarks.splice(index, 0, view);
        removed = null;
        changed('Bookmark restored.');
        dialog.querySelector('[data-bookmark-edit="'+index+'"]')?.focus();
      }
    });
    document.addEventListener('portal-language-changed', () => {
      controls();
      if (dialog.open) list();
    });
  }
  root.PortalMapViews = {
    serialize: () => bookmarks.map(item => ({...item, center: item.center.slice()})),
    restore(items) {
      bookmarks = (items || []).map(item => ({...item, center: item.center.slice()}));
      if (map) resetHistory();
    },
    suspendHistory(value) { pausing = value; },
    resetHistory
  };
  document.addEventListener('portal-ready', init);
  init();
})(globalThis);
