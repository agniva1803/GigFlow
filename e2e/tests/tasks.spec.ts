import { test, expect } from '@playwright/test';
import { addTask, createLead, myTasks, newRep, signIn, uniq } from './helpers';

test.describe('follow-up tasks', () => {
  test('adding a follow-up from the lead page lists it; completing it persists', async ({ page, request }) => {
    const rep = await newRep(request);
    const lead = await createLead(request, rep.token);
    await signIn(page, rep);
    await page.goto(`/leads/${lead._id}`);
    const title = uniq('Book demo');
    await page.getByLabel('Follow-up title').fill(title);
    await page.getByRole('button', { name: 'Tomorrow' }).click();
    await page.getByRole('form', { name: 'Add follow-up' }).getByRole('button', { name: 'Add' }).click();

    // Only follow-up rows have a checkbox (the activity timeline below also mentions the title).
    const row = () => page.getByRole('listitem').filter({ has: page.getByRole('checkbox') }).filter({ hasText: title });
    await expect(row()).toBeVisible();
    await row().getByRole('checkbox').click();
    await expect(row().locator('.line-through')).toBeVisible();

    await page.reload();
    await expect(row().locator('.line-through')).toBeVisible();
    const tasks = await myTasks(request, rep.token);
    expect(tasks.filter((t) => t.title === title && t.completedAt)).toHaveLength(1);
  });

  test('an overdue follow-up raises the dashboard banner, shows under Overdue, and clears when done', async ({ page, request }) => {
    const rep = await newRep(request);
    const lead = await createLead(request, rep.token);
    const title = uniq('Send proposal');
    await addTask(request, rep.token, lead._id, title, -26);
    await signIn(page, rep);
    await expect(page.getByText('You have 1 overdue follow-up.')).toBeVisible();

    await page.goto('/tasks');
    await page.getByRole('tab', { name: /Overdue/ }).click();
    const item = page.getByRole('listitem').filter({ hasText: title });
    await expect(item).toBeVisible();
    await item.getByRole('checkbox').click();
    await expect(item).toHaveCount(0);

    await page.goto('/');
    await expect(page.getByRole('heading', { name: 'Dashboard' })).toBeVisible();
    await expect(page.getByText(/overdue follow-up/)).toHaveCount(0);
  });

  test('a task due later today appears under Today and not under Overdue', async ({ page, request }) => {
    const rep = await newRep(request);
    const lead = await createLead(request, rep.token);
    const title = uniq('Intro call');
    await addTask(request, rep.token, lead._id, title, 0.05); // a few minutes from now
    await signIn(page, rep);
    await page.goto('/tasks');
    await page.getByRole('tab', { name: /Today/ }).click();
    await expect(page.getByRole('listitem').filter({ hasText: title })).toBeVisible();
    await page.getByRole('tab', { name: /Overdue/ }).click();
    await expect(page.getByRole('listitem').filter({ hasText: title })).toHaveCount(0);
  });

  test('overdue, today and upcoming never overlap, and each tab\'s badge equals the length of its list', async ({ page, request }) => {
    const rep = await newRep(request);
    const lead = await createLead(request, rep.token);
    const over = uniq('Overdue');
    const over2 = uniq('Overdue-B');
    const today = uniq('Today');
    const soon = uniq('Upcoming-A');
    const later = uniq('Upcoming-B');
    await addTask(request, rep.token, lead._id, over, -30);
    await addTask(request, rep.token, lead._id, over2, -50);
    await addTask(request, rep.token, lead._id, today, 0.05);
    await addTask(request, rep.token, lead._id, soon, 72);
    await addTask(request, rep.token, lead._id, later, 24 * 20);
    await signIn(page, rep);
    await page.goto('/tasks');
    await expect(page.getByTestId('task-legend')).toContainText('exactly one of them');

    const where: Record<string, string[]> = { Overdue: [over, over2], Today: [today], Upcoming: [soon, later] };
    const everything = [over, over2, today, soon, later];
    for (const [tab, mine] of Object.entries(where)) {
      await page.getByRole('tab', { name: new RegExp(tab) }).click();
      for (const t of everything) {
        await expect(page.getByRole('listitem').filter({ hasText: t }), `${t} in ${tab}`).toHaveCount(mine.includes(t) ? 1 : 0);
      }
      // the number on the tab is the number of rows under it
      await expect(page.getByRole('tab', { name: new RegExp(tab) })).toContainText(String(mine.length));
    }
    await page.getByRole('tab', { name: /All open/ }).click();
    for (const t of everything) await expect(page.getByRole('listitem').filter({ hasText: t })).toHaveCount(1);
    await expect(page.getByRole('tab', { name: /All open/ })).toContainText('5');
  });

  test('completing an upcoming follow-up moves it to Done, newest completion first', async ({ page, request }) => {
    const rep = await newRep(request);
    const lead = await createLead(request, rep.token);
    const a = uniq('First-done');
    const b = uniq('Second-done');
    await addTask(request, rep.token, lead._id, a, 48);
    await addTask(request, rep.token, lead._id, b, 96);
    await signIn(page, rep);
    await page.goto('/tasks');
    await page.getByRole('tab', { name: /Upcoming/ }).click();
    await page.getByRole('checkbox', { name: `Mark done: ${a}` }).click();
    await expect(page.getByRole('listitem').filter({ hasText: a })).toHaveCount(0);
    await page.waitForTimeout(50);
    await page.getByRole('checkbox', { name: `Mark done: ${b}` }).click();
    await expect(page.getByRole('listitem').filter({ hasText: b })).toHaveCount(0);
    await page.getByRole('tab', { name: /Done/ }).click();
    const rows = page.getByRole('listitem');
    await expect(rows).toHaveCount(2);
    await expect(rows.nth(0)).toContainText(b); // completed last, listed first
    await expect(rows.nth(1)).toContainText(a);
  });

  test('when follow-ups cannot be loaded the page says so, and does not claim "Nothing overdue"', async ({ page, request }) => {
    const rep = await newRep(request);
    const lead = await createLead(request, rep.token);
    const title = uniq('Still there');
    await addTask(request, rep.token, lead._id, title, -5);
    await signIn(page, rep);
    await page.route('**/api/tasks?*', (route) => route.abort('connectionrefused'));
    await page.goto('/tasks');
    await expect(page.getByTestId('error-state')).toContainText("Couldn't load your follow-ups");
    await expect(page.getByText('Nothing overdue')).toHaveCount(0);
    await page.unroute('**/api/tasks?*');
    await page.getByRole('button', { name: 'Try again' }).click();
    await expect(page.getByRole('listitem').filter({ hasText: title })).toBeVisible();
  });

  test('the page does not promise email or push delivery', async ({ page, request }) => {
    const rep = await newRep(request);
    await signIn(page, rep);
    await page.goto('/tasks');
    await expect(page.getByText('They are not emailed or pushed.')).toBeVisible();
    await expect(page.locator('body')).not.toContainText(/we.ll (email|notify|remind) you|email reminder|push notification/i);
  });
});
