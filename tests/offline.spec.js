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
