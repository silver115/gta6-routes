import { test } from 'node:test';
import assert from 'node:assert/strict';
import { empty, hasTick, setTick } from '../site/core.js';
import { createStore } from '../site/store.js';
import { createSync } from '../site/sync.js';

function memory() {
  const m = new Map();
  return { getItem: k => m.get(k) ?? null, setItem: (k, v) => m.set(k, String(v)), removeItem: k => m.delete(k) };
}

// Behaves like the progress table: one row per user, and an update only lands when rev matches
function cloud() {
  const rows = new Map();
  return { rows, down: false, beforeWrite: null, reads: 0 };
}

function fakeClient(db, user) {
  const client = { user, listeners: [], signInArgs: null, signInError: null };
  const emit = event => client.listeners.forEach(fn => fn(event, client.user ? { user: client.user } : null));
  client.emit = emit;
  client.auth = {
    getSession: async () => ({ data: { session: client.user ? { user: client.user } : null }, error: null }),
    onAuthStateChange: fn => { client.listeners.push(fn); },
    signInWithOAuth: async args => { client.signInArgs = args; return { error: client.signInError }; },
    signOut: async () => { client.user = null; emit('SIGNED_OUT'); return { error: null }; },
  };
  client.rpc = async name => {
    if (db.down) return { error: { message: 'down' } };
    assert.equal(name, 'delete_my_account');
    db.rows.delete(client.user.id);
    return { error: null };
  };
  client.from = table => {
    assert.equal(table, 'progress');
    const run = write => {
      if (db.down) return { data: null, error: { message: 'down' } };
      if (write) { const hook = db.beforeWrite; db.beforeWrite = null; hook?.(); }
      return null;
    };
    return {
      select: () => ({ eq: (c, id) => ({ maybeSingle: async () => {
        assert.equal(c, 'user_id');
        db.reads++;
        const mine = id === client.user.id ? db.rows.get(id) : null;
        return run(false) ?? { data: structuredClone(mine) ?? null, error: null };
      } }) }),
      insert: async row => {
        const bad = run(true);
        if (bad) return bad;
        if (row.user_id !== client.user.id) return { error: { code: '42501', message: 'row-level security' } };
        if (db.rows.has(client.user.id)) return { error: { code: '23505', message: 'duplicate' } };
        db.rows.set(client.user.id, { data: row.data, rev: 1 });
        return { error: null };
      },
      update: row => ({ eq: (c1, id) => ({ eq: (c2, rev) => ({ select: async () => {
        assert.deepEqual([c1, c2, id], ['user_id', 'rev', client.user.id]);
        const bad = run(true);
        if (bad) return bad;
        if (db.rows.get(id)?.rev !== rev) return { data: [], error: null };
        db.rows.set(id, { data: row.data, rev: row.rev });
        return { data: [{ rev: row.rev }], error: null };
      } }) }) }),
    };
  };
  return client;
}

function device(db, user, storage = memory(), address = 'https://x.test/app/') {
  const problems = [], statuses = [], url = { href: address, online: true };
  const store = createStore(storage, p => problems.push(p));
  store.use('guest');
  const client = fakeClient(db, user);
  const sync = createSync({ client, store, storage, onStatus: s => statuses.push(s),
    page: { href: () => url.href, replace: u => { url.href = u; }, online: () => url.online }, delay: 0 });
  return { store, client, sync, problems, statuses, storage, url, status: () => statuses.at(-1) };
}
const ann = { id: 'ann' }, bob = { id: 'bob' };
const on = (store, id) => hasTick(store.get(), id, 0);
const row = (...ids) => ({ data: ids.reduce((p, id) => setTick(p, id, 0, true, 10), empty()), rev: 1 });

test('first login adds guest progress to the account, then empties guest', async () => {
  const db = cloud(); db.rows.set('ann', row('old'));
  const d = device(db, ann);
  d.store.tick('new', 0, true);
  await d.sync.start();
  assert.ok(on(d.store, 'new') && on(d.store, 'old'));
  assert.deepEqual(Object.keys(db.rows.get('ann').data.ticks).sort(), ['new#0', 'old#0']);
  assert.deepEqual(d.store.peek('guest'), empty());
  assert.equal(d.status(), 'synced');
});

test('login works for a player with no row yet', async () => {
  const db = cloud(), d = device(db, ann);
  d.store.tick('a', 0, true);
  await d.sync.start();
  assert.equal(db.rows.get('ann').data.ticks['a#0'][0], 1);
});

