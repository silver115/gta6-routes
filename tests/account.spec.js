import { expect, test } from '@playwright/test';

test('login is hidden until it is set up', async ({ page }) => {
  await page.route('**/config.js', r => r.fulfill({ contentType: 'text/javascript',
    body: "export const SUPABASE_URL = ''; export const SUPABASE_KEY = '';" }));
  await page.goto('./');
  await expect(page.getByText('Offline', { exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Log in with Discord' })).toHaveCount(0);
});

test.describe('with login set up', () => {
  test.use({ serviceWorkers: 'block' });
  test.beforeEach(({ page }) => page.route('**/config.js', r => r.fulfill({ contentType: 'text/javascript',
    body: "export const SUPABASE_URL = 'https://example.supabase.co'; export const SUPABASE_KEY = 'sb_publishable_x';" })));

  test('the button opens Discord login and comes back here', async ({ page, baseURL }) => {
    let asked;
    await page.route('https://example.supabase.co/**', r => { asked = new URL(r.request().url()); return r.fulfill({ body: 'discord' }); });
    await page.goto('./');
    await expect(page.getByText(/Login is optional/)).toBeVisible();
    await page.getByRole('button', { name: 'Log in with Discord' }).click();
    await expect.poll(() => asked?.pathname).toBe('/auth/v1/authorize');
    expect(asked.searchParams.get('provider')).toBe('discord');
    expect(asked.searchParams.get('redirect_to')).toBe(baseURL);
    expect(asked.searchParams.get('code_challenge')).toBeTruthy();
  });

  test('cancelled login explains itself and keeps progress', async ({ page }) => {
    await page.addInitScript(() => localStorage.setItem('gta6r:progress:guest', '{"v":1,"ticks":{"check-story#0":[1,1]}}'));
    await page.goto('./?error=access_denied&error_description=The+user+denied#error=access_denied');
    await expect(page.getByTestId('account')).toContainText('Login did not finish');
    await expect(page.getByRole('checkbox', { name: 'Finish the main story' })).toBeChecked();
    expect(page.url()).not.toContain('error');
  });

  test('a full login shares progress and can be deleted', async ({ page }) => {
    const user = { id: '11111111-1111-4111-8111-111111111111', aud: 'authenticated', role: 'authenticated', email: 'x@example.com',
      app_metadata: {}, user_metadata: { full_name: 'Tester' }, created_at: '2026-01-01T00:00:00Z' };
    const part = o => Buffer.from(JSON.stringify(o)).toString('base64url');
    const exp = Math.floor(Date.now() / 1000) + 3600;
    const token = `${part({ alg: 'HS256', typ: 'JWT' })}.${part({ sub: user.id, exp, role: 'authenticated' })}.sig`;
    const session = { access_token: token, refresh_token: 'r', token_type: 'bearer', expires_in: 3600, expires_at: exp, user };
    let row = null, deleted = false;
    const cors = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*' };
    const json = (r, body, status = 200) => r.fulfill({ status, headers: cors, contentType: 'application/json', body: JSON.stringify(body) });
    await page.route('https://example.supabase.co/**', async r => {
      const q = r.request(), url = new URL(q.url());
      if (q.method() === 'OPTIONS') return r.fulfill({ status: 204, headers: cors });
      if (url.pathname.endsWith('/authorize')) {
        return r.fulfill({ status: 302, headers: { location: `${url.searchParams.get('redirect_to')}?code=abc` } });
      }
      if (url.pathname.endsWith('/token')) return json(r, session);
      if (url.pathname.endsWith('/logout')) return r.fulfill({ status: 204, headers: cors });
      if (url.pathname.endsWith('/rpc/delete_my_account')) { deleted = true; row = null; return r.fulfill({ status: 204, headers: cors }); }
      if (url.pathname.endsWith('/progress')) {
        if (q.method() === 'GET') return json(r, row ? [row] : []);
        if (q.method() === 'POST') { row = { ...JSON.parse(q.postData()), rev: 1 }; return r.fulfill({ status: 201, headers: cors }); }
        if (q.method() === 'PATCH') { row = { ...row, ...JSON.parse(q.postData()) }; return json(r, [{ rev: row.rev }]); }
      }
      return json(r, {}, 404);
    });
    await page.goto('./');
    await page.getByRole('checkbox', { name: 'Finish the main story' }).check();
    await page.getByRole('button', { name: 'Log in with Discord' }).click();
    await expect(page.getByTestId('account')).toContainText('Progress is up to date');
    expect(page.url()).not.toContain('code=');
    expect(row.data.ticks['check-story#0'][0]).toBe(1);

    await page.getByRole('checkbox', { name: /Optional tasks/ }).check();
    await expect.poll(() => row.data.ticks['check-tasks#0']?.[0], { timeout: 8000 }).toBe(1);

    await page.reload();
    await expect(page.getByTestId('account')).toContainText('Progress is up to date');
    page.on('dialog', d => d.accept());
    await page.getByRole('button', { name: 'Delete my account' }).click();
    await expect(page.getByRole('button', { name: 'Log in with Discord' })).toBeVisible();
    expect(deleted).toBe(true);
    await expect(page.getByRole('checkbox', { name: 'Finish the main story' })).toBeChecked();
    expect(await page.evaluate(() => localStorage.getItem('gta6r:session'))).toBeNull();
  });
});
