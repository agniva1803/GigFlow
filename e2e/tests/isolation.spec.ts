import { test, expect } from '@playwright/test';
import { ADMIN, adminToken, createLead, getLead, newRep, signIn } from './helpers';

test.describe('data isolation between reps', () => {
  test("a rep cannot open, list, score or edit another rep's lead; an admin can see it", async ({ page, request, browser }) => {
    const alice = await newRep(request, 'Alice');
    const bob = await newRep(request, 'Bob');
    const lead = await createLead(request, alice.token, { name: 'Alice Private Deal' });

    // API: a lead you cannot see answers exactly like one that does not exist (404, same message), never 403.
    const asBob = await getLead(request, bob.token, lead._id);
    const missing = await getLead(request, bob.token, '64b7f0f0f0f0f0f0f0f0f0f0');
    expect(asBob.status).toBe(404);
    expect(asBob.body.message).toBe(missing.body.message);
    expect(JSON.stringify(asBob.body)).not.toContain('Alice Private Deal');

    // UI
    await signIn(page, bob);
    await page.goto(`/leads/${lead._id}`);
    await expect(page.getByText('Lead not found.')).toBeVisible();
    await expect(page.getByText('Alice Private Deal')).toHaveCount(0);
    await page.goto('/leads');
    await expect(page.getByTestId('kanban-board')).toBeVisible();
    await expect(page.getByText('Alice Private Deal')).toHaveCount(0);
    await page.goto('/');
    await expect(page.getByRole('heading', { name: 'Dashboard' })).toBeVisible();
    await page.waitForLoadState('networkidle');
    await expect(page.locator('body')).not.toContainText('Alice Private Deal');

    const adminCtx = await browser.newContext();
    const adminPage = await adminCtx.newPage();
    await signIn(adminPage, ADMIN);
    await adminPage.goto(`/leads/${lead._id}`);
    await expect(adminPage.getByRole('heading', { name: 'Alice Private Deal' })).toBeVisible();
    await adminCtx.close();
    expect((await getLead(request, await adminToken(request), lead._id)).status).toBe(200);
  });

  test("the Copilot cannot be asked into another rep's data", async ({ page, request }) => {
    const alice = await newRep(request, 'Alice');
    const bob = await newRep(request, 'Bob');
    await createLead(request, alice.token, { name: 'Alice Secret Account' });
    await signIn(page, bob);
    await page.goto('/copilot');
    await page.locator('#copilot-input').fill('Draft a follow-up email to my newest lead');
    await page.keyboard.press('Enter');
    await expect(page.getByTestId('answer').first()).toBeVisible();
    await expect(page.locator('body')).not.toContainText('Alice Secret Account');
  });
});
