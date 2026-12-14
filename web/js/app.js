// The dashboard page: dashboards of widgets on a 24-column grid, saved on the server and shared;
// an edit mode to add, arrange (drag the title, the corner grip to resize) and configure widgets;
// a kiosk mode (?kiosk=1) for wall displays; one meter's view (?source=<id>), unsaved until the
// operator names it. Every widget is drawn in one animation loop.

import { loadCatalogue, catalogueOf, sourceById, allSources } from './sources.js';
import { sourceDashboard } from './sourceview.js';
import bars from './widgets/bars.js';
import loudness from './widgets/loudness.js';
import grid from './widgets/grid.js';
import speakers from './widgets/speakers.js';

const TYPES = { bars, loudness, grid, speakers };
const COLS = 24;
const ROW = 30;
const GAP = 8;

const $ = (sel) => document.querySelector(sel);
const params = new URLSearchParams(location.search);
const kiosk = params.has('kiosk');
const board = $('#board');

let names = [];
let name = null;
let dash = null;
const live = new Map(); // widget id -> { el, inst }
let editing = false;
let unsaved = null; // one meter's view (?source=): {id, label}, until it is saved under a name

// ── storage ──

const store = {
  get(k) {
    try {
      return localStorage.getItem(k);
    } catch {
      return null;
    }
  },
  set(k, v) {
    try {
      localStorage.setItem(k, v);
    } catch {
      // private mode
    }
  },
};

async function listDashboards() {
  try {
    names = await (await fetch('/api/dashboards', { cache: 'no-store' })).json();
  } catch {
    names = [];
  }
  const sel = $('#dash-select');
  sel.innerHTML = '';
  const all = names.some((n) => n.name === name) || !name ? names : [...names, { name, title: dash?.title || name }];
  if (unsaved) sel.add(new Option(`${dash?.title || unsaved.label} (not saved)`, '', false, true));
  for (const n of all) sel.add(new Option(n.title || n.name, n.name, false, n.name === name));
}

/** A message over the board (an unknown meter...); empty: none. */
function notice(text) {
  const el = $('#notice');
  el.textContent = text || '';
  el.hidden = !text;
}

let saveTimer = null;
function save() {
  // one meter's view is written only once it has a name (Save)
  if (unsaved) {
    $('#saved').textContent = 'not saved';
    return;
  }
  $('#saved').textContent = '…';
  clearTimeout(saveTimer);
  saveTimer = setTimeout(async () => {
    try {
      const r = await fetch(`/api/dashboards/${name}`, { method: 'PUT', headers: { 'content-type': 'application/json' }, body: JSON.stringify(dash) });
      if (!r.ok) throw new Error(await r.text());
      $('#saved').textContent = 'saved';
      if (!names.some((n) => n.name === name)) listDashboards();
    } catch (e) {
      $('#saved').textContent = 'not saved';
      console.error(e);
    }
  }, 400);
}

function starter() {
  const src = catalogueOf()[0]?.id || null;
  const widgets = [];
  if (src) {
    widgets.push({ id: uid(), type: 'grid', x: 0, y: 0, w: 14, h: 16, title: 'Audio grid', config: { ...grid.defaults, source: src } });
  }
  return { title: 'Main', widgets };
}

function uid() {
  return Math.random().toString(36).slice(2, 10);
}

async function open(n) {
  unsaved = null;
  notice('');
  $('#dash-save').hidden = true;
  name = n;
  store.set('mxl-meter-dashboard:last', n);
  let doc = null;
  try {
    const r = await fetch(`/api/dashboards/${n}`, { cache: 'no-store' });
    if (r.ok) doc = await r.json();
  } catch {
    // offline: the starter
  }
  dash = doc || starter();
  dash.widgets ||= [];
  document.title = `${dash.title || n} · Meters`;
  const url = new URL(location.href);
  url.searchParams.set('d', n);
  url.searchParams.delete('source');
  history.replaceState(null, '', url);
  render();
  listDashboards();
}

