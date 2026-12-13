import { count, decodeBackup, doneId, encodeBackup, hasTick, isDone, isFound, nextStop } from './core.js';
import { SUPABASE_KEY, SUPABASE_URL } from './config.js';
import { saveAll } from './offline.js';
import { createStore } from './store.js';
import { SESSION_KEY, createSync } from './sync.js';

const PHOTOS = 'https://fbritoferreira.github.io/gta6/';
const app = document.getElementById('app');
const routeCache = new Map();
const sessions = new Map(); // place in each route: { at, from, skipped, undo }
let catalog, items, map, layer, wakeLock;

// Text always goes in as text, never as HTML
function h(tag, props = {}, ...children) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) {
    if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
    else if (k in el && k !== 'list') el[k] = v;
    else if (v !== false && v != null) el.setAttribute(k, v);
  }
  el.append(...children.flat().filter(c => c != null && c !== false));
  return el;
}

function problem(text) {
  const box = document.getElementById('alerts');
  if ([...box.children].some(c => c.firstChild.textContent === text)) return;
  const el = h('div', { role: 'alert', className: 'alert' }, h('span', {}, text),
    h('button', { onclick: () => el.remove(), 'aria-label': 'Dismiss' }, '×'));
  box.append(el);
}

const saved = (key, fallback) => {
  try { return JSON.parse(localStorage.getItem(key)) ?? fallback; } catch { return fallback; }
};
const remember = (key, value) => {
  try { localStorage.setItem(key, JSON.stringify(value)); } catch { /* the store already reports this */ }
};

export const store = createStore(
  { getItem: k => localStorage.getItem(k), setItem: (k, v) => localStorage.setItem(k, v), removeItem: k => localStorage.removeItem(k) },
  problem);

const category = id => catalog.categories.find(c => c.id === id);
const goalOf = (c, which) => which === 'quick' ? c.target : c.pool === c.id ? c.known
  : catalog.categories.filter(x => x.pool === c.pool).reduce((n, x) => n + x.known, 0);
const go = hash => { location.hash = hash; };

async function routesOf(id) {
  if (!routeCache.has(id)) {
    const res = await fetch(`data/routes/${id}.json`);
    if (!res.ok) throw new Error(`Route ${id}: ${res.status}`);
    routeCache.set(id, await res.json());
  }
  return routeCache.get(id);
}

/* ---------- Categories ---------- */

function bar(have, goal) {
  return h('div', { className: 'bar' }, h('i', { style: `width:${Math.min(100, 100 * have / goal)}%` }));
}

function categoryRow(c) {
  const which = c.target ? 'quick' : 'full', goal = goalOf(c, which), have = count(store.get(), c, catalog);
  const done = c.target ? isDone(store.get(), c, catalog) : have >= goal;
  return h('a', { className: `card${done ? ' complete' : ''}`, href: `#/route/${c.id}` },
    h('b', {}, c.name),
    h('span', { className: 'num' }, `${have} / ${goal}${c.unit === 'set' ? ' sets' : ''}`),
    c.doubt && !done && have >= goal && h('small', {}, 'Check in the game'),
    c.pool !== c.id && h('small', {}, 'All four stunt types count together'),
    bar(have, goal));
}

let backup; // kept between redraws, so a half-typed code survives

function backupPanel() {
  const code = h('textarea', { readOnly: true, rows: 3, onfocus: e => e.target.select() });
  const refresh = () => { code.value = encodeBackup(store.get()); };
  store.onChange(refresh);
  refresh();
  const paste = h('textarea', { rows: 3 });
  return h('details', { className: 'panel' }, h('summary', {}, 'Backup'),
    h('p', {}, 'Clearing your browser data erases your progress. Keep this code somewhere safe.'),
    h('label', {}, 'Your backup code', code),
    h('button', {
      onclick: async e => {
        try { await navigator.clipboard.writeText(code.value); e.target.textContent = 'Copied'; } catch { code.select(); }
      },
    }, 'Copy code'),
    h('label', {}, 'Paste a backup code', paste),
    h('button', {
      onclick: () => {
        try { store.absorb(decodeBackup(paste.value)); paste.value = ''; } catch (e) { problem(e.message); }
      },
    }, 'Restore'),
    h('small', {}, 'Restoring adds to your progress and never removes newer changes.'));
}

