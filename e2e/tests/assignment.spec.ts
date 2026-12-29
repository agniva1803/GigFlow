import { test, expect } from '@playwright/test';
import { ADMIN, adminToken, createLead, getLead, newRep, signIn, uniq } from './helpers';

test.describe('assigning leads to people', () => {
  test('an admin picks a teammate when creating a lead; it shows on the card, the table and the detail page', async ({ page, request }) => {
    const rep = await newRep(request, 'Asha');
    const admin = await adminToken(request); // fetched up front: a connection left idle during the UI steps can be reset
    const name = uniq('Assigned Lead');
    await signIn(page, ADMIN);
    await page.goto('/leads');
    await page.getByRole('button', { name: 'Add Lead' }).click();
    const dialog = page.getByRole('dialog');
    await dialog.getByLabel('Full Name').fill(name);
    await dialog.getByLabel('Email Address').fill(`${uniq('a')}@example.com`);
    await dialog.getByLabel('Source').selectOption('Website');

    // The picker lists real people from the server, not a hard-coded list.
    const picker = dialog.getByLabel('Assigned to');
    await expect(picker.locator('option', { hasText: rep.name })).toHaveCount(1);
    await picker.selectOption({ label: rep.name });
    await dialog.getByRole('button', { name: 'Create Lead' }).click();
    await expect(dialog).toBeHidden();

    // Board card
    await expect(page.getByTestId('kanban-board').getByText(name)).toBeVisible();
    await expect(page.getByTestId('kanban-board').locator('div', { hasText: name }).getByText(`Assigned: ${rep.name}`).first()).toBeVisible();

    // Table view
    await page.getByRole('button', { name: 'Table' }).click();
    const row = page.getByRole('row', { name: new RegExp(name) });
    await expect(row.getByTestId('lead-assignee')).toHaveText(rep.name);

    // Detail page, and the API agrees (the UI is not just echoing local state).
    await row.getByRole('link', { name }).click();
    await expect(page.getByText(rep.name).first()).toBeVisible();
    const id = page.url().split('/').pop() as string;
    const stored = await getLead(request, admin, id);
    expect(stored.body.data.assignedTo._id).toBe(rep.id);
  });

  test('an admin can reassign and unassign from the edit form', async ({ page, request }) => {
    const rep = await newRep(request, 'Bela');
    const admin = await adminToken(request);
    const lead = await createLead(request, admin, { name: uniq('Reassign') });
    await signIn(page, ADMIN);
    await page.goto(`/leads/${lead._id}`);
    await page.getByRole('button', { name: 'Edit' }).click();
    await page.getByRole('dialog').getByLabel('Assigned to').selectOption({ label: rep.name });
    await page.getByRole('button', { name: 'Update Lead' }).click();
    await expect(page.getByRole('dialog')).toBeHidden();
    await expect.poll(async () => (await getLead(request, admin, lead._id)).body.data.assignedTo?._id).toBe(rep.id);

    await page.getByRole('button', { name: 'Edit' }).click();
    await page.getByRole('dialog').getByLabel('Assigned to').selectOption('');
    await page.getByRole('button', { name: 'Update Lead' }).click();
    await expect(page.getByRole('dialog')).toBeHidden();
    await expect.poll(async () => (await getLead(request, admin, lead._id)).body.data.assignedTo ?? null).toBeNull();
  });

  test("a sales rep only sees themselves in the picker and cannot enumerate colleagues", async ({ page, request }) => {
    const me = await newRep(request, 'Me');
    const other = await newRep(request, 'Other');
    await signIn(page, me);
    await page.goto('/leads');
    await page.getByRole('button', { name: 'Add Lead' }).click();
    const picker = page.getByRole('dialog').getByLabel('Assigned to');
    await expect(picker.locator('option', { hasText: `${me.name} (you)` })).toHaveCount(1);
    await expect(picker.locator('option', { hasText: other.name })).toHaveCount(0);
    await expect(page.getByRole('dialog')).not.toContainText(other.name);
  });

  test("a rep editing a lead an admin gave to a colleague sees a locked picker and can still save other fields", async ({ page, request }) => {
    const me = await newRep(request, 'Creator');
    const colleague = await newRep(request, 'Colleague');
    const lead = await createLead(request, me.token, { name: uniq('Handed Off') });
    // an admin hands it to a colleague (the rep keeps access as the creator)
    const admin = await adminToken(request);
    const put = await request.put(`http://localhost:${process.env.E2E_API_PORT ?? 5100}/api/leads/${lead._id}`, { headers: { Authorization: `Bearer ${admin}` }, data: { assignedTo: colleague.id } });
    expect(put.ok()).toBeTruthy();

    await signIn(page, me);
    await page.goto(`/leads/${lead._id}`);
    await page.getByRole('button', { name: 'Edit' }).click();
    const picker = page.getByRole('dialog').getByLabel('Assigned to');
    await expect(picker).toBeDisabled();
    await expect(picker).toContainText(colleague.name);
    await expect(page.getByRole('dialog')).toContainText('Only an admin can change who this lead is assigned to.');

    await page.getByRole('dialog').getByLabel('Notes (optional)').fill('Updated by the creator');
    await page.getByRole('button', { name: 'Update Lead' }).click();
    await expect(page.getByRole('dialog')).toBeHidden();
    const after = await getLead(request, me.token, lead._id);
    expect(after.body.data.notes).toBe('Updated by the creator');
    expect(after.body.data.assignedTo._id).toBe(colleague.id);
  });
});