/** One meter's view: built when its init arrives (its slots), shown at once, stored nowhere. */
function openSource(c) {
  unsaved = { id: c.id, label: c.label };
  name = null;
  dash = { title: c.label, widgets: [] };
  document.title = `${c.label} · Meters`;
  $('#dash-save').hidden = false;
  $('#saved').textContent = 'not saved';
  render();
  listDashboards();
  notice(`waiting for ${c.label}…`);
  // once: a later init (a reconnect) leaves the operator's arrangement alone
  let built = false;
  let off = null;
  off = sourceById(c.id).onInit((init) => {
    if (built) return;
    built = true;
    off?.();
    // the operator may have left for another dashboard, or begun one, meanwhile
    if (unsaved?.id !== c.id || dash.widgets.length) return;
    notice('');
    const title = dash.title;
    dash = sourceDashboard(c, init, uid);
    dash.title = title;
    render();
  });
  if (built) off(); // init was there already
}

/** Keeps one meter's view as a dashboard of its own, under the name the operator gives. */
function saveAs() {
  const title = prompt('Save this view as the dashboard', dash.title || unsaved?.label || '');
  if (!title) return;
  const n = slug(title);
  if (names.some((x) => x.name === n) && !confirm(`A dashboard "${n}" exists. Replace it for everyone?`)) return;
  unsaved = null;
  $('#dash-save').hidden = true;
  notice('');
  name = n;
  dash.title = title;
  document.title = `${title} · Meters`;
  store.set('mxl-meter-dashboard:last', n);
  const url = new URL(location.href);
  url.searchParams.set('d', n);
  url.searchParams.delete('source');
  history.replaceState(null, '', url);
  save();
}

function slug(title) {
  return title.toLowerCase().replace(/[^a-z0-9_-]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 64) || uid();
}

// ── widgets ──

function render() {
  for (const { inst } of live.values()) inst?.destroy();
  live.clear();
  board.innerHTML = '';
  for (const w of dash.widgets) mount(w);
  fitBoard();
}

function fitBoard() {
  const rows = Math.max(10, ...dash.widgets.map((w) => w.y + w.h));
  board.style.height = `${rows * ROW + (editing ? 6 * ROW : 0)}px`;
}

function place(el, w) {
  el.style.left = `calc(${(w.x / COLS) * 100}% )`;
  el.style.width = `calc(${(w.w / COLS) * 100}% - ${GAP}px)`;
  el.style.top = `${w.y * ROW}px`;
  el.style.height = `${w.h * ROW - GAP}px`;
}

function mount(w) {
  const type = TYPES[w.type];
  const el = document.createElement('section');
  el.className = 'widget';
  el.innerHTML = `
    <div class="whead"><span class="title"></span>
      <button data-a="settings" title="Settings">⚙</button><button data-a="remove" title="Remove">✕</button></div>
    <div class="wbody"></div><div class="grip" title="Resize"></div>`;
  place(el, w);
  board.appendChild(el);
  const body = el.querySelector('.wbody');
  const cfg = { ...(type?.defaults || {}), ...(w.config || {}) };
  el.querySelector('.title').textContent = w.title || titleOf(w, cfg);
  // the target's name arrives with the source's init
  if (!w.title) sourceById(cfg.source)?.onInit(() => {
    if (el.isConnected) el.querySelector('.title').textContent = titleOf(w, cfg);
  });
  let inst = null;
  if (!type) {
    body.textContent = `unknown widget '${w.type}'`;
  } else {
    try {
      inst = type.create(body, cfg);
    } catch (e) {
      body.textContent = String(e);
      console.error(e);
    }
  }
  live.set(w.id, { el, inst });
  el.querySelector('[data-a="settings"]').onclick = () => settings(w);
  el.querySelector('[data-a="remove"]').onclick = () => {
    if (!confirm(`Remove "${el.querySelector('.title').textContent}"?`)) return;
    dash.widgets = dash.widgets.filter((x) => x !== w);
    live.get(w.id)?.inst?.destroy();
    live.delete(w.id);
    el.remove();
    fitBoard();
    save();
  };
  dragging(el, w);
}

