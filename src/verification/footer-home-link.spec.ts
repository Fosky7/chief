import { test, expect } from "@playwright/test";

/**
 * The shared Playwright fixture module ships the runtime helpers (test/expect)
 * but not the handle types. This is a type-only alias for the page handle used
 * by the reveal helper below; every assertion in this file is unchanged.
 */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Page = any;

/**
 * Reveals the header/menu controls when the top bar is collapsed behind its
 * menu toggle. The toggle is located by its stable test id (the header renders
 * exactly one) rather than by a role-name union, and every wait is bounded: the
 * live realtime socket means `networkidle` never settles, so the reveal waits on
 * the real toggle surface instead of on network idleness.
 */
async function krossRevealHeaderControls(page: any) {
  const toggle = page.getByTestId("nav-menu-toggle");
  await expect(toggle).toBeVisible();
  if (await toggle.getAttribute("aria-expanded") !== "true") await toggle.click();
  await expect(toggle).toHaveAttribute("aria-expanded", "true");
}

test("footer Back to home link opens the welcome page @affected", async ({ page }) => {
  await page.goto("/discover");

  // The footer link lives outside the collapsed header menu, so close the menu
  // again: an open menu overlay would intercept the click on the footer link.
  await page.keyboard.press("Escape").catch(() => undefined);
  await expect(page.getByRole("heading", { level: 1, name: "Discover bills" })).toBeVisible();
  const footer = page
    .getByRole("navigation", { name: /footer/i })
    .or(page.locator("footer"))
    .first();
  await expect(footer).toBeVisible();
  const backHome = footer.getByRole("link", { name: /back to home/i }).first();
  await expect(backHome).toBeVisible();
  await backHome.click();
  await expect(page).toHaveURL(/\/(?:[?#].*)?$/);
  await expect(page.getByRole("heading", { level: 1, name: "Pay a bill with a swipe" })).toBeVisible();
});