function homeHeader() {
  const main = catalog.categories.filter(c => c.target);
  const goals = [...new Map(main.map(c => [c.pool, c])).values()];
  const done = goals.filter(c => isDone(store.get(), c, catalog)).length
    + catalog.checklist.filter(c => hasTick(store.get(), `check-${c.id}`, 0)).length;
  const total = goals.length + catalog.checklist.length;
  return h('header', {}, h('h1', {}, 'GTA 6 Routes'), h('p', {}, `${done} of ${total} requirements done`), bar(done, total));
}

function home() {
  const main = catalog.categories.filter(c => c.target);
  const extra = catalog.categories.filter(c => !c.target);
  backup ??= backupPanel();
  app.className = 'home';
  app.replaceChildren(
    homeHeader(),
    h('div', { id: 'account' }),
    h('h2', {}, 'Needed for 100%'), h('nav', { className: 'grid', 'aria-label': 'Needed for 100%' }, main.map(categoryRow)),
    h('h2', {}, 'Checklist'),
    h('p', { className: 'dim' }, 'These have no fixed route. Tick them when the game shows them as done.'),
    h('ul', { className: 'checks' }, catalog.checklist.map(c => h('li', {}, h('label', {},
      h('input', {
        type: 'checkbox', checked: hasTick(store.get(), `check-${c.id}`, 0),
        onchange: e => {
          store.tick(`check-${c.id}`, 0, e.target.checked);
          app.querySelector('header').replaceWith(homeHeader());
        },
      }), c.name)))),
    h('h2', {}, 'Extras'), h('p', { className: 'dim' }, 'Not needed for 100%.'),
    h('nav', { className: 'grid', 'aria-label': 'Extras' }, extra.map(categoryRow)),
    h('div', { id: 'offline' }),
    backup,
    h('footer', {},
      h('p', {}, 'Map data from Open GTA 6 Map (fbritoferreira), CC BY 4.0, changed. ',
        h('a', { href: 'https://github.com/fbritoferreira/gta6' }, 'Source'), ' · ',
        h('a', { href: 'https://creativecommons.org/licenses/by/4.0/' }, 'Licence')),
      h('p', {}, 'Unofficial fan project. Grand Theft Auto belongs to Rockstar Games and Take-Two Interactive.')));
  document.dispatchEvent(new Event('home'));
}

function refreshHome() {
  const focused = document.activeElement, y = window.scrollY;
  home();
  if (focused !== document.activeElement && backup.contains(focused)) focused.focus({ preventScroll: true });
  window.scrollTo(0, y);
}

/* ---------- Account ---------- */

let sync = null, status = 'signed-out';
const STATUS = {
  'signed-out': '', syncing: 'Saving to your account…', synced: 'Logged in. Progress is up to date.',
  waiting: 'Logged in. Your account can’t be reached, so progress is saved on this device and uploads later.',
  'login-needed': 'Your login has expired. Progress is still saved on this device. Log in again to sync it.',
  'login-failed': 'Login did not finish. Your progress is unchanged.',
};

function accountPanel() {
  const box = document.getElementById('account');
  if (!box || !sync) return;
  const inside = ['syncing', 'synced', 'waiting'].includes(status);
  const login = h('button', { className: 'main', onclick: () => sync.signIn() }, 'Log in with Discord');
  const remove = h('button', {
    onclick: async () => {
      if (!confirm('Delete your account and the progress saved online? Progress on this device stays.')) return;
      try { await sync.deleteAccount(); } catch { problem('Your account could not be deleted. Check your connection and try again.'); }
    },
  }, 'Delete my account');
  box.className = 'panel';
  box.replaceChildren(h('h2', {}, 'Sync across devices'),
    h('p', { 'data-testid': 'account', 'aria-live': 'polite' }, STATUS[status]),
    ...(inside ? [h('div', { className: 'row' }, h('button', { onclick: () => sync.signOut() }, 'Log out'), remove)]
      : [login, h('p', { className: 'dim' }, 'Login is optional. It stores your progress, Discord ID, name, avatar link and email with Supabase so you can load your progress on other devices.'),
        status === 'login-needed' && h('button', { onclick: () => sync.signOut() }, 'Log out on this device')].filter(Boolean)));
}