function remount(w) {
  const l = live.get(w.id);
  l?.inst?.destroy();
  l?.el.remove();
  live.delete(w.id);
  mount(w);
}

function titleOf(w, cfg) {
  const type = TYPES[w.type];
  const src = sourceById(cfg.source);
  const what = type?.titleFor?.(cfg) || type?.title;
  if (cfg.target && src) return `${what} · ${src.targetLabel(cfg.target)}`;
  return type?.title || w.type;
}

/** Edit mode: the title bar moves a widget, the grip resizes it, both snap to the grid. */
function dragging(el, w) {
  const start = (e, resize) => {
    if (!editing || e.button !== 0 || e.target.closest('button')) return;
    e.preventDefault();
    const col = board.clientWidth / COLS;
    const from = { x: e.clientX, y: e.clientY, w: { ...w } };
    const move = (ev) => {
      const dx = Math.round((ev.clientX - from.x) / col), dy = Math.round((ev.clientY - from.y) / ROW);
      if (resize) {
        w.w = Math.max(2, Math.min(COLS - w.x, from.w.w + dx));
        w.h = Math.max(2, from.w.h + dy);
      } else {
        w.x = Math.max(0, Math.min(COLS - w.w, from.w.x + dx));
        w.y = Math.max(0, from.w.y + dy);
      }
      place(el, w);
    };
    const up = () => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
      if (w.x !== from.w.x || w.y !== from.w.y || w.w !== from.w.w || w.h !== from.w.h) {
        fitBoard();
        save();
      }
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
  };
  el.querySelector('.whead').addEventListener('pointerdown', (e) => start(e, false));
  el.querySelector('.grip').addEventListener('pointerdown', (e) => start(e, true));
}

// ── settings ──

function field(f, value) {
  const wrap = document.createElement('div');
  const id = `f-${f.key}`;
  if (f.type === 'checkbox') {
    wrap.innerHTML = `<label class="check"><input type="checkbox" id="${id}"> ${f.label}</label>`;
    wrap.querySelector('input').checked = !!value;
    return wrap;
  }
  wrap.innerHTML = `<label for="${id}">${f.label}</label>`;
  // the field's rules, one click away (an operator types layouts, not code)
  let help = null;
  if (f.help) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'help-btn';
    btn.textContent = '?';
    btn.title = 'How to fill this in';
    btn.setAttribute('aria-expanded', 'false');
    wrap.querySelector('label').appendChild(btn);
    help = document.createElement('div');
    help.className = 'help';
    help.hidden = true;
    help.innerHTML = f.help;
    btn.onclick = () => {
      help.hidden = !help.hidden;
      btn.setAttribute('aria-expanded', String(!help.hidden));
    };
    // an example in the help fills the field
    help.addEventListener('click', (e) => {
      const ex = e.target.closest('[data-example]');
      if (!ex) return;
      const input = document.getElementById(id);
      input.value = ex.dataset.example;
      input.dispatchEvent(new Event('input'));
    });
  }
  let input;
  if (f.type === 'select') {
    input = document.createElement('select');
    for (const [v, l] of f.options || []) input.add(new Option(l, v));
    input.value = String(value ?? '');
  } else {
    input = document.createElement('input');
    input.type = f.type === 'number' ? 'number' : 'text';
    if (f.type === 'number') input.step = 'any';
    input.value = value ?? '';
    if (f.list) {
      const dl = document.createElement('datalist');
      dl.id = `${id}-list`;
      for (const v of f.list) dl.appendChild(new Option(v));
      wrap.appendChild(dl);
      input.setAttribute('list', dl.id);
    }
  }
  input.id = id;
  wrap.appendChild(input);
  // a live reading of what is typed: what it means, or what is wrong with it
  if (f.check) {
    const line = document.createElement('div');
    line.className = 'check-line';
    const update = () => {
      const r = f.check(input.value);
      line.textContent = r.text;
      line.classList.toggle('bad', !!r.bad);
    };
    input.addEventListener('input', update);
    update();
    wrap.appendChild(line);
  }
  if (help) wrap.appendChild(help);
  return wrap;
}

