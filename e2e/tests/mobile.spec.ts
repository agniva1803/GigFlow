import { test, expect, devices } from '@playwright/test';
import { addTask, clippedOrOverflowing, createLead, newRep, noHorizontalScroll, signIn, watchErrors } from './helpers';

const WIDTH = 390;
test.use({ ...devices['Pixel 7'], viewport: { width: WIDTH, height: 844 } });

test.describe('phone layout (390 px)', () => {
  test('no page scrolls sideways, the menu works, and a card can be moved with the stage menu', async ({ page, request }) => {
    const errors = watchErrors(page);
    const rep = await newRep(request);
    const lead = await createLead(request, rep.token, { name: 'Phone Lead With A Fairly Long Name', email: 'a-rather-long-email-address-for-layout@example-domain.com' });
    await addTask(request, rep.token, lead._id, 'Call', -5);
    await signIn(page, rep);

    for (const path of ['/', '/leads', `/leads/${lead._id}`, '/tasks', '/copilot', '/trash']) {
      await page.goto(path);
      await expect(page.locator('main, [role=main], h1').first()).toBeVisible();
      await page.waitForLoadState('networkidle');
      expect(await noHorizontalScroll(page, WIDTH), `horizontal scroll on ${path}`).toBe(true);
      expect(await clippedOrOverflowing(page, WIDTH), `content cut off or overflowing on ${path}`).toEqual([]);
    }

    await page.goto('/');
    await page.getByRole('button', { name: 'Open navigation' }).click();
    await page.getByRole('navigation').getByRole('link', { name: 'Leads' }).click();
    await expect(page).toHaveURL(/\/leads$/);

    const card = page.getByTestId('column-New').getByTestId('lead-card').filter({ hasText: lead.name });
    await card.locator('select').selectOption({ label: 'Contacted' });
    await expect(page.getByTestId('column-Contacted').getByText(lead.name)).toBeVisible();
    expect(errors).toEqual([]);
  });
});
