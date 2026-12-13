// Keeps a signed-in player's progress the same on every device. The device copy always comes first.
import { empty, merge, parse } from './core.js';

export const SESSION_KEY = 'gta6r:session';
const USER_KEY = 'gta6r:user';
const TRIES = 3;

const size = p => Object.keys(p.ticks).length;
const same = (a, b) => size(a) === size(b)
  && Object.entries(a.ticks).every(([k, t]) => b.ticks[k]?.[0] === t[0] && b.ticks[k][1] === t[1]);

export function createSync({ client, store, storage, onStatus, page, delay = 3000 }) {
  const arrived = new URL(page.href());
  const home = () => { const u = new URL(page.href()); u.search = ''; u.hash = ''; return u.href; };
  let user = null, signedIn = false, running = null, again = false, timer;

  const put = (key, value) => {
    try { value === null ? storage.removeItem(key) : storage.setItem(key, value); } catch { /* the store reports this */ }
  };

  function enter(id) {
    const guest = store.owner() === 'guest' ? store.get() : empty();
    user = id;
    signedIn = true;
    put(USER_KEY, id);
    if (store.owner() !== id) store.use(id);
    if (size(guest)) {
      store.absorb(guest);
      // Only let go of the guest copy once the account's copy is really on the device
      if (same(merge(store.peek(id), guest), store.peek(id))) store.clear('guest');
    }
    return push();
  }

  function leave() {
    signedIn = false;
    user = null;
    clearTimeout(timer);
    put(USER_KEY, null);
    put(SESSION_KEY, null); // signing out must work without a connection
    store.use('guest');
    onStatus('signed-out');
  }

  async function exchange() {
    const id = user;
    for (let i = 0; i < TRIES; i++) {
      const read = await client.from('progress').select('data, rev').eq('user_id', id).maybeSingle();
      if (read.error) throw read.error;
      if (!signedIn || store.owner() !== id) return;
      const row = read.data, remote = row ? parse(JSON.stringify(row.data)) : empty();
      const all = merge(store.get(), remote);
      if (!same(all, store.get())) store.absorb(remote);
      if (row && same(all, remote)) return;
      // Another device may have saved since the read; then nothing is written and the loop reads again
      const wrote = row
        ? await client.from('progress').update({ data: all, rev: row.rev + 1 }).eq('user_id', id).eq('rev', row.rev).select('rev')
        : await client.from('progress').insert({ user_id: id, data: all });
      if (wrote.error && wrote.error.code !== '23505') throw wrote.error;
      if (!wrote.error && (!row || wrote.data.length)) return;
    }
    throw new Error('Other devices kept saving at the same time');
  }

  async function loop() {
    while (again && signedIn) {
      again = false;
      onStatus('syncing');
      let status = 'synced';
      try {
        await exchange();
      } catch (e) {
        console.warn('Sync failed:', e.message);
        status = 'waiting';
      }
      if (signedIn) onStatus(status);
    }
    running = null;
  }

  // Back online or back in view: the stored login may work again
  async function resume() {
    if (signedIn || !storage.getItem(SESSION_KEY) || !page.online()) return;
    const { data } = await client.auth.getSession();
    if (data.session && !signedIn) await enter(data.session.user.id);
  }

  async function push() {
    await resume();
    if (!signedIn) return;
    again = true;
    running ??= loop();
    await running;
  }

  store.onChange(why => {
    if (!signedIn || (why !== 'tick' && why !== 'absorb')) return;
    clearTimeout(timer);
    timer = setTimeout(push, delay);
  });

  return {
    push,

    async start() {
      const returned = arrived.searchParams.has('code');
      const failed = arrived.searchParams.has('error') || new URLSearchParams(arrived.hash.slice(1)).has('error');
      if (failed) page.replace(home());
      const remembered = storage.getItem(USER_KEY);
      if (remembered) {
        user = remembered;
        store.use(remembered);
        if (storage.getItem(SESSION_KEY)) onStatus(page.online() ? 'syncing' : 'waiting');
      }
      client.auth.onAuthStateChange((event, session) => {
        // Supabase can lock up if its own calls are made inside this callback
        setTimeout(() => {
          if (session && (!signedIn || session.user.id !== user)) enter(session.user.id);
          else if (event === 'SIGNED_OUT' && signedIn) {
            signedIn = false;
            onStatus('login-needed');
          }
        });
      });
      const { data } = await client.auth.getSession();
      if (data.session) return enter(data.session.user.id);
      if (returned) page.replace(home()); // the login started in another browser, so it can't finish here
      onStatus(failed || returned ? 'login-failed' : !remembered ? 'signed-out'
        : storage.getItem(SESSION_KEY) ? 'waiting' : 'login-needed');
    },

    async signIn() {
      const { error } = await client.auth.signInWithOAuth({ provider: 'discord', options: { redirectTo: home() } });
      if (error) onStatus('login-failed');
    },

    async signOut() {
      await push();
      signedIn = false;
      await client.auth.signOut({ scope: 'local' });
      leave();
    },

    async deleteAccount() {
      const { error } = await client.rpc('delete_my_account');
      if (error) throw new Error(error.message);
      const id = user, progress = store.get();
      signedIn = false;
      await client.auth.signOut({ scope: 'local' });
      leave();
      store.absorb(progress);
      if (same(store.peek('guest'), store.get())) store.clear(id);
    },
  };
}