function setUpSync() {
  if (!SUPABASE_URL) return;
  document.addEventListener('home', accountPanel);
  const client = supabase.createClient(SUPABASE_URL, SUPABASE_KEY,
    { auth: { flowType: 'pkce', detectSessionInUrl: true, storageKey: SESSION_KEY } });
  sync = createSync({
    client, store, storage: localStorage,
    page: { href: () => location.href, online: () => navigator.onLine, replace: url => history.replaceState(null, '', url) },
    onStatus: s => { status = s; accountPanel(); },
  });
  window.addEventListener('online', sync.push);
  document.addEventListener('visibilitychange', sync.push);
  accountPanel();
  sync.start().catch(e => { console.warn(e); status = 'waiting'; accountPanel(); });
}

/* ---------- Offline ---------- */

let saving = null; // text shown while a download runs

function offlinePanel() {
  const box = document.getElementById('offline');
  if (!box) return;
  const has = saved('gta6r:offline', null);
  const text = saving ?? (has ? 'Saved. The map and routes work without a signal. Photos still need one.'
    : 'Downloads the map and every route, about 25 MB.');
  box.className = 'panel';
  box.replaceChildren(h('h2', {}, 'Offline'), h('p', { 'data-testid': 'offline', 'aria-live': 'polite' }, text),
    (!has || saving?.startsWith('Not')) && h('button', { disabled: saving?.startsWith('Saving') ?? false, onclick: saveOffline }, 'Save for offline') || '');
}

async function saveOffline() {
  saving = 'Saving…';
  offlinePanel();
  try {
    await saveAll(catalog, (done, total) => {
      const text = `Saving… ${Math.floor(100 * done / total)}%`;
      if (text !== saving) {
        saving = text;
        const line = document.querySelector('[data-testid=offline]');
        if (line) line.textContent = text;
      }
    });
    remember('gta6r:offline', catalog.version);
    saving = null;
    navigator.storage?.persist?.(); // asks the browser not to clear the map and progress
  } catch (e) {
    console.warn(e);
    saving = 'Not finished. Try again.';
  }
  offlinePanel();
}

/* ---------- Route ---------- */

const latLng = ([x, y]) => [-y, x];

function setUpMap() {
  const box = h('div', { id: 'map' });
  map = L.map(box, { crs: L.CRS.Simple, preferCanvas: true, zoomControl: false, attributionControl: false, minZoom: 0, maxZoom: 7 });
  L.tileLayer('tiles/{z}/{z},{y},{x}.webp', { tileSize: 256, minNativeZoom: 0, maxNativeZoom: 4, maxZoom: 7, noWrap: true }).addTo(map);
  map.setView([-512, 512], 1);
  layer = L.layerGroup().addTo(map);
}

function session(c, which, route) {
  const key = `${c.id}/${which}`;
  if (!sessions.has(key)) {
    const at = route.stops.findIndex(s => s.item === saved('gta6r:at', {})[key]);
    sessions.set(key, { key, at: Math.max(at, 0), from: null, skipped: new Set(), undo: [] });
  }
  return sessions.get(key);
}

