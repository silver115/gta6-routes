// Keeps one copy of progress per owner ("guest" or a user ID) in browser storage.
import { empty, merge, parse, setTick } from './core.js';

const keyOf = owner => `gta6r:progress:${owner}`;

export function createStore(storage, onProblem, now = Date.now) {
  let owner = 'guest', current = empty();
  const listeners = [], locked = new Set(); // owners whose unreadable progress has no copy yet
  const changed = why => listeners.forEach(fn => fn(why));

  function load(who) {
    let text = null;
    try {
      text = storage.getItem(keyOf(who));
      const p = text === null ? empty() : parse(text);
      locked.delete(who);
      return p;
    } catch {
      if (text !== null) {
        try {
          storage.setItem(`gta6r:unreadable:${now()}`, text);
          storage.removeItem(keyOf(who));
          locked.delete(who);
          onProblem('Saved progress could not be read. A copy was kept on this device.');
        } catch {
          locked.add(who);
          onProblem('Saved progress could not be read.');
        }
      }
      return empty();
    }
  }

  function save() {
    // Another tab may have saved since this one loaded
    current = merge(load(owner), current);
    try {
      if (locked.has(owner)) throw new Error('the only copy of unreadable progress is still here');
      storage.setItem(keyOf(owner), JSON.stringify(current));
    } catch {
      onProblem('Progress is not being saved on this device. Storage is full or blocked.');
    }
  }

  return {
    get: () => current,
    owner: () => owner,
    peek: load,
    tick(id, n, on) {
      current = setTick(current, id, n, on, now());
      save();
      changed('tick');
    },
    absorb(p) {
      current = merge(current, p);
      save();
      changed('absorb');
    },
    use(who) {
      owner = who;
      current = load(who);
      changed('use');
    },
    reload() {
      current = merge(current, load(owner));
      changed('reload');
    },
    clear(who) {
      try { storage.removeItem(keyOf(who)); } catch { /* storage is blocked, so nothing was saved */ }
      if (who === owner) {
        current = empty();
        changed('clear');
      }
    },
    onChange: fn => listeners.push(fn),
  };
}
