// Progress rules. A tick is ticks["<item id>#<n>"] = [0 or 1, time it changed in ms].
const PREFIX = 'GTA6R1.';

export const empty = () => ({ v: 1, ticks: {} });

export function setTick(p, id, n, on, now) {
  const key = `${id}#${n}`;
  // Stay newer than the old tick even if this device's clock is behind
  const time = Math.max(now, (p.ticks[key]?.[1] ?? 0) + 1);
  return { v: 1, ticks: { ...p.ticks, [key]: [on ? 1 : 0, time] } };
}

export function merge(a, b) {
  const ticks = { ...a.ticks };
  for (const [key, tick] of Object.entries(b.ticks)) {
    const mine = ticks[key];
    if (!mine || tick[1] > mine[1] || (tick[1] === mine[1] && tick[0] > mine[0])) ticks[key] = tick;
  }
  return { v: 1, ticks };
}

export const hasTick = (p, id, n) => p.ticks[`${id}#${n}`]?.[0] === 1;

export const isFound = (p, item) => item.ticks.every((_, n) => hasTick(p, item.id, n));

export function count(p, category, catalog) {
  const cats = new Set(catalog.categories.filter(c => c.pool === category.pool).map(c => c.id));
  const items = catalog.items.filter(i => cats.has(i.cat));
  if (category.unit === 'set') {
    const missing = new Set(items.filter(i => !isFound(p, i)).map(i => i.set));
    return new Set(items.map(i => i.set)).size - missing.size;
  }
  return items.reduce((sum, i) => sum + i.ticks.filter((_, n) => hasTick(p, i.id, n)).length, 0);
}

// A tick that says the player checked a doubtful target in the game
export const doneId = category => `done-${category.pool}`;

export const isDone = (p, category, catalog) => category.doubt
  ? hasTick(p, doneId(category), 0) : count(p, category, catalog) >= category.target;

export function nextStop(stops, from, p, skipped, items) {
  const order = stops.map((_, k) => (from + k) % stops.length)
    .filter(i => !isFound(p, items.get(stops[i].item)));
  return order.find(i => !skipped.has(stops[i].item)) ?? order[0] ?? null;
}

export function parse(text) {
  const p = JSON.parse(text);
  const plain = o => o !== null && typeof o === 'object' && !Array.isArray(o);
  const ok = plain(p) && p.v === 1 && plain(p.ticks) && Object.values(p.ticks).every(t =>
    Array.isArray(t) && t.length === 2 && (t[0] === 0 || t[0] === 1) && Number.isFinite(t[1]));
  if (!ok) throw new Error('Not valid progress');
  return p;
}

export const encodeBackup = p =>
  PREFIX + btoa(JSON.stringify(p)).replaceAll('+', '-').replaceAll('/', '_').replaceAll('=', '');

export function decodeBackup(text) {
  try {
    const code = text.trim();
    if (!code.startsWith(PREFIX)) throw new Error('prefix');
    return parse(atob(code.slice(PREFIX.length).replaceAll('-', '+').replaceAll('_', '/')));
  } catch {
    throw new Error('That backup code is not valid.');
  }
}
