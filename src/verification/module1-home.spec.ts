import { test, expect } from "@playwright/test";
async function krossRevealHeaderControls(page: any) {
  const toggle = page.getByTestId("nav-menu-toggle");
  await expect(toggle).toBeVisible();
  if (await toggle.getAttribute("aria-expanded") !== "true") await toggle.click();
  await expect(toggle).toHaveAttribute("aria-expanded", "true");
}


test.describe("Module 1 — welcome page & navigation", () => {
  test("hero heading shows the tagline @affected", async ({ page }) => {
    await page.goto("/");

    await expect(page.getByRole("heading", { level: 1, name: "Pay a bill with a swipe" })).toBeVisible();
  });

  test("Start swiping opens Discover bills @affected", async ({ page }) => {
    await page.goto("/");

    await page.getByRole("link", { name: "Start swiping" }).click();
    await expect(page).toHaveURL(/\/discover/);
    await expect(page.locator("main").getByText("Discover bills").first()).toBeVisible();
  });

  test("Submit a bill opens the bill form @affected", async ({ page }) => {
    await page.goto("/");

    await page.getByTestId("home-submit-bill-link").click();
    await expect(page).toHaveURL(/\/bills\/new(?:[?#].*)?$/);
    await expect(page.getByRole("heading", { name: "Submit a bill", exact: true })).toBeVisible();
  });

  test("navigation bar shows Discover, Dashboard and Sign in @affected", async ({ page }) => {
    await page.goto("/");

    const nav = page.getByRole("navigation", { name: "Main" });
    await krossRevealInMenu(page, nav.getByRole("link", { name: "Discover" }).first());
    await expect(nav.getByRole("link", { name: "Discover" }).first()).toBeVisible();
    await krossRevealInMenu(page, nav.getByRole("link", { name: "Dashboard" }).first());
    await expect(nav.getByRole("link", { name: "Dashboard" }).first()).toBeVisible();
    await krossRevealInMenu(page, nav.getByRole("link", { name: "Sign in" }).first());
    await expect(nav.getByRole("link", { name: "Sign in" }).first()).toBeVisible();
  });

  test("sample stats show a naira amount @affected", async ({ page }) => {
    await page.goto("/");

    const stats = page.getByRole("region", { name: "Sample stats", exact: true });
    await expect(stats.getByText("₦1,000,000")).toBeVisible();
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