test('nothing is lost if the upload fails', async () => {
  const db = cloud(); db.down = true;
  const d = device(db, ann);
  d.store.tick('a', 0, true);
  await d.sync.start();
  assert.ok(on(d.store, 'a'));
  assert.equal(d.status(), 'waiting');
  db.down = false;
  await d.sync.push();
  assert.equal(db.rows.get('ann').data.ticks['a#0'][0], 1);
  assert.equal(d.status(), 'synced');
});

test('the newer change wins in both directions', async () => {
  const db = cloud();
  db.rows.set('ann', { rev: 1, data: { v: 1, ticks: { 'a#0': [1, 10], 'b#0': [1, 9e15] } } });
  const d = device(db, ann);
  d.store.absorb({ v: 1, ticks: { 'a#0': [0, 20], 'b#0': [0, 20] } });
  await d.sync.start();
  assert.equal(on(d.store, 'a'), false);
  assert.equal(on(d.store, 'b'), true);
  assert.equal(db.rows.get('ann').data.ticks['a#0'][0], 0);
});

test('two devices saving at once keep both ticks', async () => {
  const db = cloud(); db.rows.set('ann', row());
  const d = device(db, ann);
  await d.sync.start();
  d.store.tick('phone', 0, true);
  db.beforeWrite = () => { const r = db.rows.get('ann'); db.rows.set('ann', { data: setTick(r.data, 'tablet', 0, true, 50), rev: r.rev + 1 }); };
  await d.sync.push();
  assert.deepEqual(Object.keys(db.rows.get('ann').data.ticks).sort(), ['phone#0', 'tablet#0']);
  assert.ok(on(d.store, 'tablet'));
});

test('two devices logging in for the first time at once keep both ticks', async () => {
  const db = cloud(), d = device(db, ann);
  d.store.tick('phone', 0, true);
  db.beforeWrite = () => db.rows.set('ann', row('tablet'));
  await d.sync.start();
  assert.deepEqual(Object.keys(db.rows.get('ann').data.ticks).sort(), ['phone#0', 'tablet#0']);
});

test('a tick made while a save is running is saved too', async () => {
  const db = cloud(); db.rows.set('ann', row());
  const d = device(db, ann);
  await d.sync.start();
  d.store.tick('one', 0, true);
  let late;
  db.beforeWrite = () => { d.store.tick('two', 0, true); late = d.sync.push(); };
  await d.sync.push();
  await late;
  assert.equal(db.rows.get('ann').data.ticks['two#0']?.[0], 1);
});

test('a tick uploads by itself', async () => {
  const db = cloud(), d = device(db, ann);
  await d.sync.start();
  d.store.tick('a', 0, true);
  await new Promise(r => setTimeout(r, 30));
  assert.equal(db.rows.get('ann').data.ticks['a#0'][0], 1);
});

test('nothing is written when nothing changed', async () => {
  const db = cloud(); db.rows.set('ann', row('a'));
  const d = device(db, ann);
  await d.sync.start();
  const { rev } = db.rows.get('ann');
  await d.sync.push();
  assert.equal(db.rows.get('ann').rev, rev);
});

test('expired login keeps saving locally', async () => {
  const db = cloud(), d = device(db, ann);
  await d.sync.start();
  d.client.user = null;
  d.client.emit('SIGNED_OUT');
  await new Promise(r => setTimeout(r, 5));
  d.store.tick('a', 0, true);
  assert.equal(d.store.owner(), 'ann');
  assert.equal(d.status(), 'login-needed');
  // and after reopening the app
  const again = device(db, null, d.storage);
  await again.sync.start();
  assert.ok(on(again.store, 'a'));
  assert.equal(again.status(), 'login-needed');
});

test('signing out shows guest progress and keeps the player’s copy', async () => {
  const db = cloud(), d = device(db, ann);
  await d.sync.start();
  d.store.tick('a', 0, true);
  await d.sync.signOut();
  assert.equal(d.store.owner(), 'guest');
  assert.equal(on(d.store, 'a'), false);
  assert.ok(hasTick(d.store.peek('ann'), 'a', 0));
  assert.equal(d.status(), 'signed-out');
});

