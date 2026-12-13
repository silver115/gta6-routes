import { readFileSync } from 'node:fs';
import { expect, test } from '@playwright/test';

const routes = id => JSON.parse(readFileSync(`site/data/routes/${id}.json`, 'utf8'));
const KEY = 'gta6r:progress:guest';
const progress = ids => JSON.stringify({ v: 1, ticks: Object.fromEntries(ids.map(id => [`${id}#0`, [1, 1]])) });
const seed = (page, value) => page.addInitScript(([k, v]) => {
  if (!sessionStorage.seeded) { localStorage.setItem(k, v); sessionStorage.seeded = 1; }
}, [KEY, value]);

const open = async (page, name) => {
  await page.goto('./');
  await page.getByRole('link', { name }).click();
};
const counter = page => page.getByTestId('counter');
const stop = page => page.getByTestId('stop');

test.beforeEach(({ page }) => {
  page.on('pageerror', e => { throw e; });
});

test('got it moves on', async ({ page }) => {
  await open(page, /Basketball hoops/);
  await expect(counter(page)).toHaveText('0 / 90');
  await expect(stop(page)).toContainText('Stop 1 of 90');
  await page.getByRole('button', { name: 'Got it' }).click();
  await expect(counter(page)).toHaveText('1 / 90');
  await expect(stop(page)).toContainText('Stop 2 of 90');
});

test('undo', async ({ page }) => {
  await open(page, /Basketball hoops/);
  await page.getByRole('button', { name: 'Got it' }).click();
  await page.getByRole('button', { name: 'Undo' }).click();
  await expect(counter(page)).toHaveText('0 / 90');
  await expect(stop(page)).toContainText('Stop 1 of 90');
});

test('skip, then undo the skip', async ({ page }) => {
  await open(page, /Basketball hoops/);
  await page.getByRole('button', { name: 'Skip' }).click();
  await expect(counter(page)).toHaveText('0 / 90');
  await expect(stop(page)).toContainText('Stop 2 of 90');
  await page.getByRole('button', { name: 'Undo' }).click();
  await expect(stop(page)).toContainText('Stop 1 of 90');
});

test('progress and place survive reload', async ({ page }) => {
  await open(page, /Basketball hoops/);
  await page.getByRole('button', { name: 'Got it' }).click();
  await page.reload();
  await expect(counter(page)).toHaveText('1 / 90');
  await expect(stop(page)).toContainText('Stop 2 of 90');
});

test('two-character stop needs both', async ({ page }) => {
  await open(page, /Meditations/);
  const { stops } = routes('meditation').quick;
  const items = JSON.parse(readFileSync('site/data/catalog.json', 'utf8')).items;
  const n = stops.findIndex(s => items.find(i => i.id === s.item).ticks.length === 2);
  for (let i = 0; i < n; i++) await page.getByRole('button', { name: 'Skip' }).click();
  const here = `Stop ${n + 1} of`;
  await expect(stop(page)).toContainText(here);
  await page.getByRole('button', { name: 'Jason' }).click();
  await expect(stop(page)).toContainText(here);
  await page.getByRole('button', { name: 'Lucia' }).click();
  await expect(stop(page)).not.toContainText(here);
  await expect(counter(page)).toHaveText('2 / 15');
});

test('start here', async ({ page }) => {
  await open(page, /Basketball hoops/);
  await page.getByRole('link', { name: 'List', exact: true }).click();
  await page.getByRole('button', { name: /^Start here/ }).nth(4).click();
  await expect(stop(page)).toContainText('Stop 5 of');
  await page.getByRole('link', { name: 'List', exact: true }).click();
  await page.getByRole('listitem').nth(6).dispatchEvent('contextmenu');
  await expect(stop(page)).toContainText('Stop 7 of');
});

test('list ticks count', async ({ page }) => {
  await open(page, /Basketball hoops/);
  await page.getByRole('link', { name: 'List', exact: true }).click();
  await page.getByRole('checkbox').first().check();
  await expect(counter(page)).toHaveText('1 / 90');
});

test('quick ends at target', async ({ page }) => {
  await seed(page, progress(routes('hoop').quick.stops.slice(0, 89).map(s => s.item)));
  await open(page, /Basketball hoops/);
  await expect(stop(page)).toContainText('Stop 90 of 90');
  await page.getByRole('button', { name: 'Got it' }).click();
  await expect(stop(page)).toContainText('Target reached');
  await page.getByRole('button', { name: 'Show the full route' }).click();
  await expect(counter(page)).toHaveText('90 / 100');
});

test('finished category shows done', async ({ page }) => {
  await seed(page, progress(routes('hoop').full.stops.map(s => s.item)));
  await page.goto('./#/route/hoop/full');
  await expect(stop(page)).toContainText('Done');
});

test('corrupt progress is kept', async ({ page }) => {
  await seed(page, '{bad');
  await page.goto('./');
  await expect(page.getByRole('alert')).toContainText('Saved progress could not be read');
  const copies = await page.evaluate(() => Object.entries(localStorage)
    .filter(([k]) => k.startsWith('gta6r:unreadable:')).map(([, v]) => v));
  expect(copies).toEqual(['{bad']);
});

test('blocked storage is reported', async ({ page }) => {
  await page.addInitScript(() => { Storage.prototype.setItem = () => { throw new Error('full'); }; });
  await open(page, /Basketball hoops/);
  await page.getByRole('button', { name: 'Got it' }).click();
  await expect(page.getByRole('alert')).toContainText('Progress is not being saved on this device');
  await expect(counter(page)).toHaveText('1 / 90');
});