function readField(f) {
  const input = document.getElementById(`f-${f.key}`);
  if (!input) return undefined;
  if (f.type === 'checkbox') return input.checked;
  if (f.type === 'number' || f.numeric) return input.value === '' ? null : Number(input.value);
  return input.value;
}

/** The targets of a source: its slots, then the audio flows of its domain. */
function fillTargets(select, sourceId, current) {
  select.innerHTML = '';
  const src = sourceById(sourceId);
  const fill = (init) => {
    select.innerHTML = '';
    const slots = document.createElement('optgroup');
    slots.label = 'Slots (IS-05)';
    for (const s of init.topology.slots) slots.appendChild(new Option(`${s.label}${s.active ? '' : ' (inactive)'}`, `slot:${s.id}`));
    const flows = document.createElement('optgroup');
    flows.label = 'Flows of the domain';
    for (const f of init.topology.available) flows.appendChild(new Option(`${f.label} (${f.channels} ch)`, `flow:${f.id}`));
    select.append(slots, flows);
    if (current) select.value = `${current.kind}:${current.id}`;
  };
  if (src?.init) fill(src.init);
  else {
    select.add(new Option('waiting for the source…', ''));
    src?.onInit((init) => {
      if (select.isConnected) fill(init);
    });
  }
}

function settings(w) {
  const type = TYPES[w.type];
  const cfg = { ...(type.defaults || {}), ...(w.config || {}) };
  $('#settings-title').textContent = type.title;
  const box = $('#settings-fields');
  box.innerHTML = '';
  box.appendChild(field({ key: 'title', label: 'Title (empty: automatic)', type: 'text' }, w.title || ''));
  const srcOptions = catalogueOf().map((c) => [c.id, c.label]);
  if (cfg.source && !srcOptions.some(([id]) => id === cfg.source)) srcOptions.push([cfg.source, `${cfg.source} (not found now)`]);
  box.appendChild(field({ key: 'source', label: 'Meter', type: 'select', options: srcOptions }, cfg.source || srcOptions[0]?.[0]));
  let target = null;
  if (type.needsTarget !== false) {
    target = field({ key: 'target', label: 'What it meters', type: 'select', options: [] }, '');
    box.appendChild(target);
    const tsel = target.querySelector('select');
    const ssel = $('#f-source');
    fillTargets(tsel, ssel.value, cfg.target);
    ssel.onchange = () => fillTargets(tsel, ssel.value, null);
  }
  for (const f of type.fields || []) box.appendChild(field(f, cfg[f.key]));
  // a select whose options follow another field (the loudness programme follows the layout)
  for (const f of (type.fields || []).filter((f) => f.optionsFrom)) {
    const sel = document.getElementById(`f-${f.key}`);
    const dep = document.getElementById(`f-${f.optionsFrom.key}`);
    const refill = () => {
      const keep = sel.value;
      sel.innerHTML = '';
      for (const [v, l] of f.optionsFrom.options(dep.value)) sel.add(new Option(l, v));
      if ([...sel.options].some((o) => o.value === keep)) sel.value = keep;
    };
    refill();
    sel.value = String(cfg[f.key] ?? sel.value);
    if (sel.selectedIndex < 0) sel.selectedIndex = 0;
    dep.addEventListener('input', refill);
    dep.addEventListener('change', refill);
  }
  const dlg = $('#settings');
  dlg.onclose = () => {
    if (dlg.returnValue !== 'ok') return;
    const next = { ...cfg };
    next.source = $('#f-source').value || null;
    if (target) {
      const v = $('#f-target').value;
      const i = v.indexOf(':');
      next.target = i > 0 ? { kind: v.slice(0, i), id: v.slice(i + 1) } : null;
    }
    for (const f of type.fields || []) next[f.key] = readField(f);
    w.config = next;
    w.title = $('#f-title').value.trim() || undefined;
    remount(w);
    save();
  };
  dlg.returnValue = '';
  dlg.showModal();
}

