import { test, expect } from "@playwright/test";
async function krossRevealHeaderControls(page: any) {
  const toggle = page.getByTestId("nav-menu-toggle");
  await expect(toggle).toBeVisible();
  if (await toggle.getAttribute("aria-expanded") !== "true") await toggle.click();
  await expect(toggle).toHaveAttribute("aria-expanded", "true");
}


test.describe("Module 1 — welcome page & navigation @affected", () => {
  test("hero heading shows the tagline @affected", async ({ page }) => {
    await page.goto("/");

    await expect(page.getByRole("heading", { level: 1, name: "Pay a bill with a swipe" })).toBeVisible();
  });

  test("Start swiping opens Discover bills @affected", async ({ page }) => {
    await page.goto("/");

    await page.getByRole("link", { name: "Start swiping" }).click();
    await expect(page.getByRole("heading", { name: "Discover bills" })).toBeVisible();
  });

  test("Submit a bill opens the bill form @affected", async ({ page }) => {
    await page.goto("/");

    await page.getByTestId("home-submit-bill-link").click();
    await expect(page).toHaveURL(/\/bills\/new(?:[?#].*)?$/);
    await expect(page.getByRole("heading", { name: "Submit a bill", exact: true })).toBeVisible();
  });

  test("nav bar shows Discover, Dashboard and Sign in @affected", async ({ page }) => {
    await page.goto("/");

    const nav = page.getByRole("navigation", { name: "Main" });
    await krossRevealInMenu(page, nav.getByRole("link", { name: "Discover" }));
    await expect(nav.getByRole("link", { name: "Discover" })).toBeVisible();
    await krossRevealInMenu(page, nav.getByRole("link", { name: "Dashboard" }));
    await expect(nav.getByRole("link", { name: "Dashboard" })).toBeVisible();
    await krossRevealInMenu(page, nav.getByRole("link", { name: "Sign in" }));
    await expect(nav.getByRole("link", { name: "Sign in" })).toBeVisible();
  });

  test("stats show ₦1,000,000 @affected", async ({ page }) => {
    await page.goto("/");

    const stats = page.getByRole("region", { name: "Sample stats", exact: true });
    await expect(stats.getByText("₦1,000,000", { exact: true })).toBeVisible();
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
