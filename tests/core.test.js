import { test } from 'node:test';
import assert from 'node:assert/strict';
import { count, decodeBackup, isDone, empty, encodeBackup, isFound, merge, nextStop, parse, setTick } from '../site/core.js';

const item = (id, over = {}) => ({ id, cat: 'hoop', ticks: ['Found'], set: null, ...over });
const items = new Map(['a', 'b', 'c'].map(id => [id, item(id)]));
const stops = [{ item: 'a' }, { item: 'b' }, { item: 'c' }];
const found = (...ids) => ids.reduce((p, id) => setTick(p, id, 0, true, 1), empty());

test('newer change wins, in either order', () => {
  const a = setTick(empty(), 'x', 0, true, 100);
  const b = setTick(a, 'x', 0, false, 200);
  assert.deepEqual(merge(a, b), b);
  assert.deepEqual(merge(b, a), b);
});

test('merge keeps ticks that only one side has', () =>
  assert.deepEqual(merge(found('a'), found('b')), found('a', 'b')));

test('same time keeps the found tick', () => {
  const on = setTick(empty(), 'x', 0, true, 5), off = setTick(empty(), 'x', 0, false, 5);
  assert.equal(merge(off, on).ticks['x#0'][0], 1);
  assert.equal(merge(on, off).ticks['x#0'][0], 1);
});

test('a change is always newer than the tick it replaces', () => {
  const p = setTick(setTick(empty(), 'x', 0, true, 500), 'x', 0, false, 100);
  assert.ok(p.ticks['x#0'][1] > 500);
});

test('setTick leaves the old progress alone', () => {
  const p = empty();
  setTick(p, 'x', 0, true, 1);
  assert.deepEqual(p, empty());
});

test('two ticks are both needed', () => {
  const m = item('m', { ticks: ['Jason', 'Lucia'] });
  const one = setTick(empty(), 'm', 0, true, 1);
  assert.equal(isFound(one, m), false);
  assert.equal(isFound(setTick(one, 'm', 1, true, 1), m), true);
});

test('starting on a found stop goes to the next one', () =>
  assert.equal(nextStop(stops, 0, found('a'), new Set(), items), 1));
test('wraps past the end', () => assert.equal(nextStop(stops, 2, found('c'), new Set(), items), 0));
test('skipped stops come back last', () => {
  assert.equal(nextStop(stops, 0, empty(), new Set(['a']), items), 1);
  assert.equal(nextStop(stops, 0, found('b', 'c'), new Set(['a']), items), 0);
});
test('all found gives null', () =>
  assert.equal(nextStop(stops, 1, found('a', 'b', 'c'), new Set(), items), null));

const catalog = {
  categories: [
    { id: 'hoop', unit: 'tick', pool: 'hoop' }, { id: 'kenton', unit: 'set', pool: 'kenton' },
    { id: 'stunt', unit: 'tick', pool: 'stunts' }, { id: 'knife', unit: 'tick', pool: 'stunts' }],
  items: [item('a'), item('b'), item('k1', { cat: 'kenton', set: 'K' }), item('k2', { cat: 'kenton', set: 'K' }),
    item('s', { cat: 'stunt' }), item('n', { cat: 'knife' })],
};
const category = id => catalog.categories.find(c => c.id === id);

test('a set counts only when complete', () => {
  assert.equal(count(found('k1'), category('kenton'), catalog), 0);
  assert.equal(count(found('k1', 'k2'), category('kenton'), catalog), 1);
});
test('categories in one pool count together', () =>
  assert.equal(count(found('s', 'n', 'a'), category('stunt'), catalog), 2));
test('items no longer in the catalog are kept but not counted', () => {
  const p = merge(found('gone'), found('a'));
  assert.equal(count(p, category('hoop'), catalog), 1);
  assert.ok(p.ticks['gone#0']);
});

test('a doubtful category is done only when the player confirms it', () => {
  const sure = { ...category('hoop'), target: 1 }, doubtful = { ...sure, doubt: true };
  assert.equal(isDone(found('a'), sure, catalog), true);
  assert.equal(isDone(empty(), sure, catalog), false);
  assert.equal(isDone(found('a'), doubtful, catalog), false);
  assert.equal(isDone(found('done-hoop'), doubtful, catalog), true);
});

test('backup survives a round trip', () => {
  const p = found('a', 'b');
  assert.deepEqual(decodeBackup(` ${encodeBackup(p)}\n`), p);
});
test('bad backup is refused', () => {
  for (const s of ['', 'hello', 'GTA6R1.%%%', 'GTA6R1.e30', encodeBackup(found('a')).slice(0, -6)]) {
    assert.throws(() => decodeBackup(s), /That backup code is not valid\./);
  }
});
test('parse refuses anything that is not progress', () => {
  for (const s of ['{bad', 'null', '[]', '{"v":2,"ticks":{}}', '{"v":1,"ticks":[]}', '{"v":1,"ticks":{"a#0":[2,1]}}',
    '{"v":1,"ticks":{"a#0":[1,"x"]}}', '{"v":1,"ticks":{"a#0":1}}']) assert.throws(() => parse(s), s);
  assert.deepEqual(parse(JSON.stringify(found('a'))), found('a'));
});
