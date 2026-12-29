import { test, expect } from '@playwright/test';
import { API_URL, createLead, newRep, signIn } from './helpers';

test.describe('sample data: a client can explore every screen with ready-made leads', () => {
  test('a new account sees the invitation, loads the sample and every screen has real content', async ({ page, request }) => {
    const rep = await newRep(request);
    await signIn(page, rep);

    const invite = page.getByTestId('sample-invite');
    await expect(invite).toBeVisible();
    await expect(page.getByTestId('sample-loaded')).toHaveCount(0);
    await page.getByTestId('sample-load').click();

    // The invitation turns into a "you are looking at sample data" bar, and the dashboard fills in.
    await expect(page.getByTestId('sample-loaded')).toContainText('48 example leads');
    await expect(invite).toHaveCount(0);
    await expect(page.getByText('Total leads').locator('xpath=preceding-sibling::p')).toHaveText('46');
    await expect(page.getByTestId('top-opportunities')).toBeVisible();
    await expect(page.getByTestId('top-opportunities').getByRole('link').first()).toBeVisible();

    // Board: all five stages hold leads, counts add up to the 46 that are not in the trash.
    await page.goto('/leads');
    await expect(page.getByText('46 leads total')).toBeVisible();
    const keys = ['New', 'Contacted', 'Qualified', 'Won', 'Lost'];
    let sum = 0;
    for (const k of keys) {
      const n = Number(await page.getByTestId(`count-${k}`).innerText());
      expect(n, `${k} column`).toBeGreaterThan(0);
      sum += n;
    }
    expect(sum).toBe(46);

    // A lead opens with a score breakdown and a history.
    await page.getByTestId('column-New').getByTestId('lead-card').first().getByRole('link').first().click();
    await expect(page.getByTestId('score-badge')).toBeVisible();
    await expect(page.getByTestId('score-factors')).toBeVisible();
    await expect(page.getByText('Lead created from').first()).toBeVisible();

    // Follow-ups: some are overdue, some upcoming, some done.
    await page.goto('/tasks');
    await expect(page.getByRole('tab', { name: /Overdue/ })).toContainText(/\d/);
    await page.getByRole('tab', { name: /Done/ }).click();
    await expect(page.getByRole('checkbox').first()).toBeChecked();

    // The trash holds the two deleted examples.
    await page.goto('/trash');
    await expect(page.getByRole('button', { name: /restore/i })).toHaveCount(2);
  });

  test('removing the sample data asks first, removes only the examples and brings the invitation back', async ({ page, request }) => {
    const rep = await newRep(request);
    const mine = await createLead(request, rep.token, { name: 'My Own Lead' });
    await signIn(page, rep);

    // Someone with their own leads is not nagged with the invitation. Wait until the dashboard has really loaded
    // (otherwise "not shown yet" would pass for the wrong reason).
    await expect(page.getByText('Total leads').locator('xpath=preceding-sibling::p')).toHaveText('1');
    await expect(page.getByTestId('sample-invite')).toHaveCount(0);
    await page.goto('/');
    expect((await (await request.post(`${API_URL}/sample-data`, { headers: { Authorization: `Bearer ${rep.token}` } })).status())).toBe(201);
    await page.reload();
    await expect(page.getByTestId('sample-loaded')).toContainText('48 example leads');

    await page.getByTestId('sample-remove').click();
    const dialog = page.getByRole('dialog', { name: 'Remove sample data?' });
    await expect(dialog).toBeVisible();
    await dialog.getByRole('button', { name: 'Cancel' }).click(); // cancelling changes nothing
    await expect(page.getByTestId('sample-loaded')).toBeVisible();

    await page.getByTestId('sample-remove').click();
    await page.getByTestId('sample-remove-confirm').click();
    await expect(page.getByTestId('sample-loaded')).toHaveCount(0);

    await page.goto('/leads');
    await expect(page.getByText('1 leads total').or(page.getByText('1 lead total'))).toBeVisible();
    await expect(page.getByText(mine.name).first()).toBeVisible();
  });

  test('one person\'s sample data is invisible to another account', async ({ page, request }) => {
    const a = await newRep(request, 'Alice');
    const b = await newRep(request, 'Bob');
    await request.post(`${API_URL}/sample-data`, { headers: { Authorization: `Bearer ${a.token}` } });
    await signIn(page, b);
    await expect(page.getByTestId('sample-invite')).toBeVisible();
    await page.goto('/leads');
    for (const k of ['New', 'Contacted', 'Qualified', 'Won', 'Lost']) await expect(page.getByTestId(`count-${k}`)).toHaveText('0');
  });

  test('when the server has the feature off, the app shows nothing about it', async ({ page, request }) => {
    const rep = await newRep(request);
    await page.route('**/api/sample-data', (route) => route.request().method() === 'GET'
      ? route.fulfill({ json: { success: true, data: { enabled: false, loaded: 0 } } })
      : route.continue());
    await signIn(page, rep);
    await expect(page.getByRole('heading', { name: 'Dashboard', level: 1 })).toBeVisible();
    await expect(page.getByTestId('sample-invite')).toHaveCount(0);
    await expect(page.getByTestId('sample-loaded')).toHaveCount(0);
  });

  test('a failure while loading is reported and nothing changes', async ({ page, request }) => {
    const rep = await newRep(request);
    await signIn(page, rep);
    await page.route('**/api/sample-data', (route) => route.request().method() === 'POST'
      ? route.fulfill({ status: 409, json: { success: false, message: 'Sample data is already loaded. Remove it first to load it again.' } })
      : route.continue());
    await page.getByTestId('sample-load').click();
    await expect(page.getByText(/already loaded/i)).toBeVisible();
    await expect(page.getByTestId('sample-invite')).toBeVisible();
  });
});
