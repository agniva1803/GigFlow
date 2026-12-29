import { test, expect } from '@playwright/test';
import { API_URL, createLead, newRep, signIn, uniq } from './helpers';

test.describe('the board with a lot of leads, failures and honest numbers', () => {
  test('column counts are the true totals, "Show more" loads further, and the oldest lead stays reachable', async ({ page, request }) => {
    test.setTimeout(120_000);
    const rep = await newRep(request, 'Busy');
    const oldest = await createLead(request, rep.token, { name: uniq('OldestLead') });
    for (let batch = 0; batch < 12; batch++) {
      await Promise.all(Array.from({ length: 10 }, () => createLead(request, rep.token)));
    }
    // 121 leads in total, all in the first stage.
    await signIn(page, rep);
    await page.goto('/leads');
    await expect(page.getByTestId('count-New')).toHaveText('121');
    await expect(page.getByTestId('column-New').getByTestId('lead-card')).toHaveCount(25);
    await expect(page.getByText('121 leads total')).toBeVisible();
    await expect(page.getByTestId('count-Won')).toHaveText('0');

    const more = page.getByTestId('more-New');
    await expect(more).toContainText('96 not shown');
    for (const shown of [50, 75, 100]) {
      await more.click();
      await expect(page.getByTestId('column-New').getByTestId('lead-card')).toHaveCount(shown);
    }
    // At the API's ceiling the board says so and points to the table instead of pretending it is complete.
    await expect(page.getByTestId('column-New').getByRole('status')).toContainText('Showing 100 of 121');
    await expect(page.getByTestId('more-New')).toHaveCount(0);
    await expect(page.getByTestId('column-New').getByText(oldest.name)).toHaveCount(0); // beyond the first 100 by date

    // ...but it is reachable: search narrows every column, and the count follows.
    await page.getByPlaceholder(/Search by name/).fill(oldest.name);
    await expect(page.getByTestId('count-New')).toHaveText('1');
    await expect(page.getByTestId('column-New').getByText(oldest.name)).toBeVisible();
    await expect(page.getByText('1 lead match')).toBeVisible();
  });

  test('a successful move updates both counts at once, and they are still right after a reload', async ({ page, request }) => {
    const rep = await newRep(request);
    const a = await createLead(request, rep.token);
    await createLead(request, rep.token);
    await signIn(page, rep);
    await page.goto('/leads');
    await expect(page.getByTestId('count-New')).toHaveText('2');
    await expect(page.getByTestId('count-Qualified')).toHaveText('0');
    // Hold the server's refreshed list back for 3 s: what is on screen meanwhile is the board's own arithmetic, not the refetch.
    await page.route(`${API_URL}/leads?*`, async (route) => { await new Promise((r) => setTimeout(r, 3000)); await route.continue(); });
    await page.getByTestId('column-New').getByTestId('lead-card').filter({ hasText: a.name }).locator('select').selectOption({ label: 'Qualified' });
    await expect(page.getByTestId('count-New')).toHaveText('1', { timeout: 1500 });
    await expect(page.getByTestId('count-Qualified')).toHaveText('1', { timeout: 1500 });
    await page.unroute(`${API_URL}/leads?*`);
    await page.reload();
    await expect(page.getByTestId('count-New')).toHaveText('1');
    await expect(page.getByTestId('count-Qualified')).toHaveText('1');
  });

  test('a move the server refuses rolls the card and both counts back, and says why', async ({ page, request }) => {
    const rep = await newRep(request);
    const lead = await createLead(request, rep.token);
    await signIn(page, rep);
    await page.goto('/leads');
    await expect(page.getByTestId('count-New')).toHaveText('1');

    await page.route(`${API_URL}/leads/${lead._id}`, (route) =>
      route.request().method() === 'PUT'
        ? route.fulfill({ status: 500, contentType: 'application/json', body: JSON.stringify({ success: false, message: 'Server exploded' }) })
        : route.continue()
    );
    // The refreshed list is held back, so only a real rollback (not the later refetch) can restore the card in time.
    await page.route(`${API_URL}/leads?*`, async (route) => { await new Promise((r) => setTimeout(r, 3000)); await route.continue(); });
    await page.getByTestId('column-New').getByTestId('lead-card').filter({ hasText: lead.name }).locator('select').selectOption({ label: 'Qualified' });
    await expect(page.getByText('Server exploded')).toBeVisible();
    await expect(page.getByTestId('column-New').getByText(lead.name)).toBeVisible({ timeout: 1500 });
    await expect(page.getByTestId('column-Qualified').getByText(lead.name)).toHaveCount(0, { timeout: 1500 });
    await expect(page.getByTestId('count-New')).toHaveText('1', { timeout: 1500 });
    await expect(page.getByTestId('count-Qualified')).toHaveText('0', { timeout: 1500 });
  });

  test('when the leads cannot be loaded the page says so with a retry, never "no leads"', async ({ page, request }) => {
    const rep = await newRep(request);
    const lead = await createLead(request, rep.token);
    await signIn(page, rep);
    await page.route(`${API_URL}/leads?*`, (route) => route.abort('connectionrefused'));
    await page.goto('/leads');
    await expect(page.getByTestId('error-state')).toContainText("Couldn't load your leads");
    await expect(page.getByText('No leads found')).toHaveCount(0);
    await expect(page.getByTestId('count-New')).toHaveCount(0);

    await page.unroute(`${API_URL}/leads?*`);
    await page.getByRole('button', { name: 'Try again' }).click();
    await expect(page.getByTestId('error-state')).toHaveCount(0);
    await expect(page.getByTestId('column-New').getByText(lead.name)).toBeVisible();
  });

  test('the dashboard labels what is "right now" and what is "all time", and an outage is not shown as zeros', async ({ page, request }) => {
    const rep = await newRep(request);
    await createLead(request, rep.token);
    await signIn(page, rep);
    await expect(page.getByRole('heading', { name: 'Dashboard' })).toBeVisible();
    await expect(page.getByRole('heading', { name: 'Pipeline funnel' }).locator('..').getByTestId('scope-now')).toBeVisible();
    await expect(page.getByRole('heading', { name: 'Performance by source' }).locator('..').getByTestId('scope-all-time')).toBeVisible();
    const winCard = page.locator('div.card', { hasText: 'Win rate' }).first();
    await expect(winCard.getByTestId('scope-all-time')).toBeVisible();
    await expect(page.getByText(/regardless of when it closed/)).toBeVisible();

    await page.route('**/api/analytics/overview', (route) => route.abort('connectionrefused'));
    await page.reload();
    await expect(page.getByTestId('error-state')).toContainText("Couldn't load the dashboard");
    await expect(page.getByText('Win rate')).toHaveCount(0);
    await expect(page.getByText('Total leads')).toHaveCount(0);
    await page.unroute('**/api/analytics/overview');
    await page.getByRole('button', { name: 'Try again' }).click();
    await expect(page.getByText('Total leads')).toBeVisible();
  });
});