function drawRoute(route, s, finished) {
  layer.clearLayers();
  const draw = (segs, style) => segs.forEach(g =>
    L.polyline(g.p.map(latLng), { ...style, dashArray: g.d ? '6 8' : null, interactive: false }).addTo(layer));
  route.legs.slice(0, -1).forEach(leg => draw(leg.segs, { color: '#8d7bd6', weight: 3, opacity: 0.55 }));

  const bounds = [];
  if (!finished && s.from !== null) {
    // Passed-over stops: follow the planned road through them
    for (let i = s.from; i !== s.at; i = (i + 1) % route.stops.length) {
      draw(route.legs[i].segs, { color: '#2fe0d0', weight: 6, opacity: 1 });
      bounds.push(...route.legs[i].segs.flatMap(g => g.p.map(latLng)));
    }
  }
  route.stops.forEach((stop, i) => {
    const item = items.get(stop.item), alt = item.alts[stop.alt], here = !finished && i === s.at;
    const done = isFound(store.get(), item);
    const dot = L.circleMarker(latLng([alt.x, alt.y]), {
      radius: here ? 12 : 7, weight: here ? 4 : 2, color: here ? '#fff' : '#14101f',
      fillColor: here ? '#ff4f9a' : done ? '#5d5675' : '#ffc857', fillOpacity: 1,
    }).addTo(layer);
    dot.on('click', () => startAt(route, s, i));
    if (here) { dot.bringToFront(); bounds.push(latLng([alt.x, alt.y])); }
  });
  map.invalidateSize({ animate: false });
  const view = `${s.key} ${s.at} ${finished}`;
  if (view === shownView) return; // don't move the map under the player's finger
  shownView = view;
  if (bounds.length) map.fitBounds(bounds, { padding: [45, 45], maxZoom: 5, animate: false });
  else map.fitBounds(route.stops.map(x => items.get(x.item).alts[x.alt]).map(a => latLng([a.x, a.y])), { padding: [25, 25], animate: false });
}

let redraw = () => {}, shownView;

function startAt(route, s, asked) {
  s.skipped.delete(route.stops[asked].item);
  const i = nextStop(route.stops, asked, store.get(), s.skipped, items) ?? asked;
  Object.assign(s, { at: i, from: null });
  remember('gta6r:at', { ...saved('gta6r:at', {}), [s.key]: route.stops[i].item });
  redraw();
}

function advance(route, s) {
  const next = nextStop(route.stops, (s.at + 1) % route.stops.length, store.get(), s.skipped, items);
  if (next !== null) {
    Object.assign(s, { from: s.at, at: next });
    remember('gta6r:at', { ...saved('gta6r:at', {}), [s.key]: route.stops[next].item });
  }
  redraw();
}

function topBar(c, which, goal, other) {
  return h('header', {},
    h('a', { href: '#/', className: 'back', 'aria-label': 'All categories' }, '‹'),
    h('h1', {}, c.name),
    h('span', { className: 'num', 'data-testid': 'counter' }, `${count(store.get(), c, catalog)} / ${goal}`),
    other);
}

