import { test, expect } from "@playwright/test";
async function krossRevealHeaderControls(page: any) {
  const toggle = page.getByTestId("nav-menu-toggle");
  await expect(toggle).toBeVisible();
  if (await toggle.getAttribute("aria-expanded") !== "true") await toggle.click();
  await expect(toggle).toHaveAttribute("aria-expanded", "true");
}


test.describe("Module 2 — session in navigation @affected", () => {
  test("signing in shows Sign out in the nav, signing out restores Sign in @affected", async ({ page }) => {
    const email = process.env.E2E_USER_EMAIL;
    const password = process.env.E2E_USER_PASSWORD;
    if (!email || !password) {
      test.info().annotations.push({
        type: "setup-required",
        description: "Disposable account credentials (E2E_USER_EMAIL / E2E_USER_PASSWORD) are not configured.",
      });
    }
    test.skip(!email || !password, "Disposable test account credentials are not configured.");

    await page.goto("/auth");

    await page.getByLabel("Email", { exact: true }).fill(email!);
    await page.getByLabel("Password", { exact: true }).fill(password!);
    await page.getByRole("button", { name: "Sign in", exact: true }).click();

    await expect(page).toHaveURL(/\/(?:[?#].*)?$/);
    const nav = page.getByRole("navigation", { name: "Main" });
    const signOut = page.getByTestId("nav-sign-out");
    await krossRevealInMenu(page, signOut);
    await expect(signOut).toBeVisible({ timeout: 15_000 });

    // Session persists across reload.
    await page.reload();

    await krossRevealInMenu(page, page.getByTestId("nav-sign-out"));
    await expect(page.getByTestId("nav-sign-out")).toBeVisible({ timeout: 15_000 });

    await page.getByTestId("nav-sign-out").click();
    await expect(page.getByTestId("nav-sign-out")).toHaveCount(0);
    await expect(page).toHaveURL(/\/(?:[?#].*)?$/);
    await krossRevealInMenu(page, nav.getByRole("link", { name: "Sign in" }));
    await expect(nav.getByRole("link", { name: "Sign in" })).toBeVisible({ timeout: 15_000 });
  });
});

// Added by KrossBuild: the app keeps its top-bar links inside a menu, so open it
// when a link is not already visible.
async function krossRevealInMenu(page: any, target: any) {
  if (await target.isVisible()) return;
  const toggle = page.getByTestId("nav-menu-toggle");
  await expect(toggle).toBeVisible();
  if (await toggle.getAttribute("aria-expanded") !== "true") await toggle.click();
  await expect(target).toBeVisible();
}
