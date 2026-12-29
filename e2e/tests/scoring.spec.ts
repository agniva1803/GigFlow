import { test, expect } from '@playwright/test';
import { addTask, createLead, newRep, score, signIn, stageKeys, updateLead, watchErrors } from './helpers';

const shownScore = async (page: import('@playwright/test').Page): Promise<number> => Number((await page.getByTestId('score-badge').innerText()).match(/\d+/)![0]);

test.describe('lead scoring', () => {
  test('the breakdown on screen adds up to the score, and scheduling a follow-up moves it by exactly 15', async ({ page, request }) => {
    const errors = watchErrors(page);
    const rep = await newRep(request);
    const lead = await createLead(request, rep.token);
    await signIn(page, rep);
    await page.goto(`/leads/${lead._id}`);
    await expect(page.getByTestId('score-factors')).toBeVisible();

    const base = Number(await page.getByTestId('score-base').innerText());
    const points = (await page.getByTestId('factor-points').allInnerTexts()).map(Number);
    expect(points).toHaveLength(5);
    const total = Math.min(100, Math.max(0, base + points.reduce((a, b) => a + b, 0)));
    expect(await shownScore(page)).toBe(total);
    await expect(page.getByTestId('next-action')).toBeVisible();
    await expect(page.getByText(/not a probability/i)).toBeVisible();
    // The band is spelled out in words, not only by colour.
    await expect(page.getByTestId('score-badge')).toContainText(/High|Medium|Low/);

    const before = await score(request, rep.token, lead._id);
    expect(before.result.factors.find((f: { key: string }) => f.key === 'follow_up').points).toBe(-5);
    await addTask(request, rep.token, lead._id, 'Call back', 48);
    await page.reload();
    await expect(page.getByTestId('score-factors')).toBeVisible();
    const after = await score(request, rep.token, lead._id);
    expect(after.result.rawScore).toBe(before.result.rawScore + 15);
    expect(await shownScore(page)).toBe(after.result.score);
    expect(errors).toEqual([]);
  });

  test('the dashboard lists top opportunities in the same order as the API, and a won lead is not scored', async ({ page, request }) => {
    const rep = await newRep(request);
    const keys = await stageKeys(request, rep.token);
    const hot = await createLead(request, rep.token, { status: keys['Qualified'] });
    await addTask(request, rep.token, hot._id, 'Send contract', 48);
    const warm = await createLead(request, rep.token);
    const closed = await createLead(request, rep.token);
    await updateLead(request, rep.token, closed._id, { status: keys['Won'] });

    await signIn(page, rep);
    const panel = page.getByTestId('top-opportunities');
    await expect(panel.getByRole('listitem')).toHaveCount(2); // the won lead is not a candidate
    const names = await panel.locator('li p.font-medium').allInnerTexts();
    expect(names).toEqual([hot.name, warm.name]);
    await expect(panel.getByRole('listitem').first()).toContainText(/High|Medium/);

    await page.goto(`/leads/${closed._id}`);
    await expect(page.getByText('Closed leads (won or lost) are not scored.')).toBeVisible();
    await expect(page.getByTestId('score-badge')).toHaveCount(0);
  });
});