async function routeScreen(id, asked) {
  const c = category(id), routes = await routesOf(id);
  const which = routes[asked] ? asked : routes.quick ? 'quick' : 'full';
  const route = routes[which], s = session(c, which, route), goal = goalOf(c, which);

  shownView = null;
  if (!map) setUpMap();
  const panel = h('section', { className: 'next' });
  const top = h('div', { className: 'top' });
  app.className = 'route';
  app.replaceChildren(top, map.getContainer(), panel);

  redraw = () => {
    const have = count(store.get(), c, catalog);
    const left = nextStop(route.stops, s.at, store.get(), s.skipped, items);
    // Progress may have changed elsewhere, so never sit on a found stop
    if (left !== null && isFound(store.get(), items.get(route.stops[s.at].item))) Object.assign(s, { at: left, from: null });
    const reached = which === 'quick' && have >= goal, finished = reached || left === null;
    top.replaceChildren(topBar(c, which, goal, h('a', { href: `#/list/${id}/${which}`, className: 'chip' }, 'List')));
    if (routes.quick) {
      top.append(h('div', { className: 'switch', role: 'group', 'aria-label': 'Route' },
        ['quick', 'full'].map(w => h('a', { href: `#/route/${id}/${w}`, 'aria-current': w === which ? 'true' : null },
          w === 'quick' ? `Quick · ${goalOf(c, 'quick')}${c.unit === 'set' ? ' sets' : ''}` : 'Full'))));
    }
    top.append(h('p', { className: 'dim' },
      `Estimated fastest: about ${Math.round(route.minutes)} min of travel only.`,
      c.note && h('details', {}, h('summary', {}, 'About this route'), c.note)));
    panel.replaceChildren(...(finished ? doneView() : stopView()));
    drawRoute(route, s, finished); // after the panel, which changes the map's height
  };

  const undoButton = () => h('button', {
    disabled: !s.undo.length,
    onclick: () => {
      const last = s.undo.pop();
      Object.assign(s, { at: last.at, from: last.from });
      if (last.skip) s.skipped.delete(last.skip);
      last.ticks.forEach(n => store.tick(last.item, n, false));
      redraw();
    },
  }, 'Undo');

  function doneView() {
    const enough = c.target && count(store.get(), c, catalog) >= c.target, unsure = c.doubt && !isDone(store.get(), c, catalog);
    const [title, text] = unsure
      ? ['Check the game', 'Some pins here may not count, so this map can’t tell if you have enough. Look under Map > Progress > Stats.']
      : enough && which === 'quick' ? ['Target reached', 'You have enough for 100%.']
        : ['Done', 'You have found every stop on this route.'];
    return [
      h('div', { 'data-testid': 'stop', 'aria-live': 'polite' }, h('h2', {}, title), h('p', {}, text),
        !enough && c.target && !unsure && h('p', { className: 'warn' }, 'That is fewer than 100% needs. The rest are not on this map yet.')),
      unsure && h('button', { className: 'wide', onclick: () => { store.tick(doneId(c), 0, true); redraw(); } }, 'The game shows it as done'),
      h('div', { className: 'buttons' }, undoButton(),
        which === 'quick' ? h('button', { className: 'main', onclick: () => go(`#/route/${id}/full`) }, 'Show the full route')
          : h('button', { className: 'main', onclick: () => go('#/') }, 'All categories')),
    ].filter(Boolean);
  }

  function stopView() {
    const stop = route.stops[s.at], item = items.get(stop.item), alt = item.alts[stop.alt];
    const mark = ticks => {
      s.undo.push({ item: item.id, ticks, at: s.at, from: s.from });
      ticks.forEach(n => store.tick(item.id, n, true));
      if (isFound(store.get(), item)) advance(route, s); else redraw();
    };
    const open = item.ticks.map((_, n) => n).filter(n => !hasTick(store.get(), item.id, n));
    const photo = alt.photo.startsWith('screenshots/') && h('img', {
      src: PHOTOS + alt.photo, alt: 'Where to find it', loading: 'lazy', onerror: e => e.target.remove(),
      onclick: e => e.target.classList.toggle('big'),
    });
    return [
      h('div', { className: 'info' },
        h('div', { 'data-testid': 'stop', 'aria-live': 'polite' },
          h('small', {}, `Stop ${s.at + 1} of ${route.stops.length}${item.set ? ` · ${item.set}` : ''}`),
          h('h2', {}, item.name), h('p', { className: 'dim' }, alt.area)),
        photo),
      alt.early && h('p', { className: 'warn' }, 'Only available in Chapter 1.'),
      item.name === 'First meditation with Lucia' && h('p', { className: 'warn' },
        'Only available in Chapter 1 at Jason’s house. If you missed it, this spot replaces it from Chapter 2.'),
      alt.hint && h('p', { className: 'hint' }, alt.hint),
      h('div', { className: 'buttons' }, undoButton(),
        h('button', {
          onclick: () => {
            s.undo.push({ item: item.id, ticks: [], skip: item.id, at: s.at, from: s.from });
            s.skipped.add(item.id);
            advance(route, s);
          },
        }, 'Skip'),
        item.ticks.length === 1
          ? h('button', { className: 'main', onclick: () => mark(open) }, 'Got it')
          : item.ticks.map((name, n) => h('button', { className: 'main', disabled: !open.includes(n), onclick: () => mark([n]) }, name))),
    ].filter(Boolean);
  }
  redraw();
  keepAwake();
}

/* ---------- Item list ---------- */

