import { test, expect } from '@playwright/test';
import { addTask, createLead, myTasks, newRep, signIn, uniq, watchErrors } from './helpers';

const ask = async (page: import('@playwright/test').Page, text: string) => {
  await page.locator('#copilot-input').fill(text);
  await page.keyboard.press('Enter');
};

test.describe('AI Copilot (the built-in assistant, the real tools, permissions and approval flow)', () => {
  test('answers from real data and names the tool it used', async ({ page, request }) => {
    const errors = watchErrors(page);
    const rep = await newRep(request);
    const lead = await createLead(request, rep.token);
    const title = uniq('Chase invoice');
    await addTask(request, rep.token, lead._id, title, -30);
    await signIn(page, rep);
    await page.getByRole('link', { name: 'AI Copilot' }).click();
    // The page is honest about which engine answers: the built-in one, with no outside AI.
    await expect(page.getByTestId('copilot-provider')).toContainText('Built-in assistant');
    await expect(page.getByText('It is not a language model')).toBeVisible();
    await page.getByRole('button', { name: 'Which follow-ups are overdue?' }).click();
    const answer = page.getByTestId('answer').first();
    await expect(answer).toContainText(title);
    await expect(page.getByText('Checked overdue follow-ups')).toBeVisible();
    expect(errors).toEqual([]);
  });

  test('an email draft is marked NOT SENT and opens a mailto link; a hostile lead name stays inert', async ({ page, request }) => {
    const rep = await newRep(request);
    await createLead(request, rep.token, { name: `<img src=x onerror="window.__xss=1">${uniq('Mal')}` });
    let dialogs = 0;
    page.on('dialog', (d) => { dialogs++; void d.dismiss(); });
    await signIn(page, rep);
    await page.goto('/copilot');
    await ask(page, 'Draft a follow-up email to my newest lead');
    const draft = page.getByTestId('email-draft');
    await expect(draft).toBeVisible();
    await expect(draft).toContainText('NOT SENT');
    const href = (await draft.getByRole('link').getAttribute('href')) ?? '';
    expect(href).toMatch(/^mailto:/);
    expect(href).toMatch(/subject=/);
    await expect(page.locator('[data-testid=email-draft] img, [data-testid=answer] img')).toHaveCount(0);
    expect(await page.evaluate(() => (window as unknown as { __xss?: number }).__xss)).toBeUndefined();
    expect(dialogs).toBe(0);
  });

  test('a proposal creates nothing until approved; approving creates exactly one task; rejecting creates none', async ({ page, request }) => {
    const rep = await newRep(request);
    await createLead(request, rep.token);
    await signIn(page, rep);
    await page.goto('/copilot');
    const before = (await myTasks(request, rep.token)).length;

    await ask(page, 'Propose a follow-up for my newest lead');
    const proposal = page.getByTestId('proposal').first();
    await expect(proposal).toBeVisible();
    expect((await myTasks(request, rep.token)).length).toBe(before);

    await proposal.getByRole('button', { name: 'Approve' }).click();
    await expect(page.getByText('Approved — the follow-up was created')).toBeVisible();
    const afterApprove = await myTasks(request, rep.token);
    expect(afterApprove.length).toBe(before + 1);
    expect(afterApprove.some((t) => t.title.startsWith('Check in with'))).toBe(true);

    await ask(page, 'Propose a follow-up for my newest lead');
    await expect(page.getByTestId('proposal')).toHaveCount(2);
    await page.getByTestId('proposal').nth(1).getByRole('button', { name: 'Reject' }).click();
    await expect(page.getByText('Rejected. Nothing was created.')).toBeVisible();
    expect((await myTasks(request, rep.token)).length).toBe(before + 1);
  });

  test('an undecided proposal is recovered after a reload, and a second question is accepted', async ({ page, request }) => {
    const rep = await newRep(request);
    await createLead(request, rep.token);
    await signIn(page, rep);
    await page.goto('/copilot');
    await ask(page, 'Propose a follow-up for my newest lead');
    await expect(page.getByTestId('proposal')).toHaveCount(1);
    await page.reload();
    await expect(page.getByTestId('waiting-panel').getByTestId('proposal')).toHaveCount(1);

    await ask(page, 'Summarise my pipeline');
    await expect(page.getByText('Checked pipeline metrics')).toBeVisible();
    await ask(page, 'And overdue ones?');
    await expect(page.getByTestId('answer')).toHaveCount(2);
    await expect(page.getByRole('alert')).toHaveCount(0);
  });

  test('top-lead questions quote the server score instead of inventing one', async ({ page, request }) => {
    const rep = await newRep(request);
    const lead = await createLead(request, rep.token);
    await signIn(page, rep);
    await page.goto('/copilot');
    await ask(page, 'Which leads should I focus on?');
    const apiScore = (await (await request.get(`http://localhost:${process.env.E2E_API_PORT ?? 5100}/api/leads/${lead._id}/score`, { headers: { Authorization: `Bearer ${rep.token}` } })).json()).data.result.score;
    await expect(page.getByTestId('answer').first()).toContainText(`score ${apiScore}`);
  });
});
