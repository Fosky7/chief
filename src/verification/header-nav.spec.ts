import { test, expect } from "@playwright/test";
async function krossRevealHeaderControls(page: any) {
  const toggle = page.getByTestId("nav-menu-toggle");
  await expect(toggle).toBeVisible();
  if (await toggle.getAttribute("aria-expanded") !== "true") await toggle.click();
  await expect(toggle).toHaveAttribute("aria-expanded", "true");
}


test.describe("Redesigned header @affected", () => {
  test("header stays visible after scrolling on /discover and Discover is current", async ({ page }) => {
    await page.goto("/discover");

    await expect(page.getByRole("heading", { level: 1, name: "Discover bills" })).toBeVisible();
    const nav = page.getByRole("navigation", { name: "Main" });
    const discover = nav.getByRole("link", { name: "Discover" });
    await krossRevealInMenu(page, discover);
    await expect(discover).toHaveAttribute("aria-current", "page");
    await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
    await expect(discover).toBeInViewport();
  });

  test("New bill button opens /bills/new and signed-out header shows Sign in", async ({ page }) => {
    await page.goto("/");

    const nav = page.getByRole("navigation", { name: "Main" });
    await krossRevealInMenu(page, nav.getByRole("link", { name: "Sign in" }));
    await expect(nav.getByRole("link", { name: "Sign in" })).toBeVisible();
    await nav.getByRole("link", { name: "New bill" }).click();
    await expect(page).toHaveURL(/\/bills\/new(?:[?#].*)?$/);
  });

  test("signed-in user menu shows Dashboard and Sign out; non-admin has no Admin link", async ({ page }) => {
    const email = process.env.E2E_USER_EMAIL;
    const password = process.env.E2E_USER_PASSWORD;
    if (!email || !password) {
      test.info().annotations.push({ type: "setup-required", description: "E2E_USER_EMAIL/E2E_USER_PASSWORD not supplied" });
      test.skip(true, "Disposable test account not supplied");
      return;
    }
    await page.goto("/auth");

    await page.getByLabel("Email", { exact: true }).fill(email);
    await page.getByLabel("Password", { exact: true }).fill(password);
    await page.getByRole("button", { name: "Sign in", exact: true }).click();
    await expect(page).toHaveURL(/\/(?:[?#].*)?$/);

    await page.goto("/dashboard");

    const nav = page.getByRole("navigation", { name: "Main" });
    const menuButton = nav.getByRole("button", { name: "Account menu" });
    await expect(menuButton).toBeVisible();
    await expect(nav.getByRole("link", { name: "Admin" })).toHaveCount(0);

    const menu = page.getByTestId("user-menu");
    await krossRevealInMenu(page, menu);
    await expect(menu.getByRole("link", { name: "Dashboard" })).toBeVisible();
    await menu.getByRole("button", { name: "Sign out" }).click();
    await expect(page.getByTestId("nav-sign-out")).toHaveCount(0);
    await expect(page).toHaveURL(/\/(?:[?#].*)?$/);
    await krossRevealInMenu(page, nav.getByRole("link", { name: "Sign in" }));
    await expect(nav.getByRole("link", { name: "Sign in" })).toBeVisible();
    await expect(nav.getByRole("button", { name: "Account menu" })).toHaveCount(0);
  });

  test("admin account sees Admin link in header", async ({ page }) => {
    const email = process.env.E2E_ADMIN_EMAIL;
    const password = process.env.E2E_ADMIN_PASSWORD;
    if (!email || !password) {
      test.info().annotations.push({ type: "setup-required", description: "E2E_ADMIN_EMAIL/E2E_ADMIN_PASSWORD for a disposable admin are not supplied" });
      test.skip(true, "Disposable admin account not supplied");
      return;
    }

    await page.goto("/auth");

    await page.getByLabel("Email", { exact: true }).fill(email);
    await page.getByLabel("Password", { exact: true }).fill(password);
    await page.getByRole("button", { name: "Sign in", exact: true }).click();
    await expect(page).toHaveURL(/\/(?:[?#].*)?$/);

    await page.goto("/dashboard");

    const nav = page.getByRole("navigation", { name: "Main" });
    await expect(nav.getByRole("button", { name: "Account menu" })).toBeVisible();
    const adminLink = nav.getByRole("link", { name: "Admin" });
    await krossRevealInMenu(page, adminLink);
    await expect(adminLink).toBeVisible({ timeout: 15000 });
    await adminLink.click();
    await expect(page).toHaveURL(/\/admin(?:[?#].*)?$/);
  });
});

// Added by KrossBuild: the app keeps its top-bar links inside a menu, so open it
// when a link is not already visible.
async function krossRevealInMenu(page: any, target: any) {
  if (await target.isVisible()) return;
  const toggle = page.getByTestId("nav-menu-toggle");
  await expect(toggle).toBeVisible();
  if (await toggle.getAttribute("aria-expanded") !== "true") await toggle.click();
  await expect(target).toBeVisible({ timeout: 15_000 });
}