test('a second account does not receive the first account’s ticks', async () => {
  const db = cloud(), d = device(db, ann);
  await d.sync.start();
  d.store.tick('a', 0, true);
  await d.sync.push();
  await d.sync.signOut();
  d.client.user = bob;
  d.client.emit('SIGNED_IN');
  await new Promise(r => setTimeout(r, 20));
  assert.equal(d.store.owner(), 'bob');
  assert.equal(on(d.store, 'a'), false);
  assert.equal(db.rows.get('bob')?.data.ticks['a#0'], undefined);
});

test('switching account during a save does not mix progress', async () => {
  const db = cloud(); db.rows.set('ann', row('anns'));
  const d = device(db, ann);
  await d.sync.start();
  d.store.tick('a', 0, true);
  db.beforeWrite = () => { d.store.use('bob'); };
  await d.sync.push();
  assert.deepEqual(d.store.get(), empty());
});

test('cancelled login', async () => {
  const db = cloud(), d = device(db, null, memory(), 'https://x.test/app/?error=access_denied&error_description=no#/route/hoop');
  d.store.tick('a', 0, true);
  await d.sync.start();
  assert.equal(d.status(), 'login-failed');
  assert.ok(on(d.store, 'a'));
  assert.equal(d.url.href, 'https://x.test/app/');
});

test('login error in the hash is noticed too', async () => {
  const d = device(cloud(), null, memory(), 'https://x.test/app/#error=server_error&error_code=x');
  await d.sync.start();
  assert.equal(d.status(), 'login-failed');
  assert.equal(d.url.href, 'https://x.test/app/');
});

test('a login that returns to a browser that did not start it says so', async () => {
  const d = device(cloud(), null, memory(), 'https://x.test/app/?code=abc');
  await d.sync.start();
  assert.equal(d.status(), 'login-failed');
  assert.equal(d.url.href, 'https://x.test/app/');
});

test('no signal is not reported as an expired login, and sync resumes', async () => {
  const db = cloud(), first = device(db, ann);
  await first.sync.start();
  first.storage.setItem('gta6r:session', '{}');
  const d = device(db, null, first.storage);
  d.url.online = false;
  const starting = d.sync.start();
  assert.equal(d.status(), 'waiting');
  await starting;
  assert.equal(d.status(), 'waiting');
  d.store.tick('a', 0, true);
  d.url.online = true;
  d.client.user = ann;
  await d.sync.push();
  assert.equal(db.rows.get('ann').data.ticks['a#0'][0], 1);
  assert.equal(d.status(), 'synced');
});

test('another account signed in from another tab never gets these ticks', async () => {
  const db = cloud(), d = device(db, ann);
  await d.sync.start();
  db.rows.set('bob', row('bobs'));
  d.store.tick('a', 0, true);
  d.client.user = bob; // the shared session changed; this tab has not heard yet
  await d.sync.push();
  assert.deepEqual(Object.keys(db.rows.get('bob').data.ticks), ['bobs#0']);
  assert.equal(on(d.store, 'bobs'), false);
});

test('sign in returns to the app’s own address', async () => {
  const d = device(cloud(), null, memory(), 'https://x.test/app/?a=1#/route/hoop');
  await d.sync.signIn();
  assert.deepEqual(d.client.signInArgs, { provider: 'discord', options: { redirectTo: 'https://x.test/app/' } });
});

test('cloud data that does not parse is not merged or overwritten', async () => {
  const db = cloud(); db.rows.set('ann', { data: { v: 9 }, rev: 4 });
  const d = device(db, ann);
  d.store.tick('a', 0, true);
  await d.sync.start();
  assert.deepEqual(db.rows.get('ann'), { data: { v: 9 }, rev: 4 });
  assert.ok(on(d.store, 'a'));
  assert.equal(d.status(), 'waiting');
});

test('deleting the account removes the row and keeps progress on the device', async () => {
  const db = cloud(), d = device(db, ann);
  await d.sync.start();
  d.store.tick('a', 0, true);
  await d.sync.push();
  await d.sync.deleteAccount();
  assert.equal(db.rows.has('ann'), false);
  assert.equal(d.store.owner(), 'guest');
  assert.ok(on(d.store, 'a'));
  assert.deepEqual(d.store.peek('ann'), empty());
});

test('a failed account deletion changes nothing', async () => {
  const db = cloud(), d = device(db, ann);
  await d.sync.start();
  db.down = true;
  await assert.rejects(() => d.sync.deleteAccount());
  assert.equal(d.store.owner(), 'ann');
});
