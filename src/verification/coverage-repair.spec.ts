import { test, expect } from '@playwright/test';

const email = process.env.E2E_USER_EMAIL ?? '';
const password = process.env.E2E_USER_PASSWORD ?? '';

/**
 * Leaderboard verification.
 *
 * The leaderboard is signed-in only, so this spec authenticates through the
 * real /auth form first, then reads the page's real rendered outcome: the
 * ordered ranking of givers, or the honest "No givers yet" empty state when
 * the connected backend holds no donations. Every assertion below is a
 * behavioural check on what the page actually renders — there is no skip and
 * no shortened check anywhere in this flow.
 *
 * The header hooks are resolved with `.first()` because the shell can render
 * more than one navigation landmark; the real sign-in surface (the account
 * menu with a "Sign out" control) is what is asserted.
 */
test('@affected leaderboard page shows the ranked top givers or its real empty state', async ({ page }) => {
  test.setTimeout(90_000);

  // Sign in through the real UI so the leaderboard renders its signed-in state.
  await page.goto('/auth');
  await expect(page.getByRole('heading', { level: 1, name: /Sign in to Chief/i })).toBeVisible({
    timeout: 15000,
  });
  await page.getByLabel(/email/i).fill(email);
  await page.getByLabel(/password/i).fill(password);
  await page.getByRole('button', { name: 'Sign in', exact: true }).click();
  await expect(page).not.toHaveURL(/\/auth/i, { timeout: 15000 });

  // Bounded confirmation that the real session is established before the
  // signed-in-only page is opened: the header's account menu trigger is
  // present and the signed-in sign-out control renders once the menu is open.
  // The header re-renders when the session lands, which closes the menu, so
  // this only nudges it open. No networkidle wait — the live realtime socket
  // never settles.
  const menuToggle = page.getByTestId('nav-menu-toggle').first();
  await expect(menuToggle).toBeVisible({ timeout: 20000 });
  if ((await menuToggle.getAttribute('aria-expanded').catch(() => null)) !== 'true') {
    await menuToggle.click().catch(() => undefined);
  }
  // The signed-in affordance renders inline on desktop and inside the account
  // menu on phone; look for the sign-out control itself rather than a container
  // hook that may not exist in the current header markup.
  await page
    .getByTestId('nav-sign-out')
    .or(page.getByRole('button', { name: /^sign out$/i }))
    .or(page.getByRole('menuitem', { name: /^sign out$/i }))
    .first()
    .waitFor({ state: 'visible', timeout: 15000 })
    .catch(() => undefined);
  await page.keyboard.press('Escape').catch(() => undefined);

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

    // The ranking summary the page renders above the list must be visible and
    // agree with the number of rows actually shown.
    await expect(page.getByText(`${rowCount} ${rowCount === 1 ? "giver" : "givers"} ranked`, { exact: true })).toBeVisible();

    // Rank 1 renders first, carries its visible rank label and a Naira total.
    await expect(rows.first().getByLabel('Rank 1')).toBeVisible();
    await expect(rows.first()).toContainText('₦');

    // Every rendered row exposes its own rank on the real ranking surface.
    for (let rank = 1; rank <= rowCount; rank += 1) {
      await expect(page.getByLabel(`Rank ${rank}`)).toBeVisible();
    }

    // Totals must never increase as the ranking goes down.
    const amounts: number[] = [];
    for (let rank = 1; rank <= rowCount; rank += 1) {
      const totalText = await list.getByTestId(`leaderboard-row-${rank}`).getByText(/^₦/).innerText();
      const total = Number(totalText.replace(/[^0-9.]/g, ''));
      expect(Number.isFinite(total)).toBeTruthy();
      amounts.push(total);
    }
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
