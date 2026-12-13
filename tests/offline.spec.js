import { expect, test } from '@playwright/test';

const save = page => page.getByRole('button', { name: /Save for offline/ });

test('works offline after saving', async ({ page, context }) => {
  test.setTimeout(120_000);
  await page.goto('./');
  await save(page).click();
  await expect(page.getByTestId('offline')).toHaveText(/^Saved/, { timeout: 100_000 });
  await page.evaluate(() => navigator.serviceWorker.ready);
  await context.setOffline(true);
  await page.reload();
  await page.getByRole('link', { name: /Basketball hoops/ }).click();
  await page.getByRole('button', { name: 'Got it' }).click();
  await expect(page.getByTestId('counter')).toHaveText('1 / 90');
  await expect.poll(() => page.locator('.leaflet-tile-loaded').count()).toBeGreaterThan(3);
  await page.goto('./?error=x#/route/bank'); // an address that was never visited online
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Bank jobs');
});

test.describe('without a service worker', () => {
  test.use({ serviceWorkers: 'block' });
  test('failed download is reported', async ({ page }) => {
    await page.route('**/tiles/4/4,30,30.webp', r => r.abort());
    await page.goto('./');
    await save(page).click();
    await expect(page.getByTestId('offline')).toContainText('Not finished. Try again.', { timeout: 60_000 });
  });
});

test.describe('flaky network', () => {
  test.use({ serviceWorkers: 'block' });
  test('one hiccup does not stop the download', async ({ page }) => {
    test.setTimeout(120_000);
    let tries = 0;
    await page.route('**/tiles/4/4,30,30.webp', r => ++tries === 1 ? r.abort() : r.continue());
    await page.goto('./');
    await save(page).click();
    await expect(page.getByTestId('offline')).toHaveText(/^Saved/, { timeout: 100_000 });
  });
});

test('a failed refresh is not reported as saved', async ({ page, context }) => {
  test.setTimeout(120_000);
  await page.goto('./');
  await page.evaluate(() => navigator.serviceWorker.ready);
  await save(page).click();
  await expect(page.getByTestId('offline')).toHaveText(/^Saved/, { timeout: 60_000 });
  await page.evaluate(() => localStorage.setItem('gta6r:offline', '"older"'));
  await context.route('**/data/routes/*.json', r => r.abort());
  await page.reload();
  await expect(page.getByTestId('offline')).toContainText('Not finished. Try again.', { timeout: 40_000 });
  expect(await page.evaluate(() => localStorage.getItem('gta6r:offline'))).toBe('"older"');
  await context.unroute('**/data/routes/*.json');
  await save(page).click();
  await expect(page.getByTestId('offline')).toHaveText(/^Saved/, { timeout: 40_000 });
});

test('full storage does not stop the app', async ({ page, context }) => {
  await page.goto('./');
  await page.evaluate(() => navigator.serviceWorker.ready);
  const cdp = await context.newCDPSession(page);
  await cdp.send('Storage.overrideQuotaForOrigin', { origin: new URL(page.url()).origin, quotaSize: 10 });
  await page.evaluate(async () => { for (const n of await caches.keys()) await caches.delete(n); });
  await page.reload();
  await page.getByRole('link', { name: /Basketball hoops/ }).click();
  await expect(page.getByTestId('stop')).toContainText('Stop 1 of 90');
});

test('login return is not cached', async ({ page }) => {
  await page.goto('./');
  await page.evaluate(() => navigator.serviceWorker.ready);
  await page.goto('./?code=abc');
  await page.reload();
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
  const urls = await page.evaluate(async () => {
    const all = [];
    for (const name of await caches.keys()) all.push(...(await (await caches.open(name)).keys()).map(r => r.url));
    return all;
  });
  expect(urls.length).toBeGreaterThan(0);
  expect(urls.filter(u => u.includes('code='))).toEqual([]);
});
