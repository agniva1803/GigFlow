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
});