test('two tabs keep both ticks', async ({ page, context }) => {
  const other = await context.newPage();
  await open(page, /Basketball hoops/);
  await open(other, /Bank jobs/);
  await page.getByRole('button', { name: 'Got it' }).click();
  await other.getByRole('button', { name: 'Got it' }).click();
  await other.goto('./');
  await expect(other.getByRole('link', { name: /Basketball hoops/ })).toContainText('1 / 90');
  await expect(other.getByRole('link', { name: /Bank jobs/ })).toContainText('1 / 22');
});

test('backup and restore', async ({ page }) => {
  await open(page, /Basketball hoops/);
  await page.getByRole('button', { name: 'Got it' }).click();
  await page.goto('./');
  await page.getByText('Backup', { exact: true }).click();
  const code = await page.getByLabel('Your backup code').inputValue();
  await page.evaluate(() => localStorage.clear());
  await page.reload();
  await expect(page.getByRole('link', { name: /Basketball hoops/ })).toContainText('0 / 90');
  await page.getByText('Backup', { exact: true }).click();
  await page.getByLabel('Paste a backup code').fill('nonsense');
  await page.getByRole('button', { name: 'Restore' }).click();
  await expect(page.getByRole('alert')).toContainText('That backup code is not valid.');
  await page.getByLabel('Paste a backup code').fill(code);
  await page.getByRole('button', { name: 'Restore' }).click();
  await expect(page.getByRole('link', { name: /Basketball hoops/ })).toContainText('1 / 90');
});

test('a doubtful target asks the player to check the game', async ({ page }) => {
  await seed(page, progress(routes('racechallenge').quick.stops.map(s => s.item)));
  await page.goto('./');
  await expect(page.getByText('0 of 35 requirements done')).toBeVisible();
  await expect(page.getByRole('link', { name: /Race challenge golds/ })).toContainText('Check in the game');
  await page.getByRole('link', { name: /Race challenge golds/ }).click();
  await expect(stop(page)).toContainText('Check the game');
  await expect(stop(page)).not.toContainText('Target reached');
  await page.getByRole('button', { name: 'The game shows it as done' }).click();
  await expect(stop(page)).toContainText('Target reached');
  await page.goto('./#/');
  await expect(page.getByText('1 of 35 requirements done')).toBeVisible();
});

test('checklist ticks reach the header and the backup code', async ({ page }) => {
  await page.goto('./');
  await page.getByRole('checkbox', { name: 'Finish the main story' }).check();
  await expect(page.getByText('1 of 35 requirements done')).toBeVisible();
  await page.getByText('Backup', { exact: true }).click();
  const code = page.getByLabel('Your backup code');
  await expect(code).toHaveValue(/^GTA6R1\./);
  expect(Buffer.from((await code.inputValue()).slice(7), 'base64url').toString()).toContain('check-story#0');
});

test('changes from another tab leave the screen where it is', async ({ page, context }) => {
  const other = await context.newPage();
  await page.goto('./#/list/hoop');
  await expect(page.getByRole('listitem')).toHaveCount(100);
  await page.evaluate(() => window.scrollTo(0, 2000));
  await open(other, /Bank jobs/);
  await other.goto('./#/list/hoop');
  await expect(other.getByRole('listitem')).toHaveCount(100);
  await other.getByRole('checkbox').first().check();
  await expect(page.getByRole('checkbox').first()).toBeChecked();
  expect(await page.evaluate(() => scrollY)).toBe(2000);

  await page.goto('./#/');
  await page.getByText('Backup', { exact: true }).click();
  await page.getByLabel('Paste a backup code').fill('half typed');
  await other.getByRole('checkbox').nth(1).check();
  await expect(page.getByRole('link', { name: /Basketball hoops/ })).toContainText('2 / 90');
  await expect(page.getByLabel('Paste a backup code')).toHaveValue('half typed');
  await expect(page.getByLabel('Paste a backup code')).toBeVisible();
  await expect(page.getByLabel('Paste a backup code')).toBeFocused();
});

test('starting at a found dot goes to the next unfound stop', async ({ page }) => {
  await page.goto('./');
  await page.evaluate(() => {
    const make = L.circleMarker;
    window.dots = [];
    L.circleMarker = (...args) => { const dot = make(...args); window.dots.push(dot); return dot; };
  });
  await page.getByRole('link', { name: /Bank jobs/ }).click();
  await page.getByRole('button', { name: 'Got it' }).click();
  await page.getByRole('button', { name: 'Got it' }).click();
  await expect(stop(page)).toContainText('Stop 3 of 22');
  await page.evaluate(() => window.dots.at(-22).fire('click')); // the first stop, as last drawn
  await expect(stop(page)).toContainText('Stop 3 of 22');
  await page.evaluate(() => window.dots.at(-18).fire('click'));
  await expect(stop(page)).toContainText('Stop 5 of 22');
});

test('every category opens', async ({ page }) => {
  for (const c of JSON.parse(readFileSync('site/data/catalog.json', 'utf8')).categories) {
    await page.goto(`./#/route/${c.id}`);
    await expect(page.getByRole('heading', { level: 1 })).toHaveText(c.name);
    await expect(stop(page)).toContainText('Stop 1 of');
  }
});

test('credit is shown', async ({ page }) => {
  await page.goto('./');
  await expect(page.getByText('Map data from Open GTA 6 Map (fbritoferreira), CC BY 4.0, changed')).toBeVisible();
});
