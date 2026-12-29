import { test, expect, type Page } from '@playwright/test';
import { createLead, newRep, signIn } from './helpers';

/** Colour maths (WCAG 2.x relative luminance) used to guard the theme tokens. */
const lum = (raw: string): number => {
  const hex = raw.length === 4 ? '#' + [...raw.slice(1)].map((ch) => ch + ch).join('') : raw;
  const c = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
  return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
};
const contrast = (a: string, b: string): number => {
  const [hi, lo] = [lum(a), lum(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
};

/** Every visible form control must have a name a screen reader can announce. */
const unnamedControls = (page: Page) =>
  page.evaluate(() => {
    const bad: string[] = [];
    document.querySelectorAll<HTMLElement>('input:not([type=hidden]), select, textarea').forEach((el) => {
      const r = el.getBoundingClientRect();
      if (r.width === 0 || r.height === 0) return;
      const id = el.id;
      const labelled =
        el.getAttribute('aria-label')?.trim() ||
        (el.getAttribute('aria-labelledby') && document.getElementById(el.getAttribute('aria-labelledby')!)?.textContent?.trim()) ||
        (id && document.querySelector(`label[for="${CSS.escape(id)}"]`)?.textContent?.trim()) ||
        el.closest('label')?.textContent?.trim();
      if (!labelled) bad.push(`${el.tagName.toLowerCase()}${id ? '#' + id : ''}[${el.getAttribute('type') ?? ''}]`);
    });
    return bad;
  });

test.describe('accessibility basics', () => {
  test('every page has one main landmark and one h1, and no unlabeled form controls', async ({ page, request }) => {
    const rep = await newRep(request);
    const lead = await createLead(request, rep.token);
    const check = async (path: string) => {
      await page.goto(path);
      await page.waitForLoadState('networkidle');
      expect(await page.getByRole('main').count(), `${path} main`).toBe(1);
      expect(await page.locator('h1').count(), `${path} h1`).toBe(1);
      expect(await unnamedControls(page), `${path} unlabeled controls`).toEqual([]);
    };
    await check('/login');
    await check('/register');
    await signIn(page, rep);
    for (const p of ['/', '/leads', `/leads/${lead._id}`, '/tasks', '/copilot', '/trash']) await check(p);
    await page.goto('/leads');
    await page.getByRole('button', { name: 'Table' }).click();
    expect(await unnamedControls(page), 'table view controls').toEqual([]);
  });

  test('the add-lead dialog traps focus, closes on Escape and gives focus back', async ({ page, request }) => {
    const rep = await newRep(request);
    await signIn(page, rep);
    await page.goto('/leads');
    const trigger = page.getByRole('button', { name: 'Add Lead' });
    await trigger.focus();
    await trigger.press('Enter');
    const dialog = page.getByRole('dialog');
    await expect(dialog).toBeVisible();
    await expect(dialog).toHaveAttribute('aria-modal', 'true');
    await expect(dialog).toHaveAccessibleName(/lead/i);
    expect(await page.evaluate(() => !!document.activeElement?.closest('[role=dialog]'))).toBe(true);
    // Tab around the whole dialog twice: focus must never leave it.
    for (let i = 0; i < 30; i++) {
      await page.keyboard.press('Tab');
      expect(await page.evaluate(() => !!document.activeElement?.closest('[role=dialog]')), `Tab #${i + 1}`).toBe(true);
    }
    for (let i = 0; i < 30; i++) {
      await page.keyboard.press('Shift+Tab');
      expect(await page.evaluate(() => !!document.activeElement?.closest('[role=dialog]')), `Shift+Tab #${i + 1}`).toBe(true);
    }
    await page.keyboard.press('Escape');
    await expect(dialog).toBeHidden();
    await expect(trigger).toBeFocused();
  });

  test('on a phone the closed menu is out of reach, Escape closes the open one and returns focus', async ({ page, request }) => {
    const rep = await newRep(request);
    await page.setViewportSize({ width: 390, height: 844 });
    await signIn(page, rep);
    const nav = page.getByRole('navigation', { name: 'Main navigation' }).or(page.locator('aside[aria-label="Main navigation"]'));
    const opener = page.getByRole('button', { name: 'Open navigation' });
    await expect(nav).toBeHidden(); // visibility:hidden — not tabbable, not read by a screen reader
    await expect(opener).toHaveAttribute('aria-expanded', 'false');
    // Walk the whole page by keyboard: nothing inside the closed drawer may ever receive focus.
    for (let i = 0; i < 25; i++) {
      await page.keyboard.press('Tab');
      expect(await page.evaluate(() => !!document.activeElement?.closest('aside')), `Tab #${i + 1}`).toBe(false);
    }
    await opener.click();
    await expect(nav).toBeVisible();
    await expect(opener).toHaveAttribute('aria-expanded', 'true');
    await page.keyboard.press('Escape');
    await expect(nav).toBeHidden();
    await expect(opener).toBeFocused();
    // On a desktop-width screen the navigation is simply always there.
    await page.setViewportSize({ width: 1440, height: 900 });
    await expect(nav).toBeVisible();
  });

  const sizes: [number, number][] = [[1440, 900], [1024, 768], [768, 1024], [390, 844], [360, 740]];
  for (const [w, h] of sizes) {
    test(`no sideways page scrolling and no cut-off controls at ${w}px`, async ({ page, request }) => {
      test.setTimeout(90_000);
      const rep = await newRep(request);
      const lead = await createLead(request, rep.token);
      await page.setViewportSize({ width: w, height: h });
      const overflow = () => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
      await page.goto('/login');
      expect(await overflow(), 'login').toBeLessThanOrEqual(0);
      await page.goto('/register');
      expect(await overflow(), 'register').toBeLessThanOrEqual(0);
      await signIn(page, rep);
      for (const p of ['/', '/leads', `/leads/${lead._id}`, '/tasks', '/copilot', '/trash']) {
        await page.goto(p);
        await page.waitForLoadState('networkidle');
        expect(await overflow(), `${p} page`).toBeLessThanOrEqual(0);
      }
      await page.goto('/leads');
      await page.getByRole('button', { name: 'Table' }).click();
      await expect(page.getByTestId('lead-assignee').first()).toBeVisible();
      expect(await overflow(), 'table view').toBeLessThanOrEqual(0);
      await page.getByRole('button', { name: 'Add Lead' }).click();
      const box = await page.getByRole('dialog').boundingBox();
      expect(box!.x).toBeGreaterThanOrEqual(0);
      expect(box!.x + box!.width).toBeLessThanOrEqual(w);
      // Every tappable control in the dialog is big enough to hit on a phone (WCAG 2.2: at least 24px).
      const tiny = await page.getByRole('dialog').locator('button, input, select, textarea').evaluateAll((els) =>
        els.filter((e) => { const r = e.getBoundingClientRect(); return r.width > 0 && (r.height < 24 || r.width < 24); }).map((e) => e.outerHTML.slice(0, 80)));
      expect(tiny).toEqual([]);
    });
  }

  test('text colours keep readable contrast in both themes', async ({ page }) => {
    await page.goto('/login');
    const tokens = await page.evaluate(() => {
      const read = (dark: boolean) => {
        document.documentElement.classList.toggle('dark', dark);
        const cs = getComputedStyle(document.documentElement);
        const out: Record<string, string> = {};
        for (const k of ['bg-primary', 'bg-secondary', 'bg-tertiary', 'text-primary', 'text-secondary', 'text-muted']) out[k] = cs.getPropertyValue(`--${k}`).trim();
        return out;
      };
      return { light: read(false), dark: read(true) };
    });
    for (const theme of ['light', 'dark'] as const) {
      const t = tokens[theme];
      for (const fg of ['text-primary', 'text-secondary', 'text-muted']) {
        for (const bg of ['bg-primary', 'bg-secondary', 'bg-tertiary']) {
          expect(contrast(t[fg], t[bg]), `${theme}: ${fg} on ${bg} (${t[fg]} on ${t[bg]})`).toBeGreaterThanOrEqual(4.5);
        }
      }
    }
    // Primary buttons are white text on the brand colour.
    await page.goto('/login');
    const bg = await page.getByRole('button', { name: 'Sign In' }).evaluate((el) => getComputedStyle(el).backgroundColor);
    const [r, g, b] = bg.match(/\d+/g)!.map(Number);
    const hex = '#' + [r, g, b].map((n) => n.toString(16).padStart(2, '0')).join('');
    expect(contrast('#ffffff', hex), `primary button ${hex}`).toBeGreaterThanOrEqual(4.5);
  });
});
