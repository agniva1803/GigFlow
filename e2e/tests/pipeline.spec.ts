import { test, expect } from '@playwright/test';
import { createLead, getLead, newRep, signIn, stageKeys, uniq, watchErrors } from './helpers';

test.describe('leads and the pipeline board', () => {
  test('creating a lead from the form puts a card in the first stage; empty forms are refused', async ({ page, request }) => {
    const errors = watchErrors(page);
    const rep = await newRep(request);
    await signIn(page, rep);
    await page.goto('/leads');
    await expect(page.getByTestId('kanban-board')).toBeVisible();

    await page.getByRole('button', { name: 'Add Lead' }).click();
    const dialog = page.getByRole('dialog');
    await dialog.getByRole('button', { name: 'Create Lead' }).click();
    await expect(dialog).toBeVisible(); // still open: nothing was created
    await expect(dialog.locator('p[id$="-error"]').first()).toBeVisible();

    const name = uniq('Acme');
    await dialog.getByLabel('Full Name').fill(name);
    await dialog.getByLabel('Email Address').fill(`${uniq('a')}@example.com`);
    await dialog.getByLabel('Source').selectOption('Referral');
    await dialog.getByRole('button', { name: 'Create Lead' }).click();
    await expect(dialog).toBeHidden();
    await expect(page.getByTestId('column-New').getByText(name)).toBeVisible();
    expect(errors).toEqual([]);
  });

  test('moving a card with the stage menu persists after a reload', async ({ page, request }) => {
    const rep = await newRep(request);
    const lead = await createLead(request, rep.token);
    await signIn(page, rep);
    await page.goto('/leads');
    const card = page.getByTestId('column-New').getByTestId('lead-card').filter({ hasText: lead.name });
    await card.locator('select').selectOption({ label: 'Qualified' });
    await expect(page.getByTestId('column-Qualified').getByText(lead.name)).toBeVisible();
    await page.reload();
    await expect(page.getByTestId('column-Qualified').getByText(lead.name)).toBeVisible();
    const keys = await stageKeys(request, rep.token);
    expect((await getLead(request, rep.token, lead._id)).body.data.status).toBe(keys['Qualified']);
  });

  test('dragging a card to another column with the mouse persists on the server', async ({ page, request }) => {
    const rep = await newRep(request);
    const lead = await createLead(request, rep.token);
    await signIn(page, rep);
    await page.goto('/leads');
    const card = page.getByTestId('column-New').getByTestId('lead-card').filter({ hasText: lead.name });
    const target = page.getByTestId('column-Contacted');
    await expect(card).toBeVisible();
    await page.waitForLoadState('networkidle');

    // A real mouse gesture can lose the race with a late re-render under load, so the whole gesture
    // is retried until the card lands. A broken drag-and-drop never lands, so it still fails.
    await expect(async () => {
      if ((await target.getByText(lead.name).count()) > 0) return;
      const handle = card.locator('button[aria-label^="Drag"]');
      const h = (await handle.boundingBox())!;
      await page.mouse.move(h.x + h.width / 2, h.y + h.height / 2);
      await page.mouse.down();
      await page.mouse.move(h.x + 30, h.y + 30, { steps: 5 }); // passes the 6 px activation distance
      const t = (await target.boundingBox())!; // measured after the drag started, so layout shifts do not matter
      await page.mouse.move(t.x + t.width / 2, t.y + 80, { steps: 15 });
      await page.mouse.up();
      await expect(target.getByText(lead.name)).toBeVisible({ timeout: 3_000 });
    }).toPass({ timeout: 20_000 });
    const keys = await stageKeys(request, rep.token);
    await expect.poll(async () => (await getLead(request, rep.token, lead._id)).body.data.status).toBe(keys['Contacted']);
  });

  test('editing a lead from its page saves the change', async ({ page, request }) => {
    const rep = await newRep(request);
    const lead = await createLead(request, rep.token);
    await signIn(page, rep);
    await page.goto(`/leads/${lead._id}`);
    await page.getByRole('button', { name: 'Edit' }).click();
    const dialog = page.getByRole('dialog');
    const renamed = `${lead.name} Renamed`;
    await dialog.getByLabel('Full Name').fill(renamed);
    await dialog.getByRole('button', { name: 'Update Lead' }).click();
    await expect(dialog).toBeHidden();
    await expect(page.getByRole('heading', { name: renamed })).toBeVisible();
    expect((await getLead(request, rep.token, lead._id)).body.data.name).toBe(renamed);
  });

  test('deleting moves a lead to the trash with its history, and restore brings it back', async ({ page, request }) => {
    const rep = await newRep(request);
    const lead = await createLead(request, rep.token);
    await signIn(page, rep);
    await page.goto(`/leads/${lead._id}`);
    await page.getByRole('button', { name: 'Delete lead' }).click();
    await page.getByRole('dialog').getByRole('button', { name: 'Delete', exact: true }).click();
    await expect(page).toHaveURL(/\/leads$/);
    await expect(page.getByText(lead.name)).toHaveCount(0);

    await page.goto('/trash');
    const row = page.getByRole('listitem').filter({ hasText: lead.name });
    await expect(row).toBeVisible();
    await row.getByRole('button', { name: 'Restore' }).click();
    await expect(row).toHaveCount(0);

    await page.goto('/leads');
    await expect(page.getByTestId('column-New').getByText(lead.name)).toBeVisible();
    // The audit trail survived the round trip.
    await page.goto(`/leads/${lead._id}`);
    await expect(page.getByText('Lead moved to trash')).toBeVisible();
    await expect(page.getByText('Lead restored from trash')).toBeVisible();
  });

  test('a lead name with HTML is shown as plain text', async ({ page, request }) => {
    const rep = await newRep(request);
    const evil = `<img src=x onerror="window.__xss=1">${uniq('Mallory')}`;
    await createLead(request, rep.token, { name: evil });
    let dialogs = 0;
    page.on('dialog', (d) => { dialogs++; void d.dismiss(); });
    await signIn(page, rep);
    await page.goto('/leads');
    await expect(page.getByTestId('column-New').getByText(evil, { exact: false })).toBeVisible();
    expect(await page.evaluate(() => (window as unknown as { __xss?: number }).__xss)).toBeUndefined();
    await expect(page.getByTestId('kanban-board').locator('img[src="x"]')).toHaveCount(0);
    expect(dialogs).toBe(0);
  });
});
