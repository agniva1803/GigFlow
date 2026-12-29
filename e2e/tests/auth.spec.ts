import { test, expect } from '@playwright/test';
import { ADMIN, PASSWORD, newRep, signIn, uniq, watchErrors } from './helpers';

test.describe('authentication and roles', () => {
  test('a new user registers through the form and lands on the dashboard', async ({ page }) => {
    const errors = watchErrors(page);
    await page.goto('/register');
    await page.getByLabel('Full Name').fill('Priya Menon');
    await page.getByLabel('Email').fill(`${uniq('priya')}@example.com`);
    await page.getByLabel('Password', { exact: true }).fill(PASSWORD);
    await page.getByRole('button', { name: 'Create Account' }).click();
    await expect(page).toHaveURL('/');
    await expect(page.getByRole('heading', { name: 'Dashboard' })).toBeVisible();
    expect(errors).toEqual([]);
  });

  test('weak passwords are rejected with a message next to the field', async ({ page }) => {
    await page.goto('/register');
    await page.getByLabel('Full Name').fill('Weak Pass');
    await page.getByLabel('Email').fill(`${uniq('weak')}@example.com`);
    await page.getByLabel('Password', { exact: true }).fill('abc');
    await page.getByRole('button', { name: 'Create Account' }).click();
    await expect(page).toHaveURL(/\/register/);
    await expect(page.getByLabel('Password', { exact: true })).toHaveAttribute('type', 'password');
    await expect(page.getByTestId('rule-length')).toHaveAttribute('data-met', 'false');
    await expect(page.locator('p[id$="-error"]')).toBeVisible();
  });

  test('the sign-up form shows the password rules and ticks them off as you type', async ({ page }) => {
    await page.goto('/register');
    const pw = page.getByLabel('Password', { exact: true });
    const met = async (id: string) => page.getByTestId(`rule-${id}`).getAttribute('data-met');
    expect([await met('length'), await met('letter'), await met('number')]).toEqual(['false', 'false', 'false']);
    await pw.fill('abcdefgh');
    expect([await met('length'), await met('letter'), await met('number')]).toEqual(['true', 'true', 'false']);
    await pw.fill('abc1');
    expect([await met('length'), await met('letter'), await met('number')]).toEqual(['false', 'true', 'true']);
    await pw.fill('abcdefg1');
    expect([await met('length'), await met('letter'), await met('number')]).toEqual(['true', 'true', 'true']);

    // 7 characters is refused by the form, and nothing is sent to the server.
    let sent = false;
    await page.route('**/api/auth/register', (route) => { sent = true; return route.continue(); });
    await page.getByLabel('Full Name').fill('Rules Check');
    await page.getByLabel('Email').fill(`${uniq('rules')}@example.com`);
    await pw.fill('abcde12');
    await page.getByRole('button', { name: 'Create Account' }).click();
    await expect(page.getByText('does not meet all the requirements')).toBeVisible();
    expect(sent).toBe(false);
  });

  test('registering with an email that is already used says so next to the email field', async ({ page, request }) => {
    const rep = await newRep(request);
    await page.goto('/register');
    await page.getByLabel('Full Name').fill('Second Person');
    await page.getByLabel('Email').fill(rep.email);
    await page.getByLabel('Password', { exact: true }).fill(PASSWORD);
    await page.getByRole('button', { name: 'Create Account' }).click();
    await expect(page.getByText('An account with this email already exists')).toBeVisible();
    await expect(page.getByLabel('Email')).toHaveAttribute('aria-invalid', 'true');
    await expect(page).toHaveURL(/\/register/);
  });

  test('the show/hide password button has a name and really toggles the field', async ({ page }) => {
    await page.goto('/login');
    const pw = page.getByLabel('Password', { exact: true });
    await pw.fill('Secret123');
    await expect(pw).toHaveAttribute('type', 'password');
    await page.getByRole('button', { name: 'Show password' }).click();
    await expect(pw).toHaveAttribute('type', 'text');
    await page.getByRole('button', { name: 'Hide password' }).click();
    await expect(pw).toHaveAttribute('type', 'password');
  });

  test('the sign-in page never prints credentials', async ({ page }) => {
    await page.goto('/login');
    await expect(page.locator('body')).not.toContainText(/demo credentials|admin123|sales123|admin@gigflow\.com/i);
  });

  test('when the server cannot be reached, sign-in and registration say so instead of a vague "failed"', async ({ page }) => {
    await page.route('**/api/auth/**', (route) => route.abort('connectionrefused'));
    await page.goto('/login');
    await page.getByLabel('Email').fill(`${uniq('offline')}@example.com`);
    await page.getByLabel('Password', { exact: true }).fill(PASSWORD);
    await page.getByRole('button', { name: 'Sign In' }).click();
    await expect(page.getByRole('alert').getByText("Can't reach the server")).toBeVisible();
    await expect(page.getByText('Login failed')).toHaveCount(0);
    await expect(page).toHaveURL(/\/login/);

    await page.goto('/register');
    await page.getByLabel('Full Name').fill('Offline User');
    await page.getByLabel('Email').fill(`${uniq('offline')}@example.com`);
    await page.getByLabel('Password', { exact: true }).fill(PASSWORD);
    await page.getByRole('button', { name: 'Create Account' }).click();
    await expect(page.getByText("Can't reach the server")).toBeVisible();
    await expect(page.getByText('Registration failed')).toHaveCount(0);
  });

  test('a wrong password shows one generic error and stays on the login page', async ({ page, request }) => {
    const rep = await newRep(request);
    await page.goto('/login');
    await page.getByLabel('Email').fill(rep.email);
    await page.getByLabel('Password', { exact: true }).fill('WrongPass999');
    await page.getByRole('button', { name: 'Sign In' }).click();
    await expect(page.getByRole('alert').getByText('Invalid email or password')).toBeVisible();
    await expect(page).toHaveURL(/\/login/);
    // Same message for an unknown email: the page must not reveal which emails exist.
    await page.getByLabel('Email').fill(`${uniq('nobody')}@example.com`);
    await page.getByRole('button', { name: 'Sign In' }).click();
    await expect(page.getByText('Invalid email or password')).toBeVisible();
  });

  test('protected pages redirect to login, and sign out ends the session', async ({ page, request }) => {
    await page.goto('/leads');
    await expect(page).toHaveURL(/\/login/);

    const rep = await newRep(request);
    await signIn(page, rep);
    await page.goto('/leads');
    await expect(page.getByTestId('kanban-board')).toBeVisible();

    await page.getByRole('button', { name: 'Sign Out' }).click();
    await expect(page).toHaveURL(/\/login/);
    await page.goto('/leads');
    await expect(page).toHaveURL(/\/login/);
  });

  test('a sales rep gets no team table and no pipeline settings; an admin gets both', async ({ page, request, browser }) => {
    const rep = await newRep(request);
    await signIn(page, rep);
    await expect(page.getByRole('heading', { name: 'Dashboard' })).toBeVisible();
    await expect(page.getByText('Team performance')).toHaveCount(0);
    await expect(page.getByRole('link', { name: 'Pipeline settings' })).toHaveCount(0);
    await page.goto('/settings/pipeline');
    await expect(page.getByRole('heading', { name: 'Pipeline settings' })).toHaveCount(0);

    const ctx = await browser.newContext();
    const adminPage = await ctx.newPage();
    await signIn(adminPage, ADMIN);
    await expect(adminPage.getByText('Team performance')).toBeVisible();
    await expect(adminPage.getByRole('link', { name: 'Pipeline settings' })).toBeVisible();
    await ctx.close();
  });
});
