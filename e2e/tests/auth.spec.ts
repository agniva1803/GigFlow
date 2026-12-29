import { test, expect } from '@playwright/test';
import { ADMIN, PASSWORD, newRep, signIn, uniq, watchErrors } from './helpers';

test.describe('authentication and roles', () => {
  test('a new user registers through the form and lands on the dashboard', async ({ page }) => {
    const errors = watchErrors(page);
    await page.goto('/register');
    await page.getByLabel('Full Name').fill('Priya Menon');
    await page.getByLabel('Email').fill(`${uniq('priya')}@example.com`);
    await page.getByLabel('Password').fill(PASSWORD);
    await page.getByRole('button', { name: 'Create Account' }).click();
    await expect(page).toHaveURL('/');
    await expect(page.getByRole('heading', { name: 'Dashboard' })).toBeVisible();
    expect(errors).toEqual([]);
  });

  test('weak passwords are rejected with a message next to the field', async ({ page }) => {
    await page.goto('/register');
    await page.getByLabel('Full Name').fill('Weak Pass');
    await page.getByLabel('Email').fill(`${uniq('weak')}@example.com`);
    await page.getByLabel('Password').fill('abc');
    await page.getByRole('button', { name: 'Create Account' }).click();
    await expect(page).toHaveURL(/\/register/);
    await expect(page.getByLabel('Password')).toHaveAttribute('type', 'password');
    await expect(page.locator('p.text-red-500')).toBeVisible();
  });

  test('when the server cannot be reached, sign-in and registration say so instead of a vague "failed"', async ({ page }) => {
    await page.route('**/api/auth/**', (route) => route.abort('connectionrefused'));
    await page.goto('/login');
    await page.getByLabel('Email').fill(`${uniq('offline')}@example.com`);
    await page.getByLabel('Password').fill(PASSWORD);
    await page.getByRole('button', { name: 'Sign In' }).click();
    await expect(page.getByText("Can't reach the server")).toBeVisible();
    await expect(page.getByText('Login failed')).toHaveCount(0);
    await expect(page).toHaveURL(/\/login/);

    await page.goto('/register');
    await page.getByLabel('Full Name').fill('Offline User');
    await page.getByLabel('Email').fill(`${uniq('offline')}@example.com`);
    await page.getByLabel('Password').fill(PASSWORD);
    await page.getByRole('button', { name: 'Create Account' }).click();
    await expect(page.getByText("Can't reach the server")).toBeVisible();
    await expect(page.getByText('Registration failed')).toHaveCount(0);
  });

  test('a wrong password shows one generic error and stays on the login page', async ({ page, request }) => {
    const rep = await newRep(request);
    await page.goto('/login');
    await page.getByLabel('Email').fill(rep.email);
    await page.getByLabel('Password').fill('WrongPass999');
    await page.getByRole('button', { name: 'Sign In' }).click();
    await expect(page.getByText('Invalid email or password')).toBeVisible();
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
