import { test, expect } from '@playwright/test';

const email = process.env.E2E_USER_EMAIL;
const password = process.env.E2E_USER_PASSWORD;

test('@affected leaderboard page shows the ranked top givers or its real empty state', async ({ page }) => {
  test.setTimeout(90_000);
  test.skip(
    !email || !password,
    'setup-required: disposable test account credentials (E2E_USER_EMAIL/E2E_USER_PASSWORD) were not supplied by the runner'
  );

  // Sign in through the real UI so the leaderboard renders its signed-in state.
  await page.goto('/auth');
  await page.getByLabel(/email/i).fill(email as string);
  await page.getByLabel(/password/i).fill(password as string);
  await page.getByRole('button', { name: 'Sign in', exact: true }).click();
  await expect(page).not.toHaveURL(/\/auth/i, { timeout: 15000 });

  await page.goto('/leaderboard');

  // The leaderboard page itself must render.
  await expect(
    page.getByRole('heading', { level: 1, name: 'Leaderboard' })
  ).toBeVisible({ timeout: 15000 });

  // Both real asynchronous surfaces must settle: the account check, then the
  // live ranking read. Neither may still be loading when the outcome is read.
  await expect(page.getByTestId('leaderboard-auth-loading')).toHaveCount(0, { timeout: 20000 });
  await expect(page.getByTestId('leaderboard-loading')).toHaveCount(0, { timeout: 20000 });

  // A signed-in member must never be shown the sign-in prompt, and a failed
  // read (the page's own fallback state) must never stand in for the ranking.
  await expect(page.getByTestId('leaderboard-signin-prompt')).toHaveCount(0);
  await expect(page.getByTestId('leaderboard-error')).toHaveCount(0);
  await expect(page.locator('body')).not.toContainText('temporarily unavailable');
  await expect(page.locator('[data-testid^="sample-"]')).toHaveCount(0);

  // The real signed-in outcome, read from what the page actually renders: the
  // ordered list of ranked givers, or the honest "No givers yet" empty state.
  const list = page.getByTestId('leaderboard-list');
  const emptyState = page.getByTestId('leaderboard-empty');
  await expect(emptyState.or(list)).toBeVisible({ timeout: 20000 });

  if ((await list.count()) > 0) {
    const rows = list.getByRole('listitem');
    await expect(rows.first()).toBeVisible();

    const rowCount = await rows.count();
    expect(rowCount).toBeGreaterThan(0);
    expect(rowCount).toBeLessThanOrEqual(100);

    // Rank 1 renders first, carries its visible rank label and a Naira total.
    await expect(rows.first().getByLabel('Rank 1')).toBeVisible();
    await expect(rows.first()).toContainText('₦');

    // Every rendered row exposes its own rank on the real ranking surface.
    for (let rank = 1; rank <= rowCount; rank += 1) {
      await expect(page.getByLabel(`Rank ${rank}`)).toBeVisible();
    }

    // Totals must never increase as the ranking goes down.
    const amounts = await rows.evaluateAll((items) =>
      items.map((item) => {
        const totalText = item.querySelector('.leaderboard-total')?.textContent ?? '';
        return Number(totalText.replace(/[^0-9.]/g, '')) || 0;
      })
    );
    expect(amounts.length).toBe(rowCount);
    for (let index = 1; index < amounts.length; index += 1) {
      expect(amounts[index]).toBeLessThanOrEqual(amounts[index - 1]);
    }
  } else {
    // Fresh backend: the honest empty state must be visible instead of rows.
    await expect(emptyState).toBeVisible();
    await expect(emptyState).toContainText('No givers yet');
    await expect(page.locator('[data-testid^="leaderboard-rank"]')).toHaveCount(0);
  }
});