async function listScreen(id, asked) {
  const c = category(id), routes = await routesOf(id), which = routes[asked] ? asked : routes.quick ? 'quick' : 'full';
  const full = routes.full, goal = goalOf(c, which), onQuick = new Set(routes.quick?.stops.map(x => x.item));
  const top = h('div', { className: 'top' });
  const drawTop = () => top.replaceChildren(
    topBar(c, which, goal, h('a', { href: `#/route/${id}/${which}`, className: 'chip' }, 'Map')));
  const start = item => {
    const w = which === 'quick' && onQuick.has(item) ? 'quick' : 'full', route = routes[w];
    startAt(route, session(c, w, route), route.stops.findIndex(x => x.item === item));
    go(`#/route/${id}/${w}`);
  };
  redraw = () => {
    drawTop();
    app.querySelectorAll('[data-tick]').forEach(box => {
      const [itemId, n] = box.dataset.tick.split('#');
      box.checked = hasTick(store.get(), itemId, n);
    });
  };
  app.className = 'list';
  // Same order as the route being followed, then anything it leaves out
  const order = [...routes[which].stops, ...full.stops.filter(x => which === 'quick' && !onQuick.has(x.item))];
  drawTop();
  app.replaceChildren(top, h('ol', {}, order.map(({ item: itemId, alt }) => {
    const item = items.get(itemId);
    return h('li', { oncontextmenu: e => { e.preventDefault(); start(itemId); } },
      h('div', { className: 'ticks' }, item.ticks.map((name, n) => h('label', {},
        h('input', {
          type: 'checkbox', checked: hasTick(store.get(), itemId, n), 'data-tick': `${itemId}#${n}`, 'aria-label': `${item.name}: ${name}`,
          onchange: e => { store.tick(itemId, n, e.target.checked); drawTop(); },
        }), item.ticks.length > 1 ? name : ''))),
      h('div', { className: 'what' }, h('b', {}, item.name), h('small', {}, [item.set, item.alts[alt].area].filter(Boolean).join(' · '))),
      h('button', { onclick: () => start(itemId), 'aria-label': `Start here: ${item.name}` }, 'Start here'));
  })));
}

/* ---------- Start ---------- */

async function keepAwake() {
  if (!location.hash.startsWith('#/route/') || document.visibilityState !== 'visible' || wakeLock) return;
  try {
    wakeLock = await navigator.wakeLock.request('screen');
    wakeLock.addEventListener('release', () => { wakeLock = null; });
  } catch { /* unsupported, or the battery is low */ }
}

let turn = 0;
export async function show() {
  const mine = ++turn, [, screen, id, which] = location.hash.split('/');
  if (screen !== 'route') wakeLock?.release();
  try {
    if (!category(id)) { redraw = refreshHome; home(); window.scrollTo(0, 0); return; }
    await routesOf(id);
    if (mine !== turn) return; // the player already moved on
    await (screen === 'list' ? listScreen : routeScreen)(id, which);
    window.scrollTo(0, 0);
  } catch (e) {
    console.error(e);
    problem('This route could not be loaded. Check your connection and try again.');
  }
}

async function start() {
  try {
    const res = await fetch('data/catalog.json');
    if (!res.ok) throw new Error(res.status);
    catalog = await res.json();
  } catch {
    app.replaceChildren(h('p', {}, 'The map data could not be loaded. Check your connection, then reload the page.'));
    return;
  }
  items = new Map(catalog.items.map(i => [i.id, i]));
  store.use('guest');
  window.addEventListener('hashchange', show);
  window.addEventListener('storage', e => { if (e.key?.startsWith('gta6r:progress:')) store.reload(); });
  document.addEventListener('visibilitychange', keepAwake);
  // Ticks redraw the screen they were made on; other changes redraw whatever is open
  store.onChange(why => {
    if (why === 'use' || why === 'clear') {
      sessions.clear(); // another player's place and undo steps
      show();
    } else if (why !== 'tick') redraw(); // in place, since the player may be mid-scroll or typing
  });
  document.addEventListener('home', offlinePanel);
  await show();
  try { setUpSync(); } catch (e) { console.warn(e); } // the map must work even if login can't
  if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(console.warn);
  const copy = saved('gta6r:offline', null);
  if (copy && copy !== catalog.version && navigator.onLine) saveOffline();
}

start();