// ── toolbar ──

function setEditing(on) {
  editing = on;
  document.body.classList.toggle('editing', on);
  $('#edit-toggle').classList.toggle('on', on);
  $('#edit-toggle').textContent = on ? 'Done' : 'Edit';
  fitBoard();
}

function toolbar() {
  const add = $('#add-widget');
  for (const [k, t] of Object.entries(TYPES)) add.add(new Option(t.title, k));
  add.onchange = () => {
    const type = add.value;
    add.value = '';
    if (!type) return;
    const bottom = Math.max(0, ...dash.widgets.map((w) => w.y + w.h));
    const size = { bars: [6, 10], loudness: [10, 9], grid: [12, 14], speakers: [7, 10] }[type] || [8, 8];
    const w = { id: uid(), type, x: 0, y: bottom, w: size[0], h: size[1], config: { ...(TYPES[type].defaults || {}), source: catalogueOf()[0]?.id || null } };
    dash.widgets.push(w);
    mount(w);
    fitBoard();
    settings(w);
  };
  $('#edit-toggle').onclick = () => setEditing(!editing);
  $('#dash-select').onchange = (e) => open(e.target.value);
  $('#dash-new').onclick = () => {
    const title = prompt('Name of the new dashboard');
    if (!title) return;
    const n = slug(title);
    unsaved = null;
    $('#dash-save').hidden = true;
    notice('');
    name = n;
    dash = { title, widgets: [] };
    render();
    save();
    setEditing(true);
    listDashboards();
  };
  $('#dash-rename').onclick = () => {
    const title = prompt('Title', dash.title || name);
    if (!title) return;
    dash.title = title;
    document.title = `${title} · Meters`;
    save();
    setTimeout(listDashboards, 600);
  };
  $('#dash-save').onclick = saveAs;
  $('#dash-delete').onclick = async () => {
    // an unsaved view has nothing on the server: leaving it is enough
    if (unsaved) {
      if (confirm(`Close the unsaved view of ${unsaved.label}?`)) open(names[0]?.name || 'main');
      return;
    }
    if (!confirm(`Delete the dashboard "${dash.title || name}" for everyone?`)) return;
    await fetch(`/api/dashboards/${name}`, { method: 'DELETE' });
    await listDashboards();
    open(names[0]?.name || 'main');
  };
  $('#kiosk').onclick = () =>
    window.open(unsaved ? `?source=${encodeURIComponent(unsaved.id)}&kiosk=1` : `?d=${encodeURIComponent(name)}&kiosk=1`, '_blank');
}

function showSources() {
  const el = $('#sources');
  el.innerHTML = '';
  for (const s of allSources()) {
    const span = document.createElement('span');
    span.className = s.status;
    span.title = s.lastError || s.status;
    span.innerHTML = `<span class="dot"></span>`;
    span.append(s.label());
    el.appendChild(span);
  }
}

// ── loop ──

let last = performance.now();
function loop(now) {
  const dt = Math.min(0.1, (now - last) / 1000);
  last = now;
  for (const { inst } of live.values()) {
    try {
      inst?.frame(dt);
    } catch (e) {
      console.error(e);
    }
  }
  requestAnimationFrame(loop);
}

async function boot() {
  if (kiosk) document.body.classList.add('kiosk');
  toolbar();
  await loadCatalogue();
  setInterval(loadCatalogue, 15000);
  setInterval(showSources, 1000);
  await listDashboards();
  // ?source=<id>: one meter (a registry meter's id is its IS-04 Device id), from its ui-meters control
  const want = params.get('source');
  const c = want && catalogueOf().find((x) => x.id === want);
  if (c) openSource(c);
  else {
    await open(params.get('d') || store.get('mxl-meter-dashboard:last') || names[0]?.name || 'main');
    if (want) notice(`meter ${want} not in the registry`);
  }
  requestAnimationFrame(loop);
}

boot();
