import { test, expect } from '@playwright/test';

test('@affected home page renders inside the root layout', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (err) => errors.push(err.message));
  await page.goto('/');
  await expect(page.locator('body')).toBeVisible();
  await expect(page.locator('main, nav, header').first()).toBeVisible();
  const text = (await page.locator('body').innerText()).trim();
  expect(text.length).toBeGreaterThan(0);
  await expect(page.getByRole('heading', { level: 1, name: 'Pay a bill with a swipe' })).toBeVisible();

  // The public shell must remain accessible after a fresh load.
  await page.reload();
  await expect(page.locator('body')).toBeVisible();
  await expect(page.getByRole('heading', { level: 1, name: 'Pay a bill with a swipe' })).toBeVisible();
  expect(errors).toEqual([]);
});
