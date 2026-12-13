import { test } from 'node:test';
import assert from 'node:assert/strict';
import { hasTick } from '../site/core.js';
import { createStore } from '../site/store.js';

test('unreadable progress is never overwritten while it cannot be copied', () => {
  const m = new Map([['gta6r:progress:guest', '{bad']]), problems = [];
  let full = true;
  const store = createStore({
    getItem: k => m.get(k) ?? null,
    setItem: (k, v) => { if (full && k.includes('unreadable')) throw new Error('full'); m.set(k, v); },
    removeItem: k => m.delete(k),
  }, p => problems.push(p), () => 7);
  store.use('guest');
  store.tick('a', 0, true);
  assert.equal(m.get('gta6r:progress:guest'), '{bad');
  assert.ok(problems.some(p => p.includes('not being saved')));
  full = false;
  store.tick('b', 0, true);
  assert.equal(m.get('gta6r:unreadable:7'), '{bad');
  assert.ok(hasTick(store.peek('guest'), 'a', 0) && hasTick(store.peek('guest'), 'b', 0));
});
