import { test, expect, type Page } from "@playwright/test";

/**
 * Module 9 — home entry links.
 *
 * Flow A: "Discover bills" on / opens the real /discover page.
 * Flow B: "Dashboard" on / opens the real /dashboard page.
 *
 * Both are navigation flows, so each one also exercises back, forward and a
 * hard reload. Assertions use each destination's real, visible landmark (the
 * discover page's "Discover bills" heading inside <main>, the dashboard's
 * heading or its "No bills yet" empty state) rather than assuming seeded rows
 * or copy that the page does not render.
 */

const isHome = (url: URL) => url.pathname === "/";
const isDiscover = (url: URL) => url.pathname === "/discover";
const isDashboard = (url: URL) => url.pathname === "/dashboard";

/**
 * Real /discover landmark: the page body always renders its "Discover bills"
 * heading inside <main>. Card state (loading / empty / populated) is not
 * asserted here, so this holds on an empty backend too.
 */
const discoverLandmark = (page: Page) => page.locator("main").getByText(/discover bills/i).first();

/**
 * Real /dashboard landmark: the page renders its "Your dashboard" heading for
 * every visitor; a signed-in account with no bills additionally shows the
 * "No bills yet" empty state.
 */
const dashboardLandmark = (page: Page) =>
  page
    .getByRole("heading", { name: /dashboard/i })
    .first()
    .or(page.getByText(/no bills yet/i).first());

test.describe("home entry links", () => {
  test("removed CTA blurb and duplicate sign-in links are absent on / @affected", async ({ page }) => {
    await page.goto("/");
    await expect(page).toHaveURL(isHome);

    // The old "Have a bill that needs paying?" blurb is gone entirely.
    await expect(page.getByText("Have a bill that needs paying?")).toHaveCount(0);
    await expect(page.getByTestId("home-post-bill-link")).toHaveCount(0);
    await expect(page.getByRole("link", { name: "Post a bill", exact: true })).toHaveCount(0);

    // ...along with the "Already have an account?" duplicate link row.
    await expect(page.getByText(/Already have an account\?/)).toHaveCount(0);
    await expect(page.getByRole("link", { name: "Sign in", exact: true })).toHaveCount(0);
    await expect(page.getByRole("link", { name: "Donor sign-in", exact: true })).toHaveCount(0);
    await expect(page.getByTestId("home-dashboard-link")).toHaveCount(0);
    await expect(page.getByRole("link", { name: "Go to your home", exact: true })).toHaveCount(0);

    // The remaining home entry points are still the canonical ones.
    await expect(page.getByTestId("home-discover-bills-link")).toBeVisible();
    await expect(page.getByTestId("home-dashboard-entry-link")).toBeVisible();
    await expect(page.getByRole("heading", { level: 1, name: "Pay a bill with a swipe" })).toBeVisible();
  });

  test("home \"Discover bills\" link opens /discover and survives back, forward and reload @affected", async ({
    page,
  }) => {
    await page.goto("/");

    const discoverLink = page.getByTestId("home-discover-bills-link");
    await expect(discoverLink).toBeVisible();
    await expect(discoverLink).toContainText("Discover bills");

    await discoverLink.click();
    await expect(page).toHaveURL(isDiscover);

    // The discover page really rendered: its "Discover bills" heading is shown
    // in <main>. This holds whether the backend returns cards or none at all.
    await expect(discoverLandmark(page)).toBeVisible({ timeout: 20_000 });

    await page.goBack();
    await expect(page).toHaveURL(isHome);
    await expect(page.getByTestId("home-discover-bills-link")).toBeVisible();

    await page.goForward();
    await expect(page).toHaveURL(isDiscover);

    await page.reload();
    await expect(page).toHaveURL(isDiscover);
    await expect(discoverLandmark(page)).toBeVisible({ timeout: 20_000 });
  });

  test("home \"Dashboard\" link opens /dashboard and survives back, forward and reload @affected", async ({
    page,
  }) => {
    await page.goto("/");

    const dashboardLink = page.getByTestId("home-dashboard-entry-link");
    await expect(dashboardLink).toBeVisible();
    await expect(dashboardLink).toContainText("Dashboard");

    await dashboardLink.click();
    await expect(page).toHaveURL(isDashboard);

    // The dashboard renders for a signed-out visitor as well as for an account
    // with no bills: accept either its heading landmark or the "No bills yet"
    // empty state, whichever the connected backend really produces.
    await expect(dashboardLandmark(page)).toBeVisible({ timeout: 20_000 });

    await page.goBack();
    await expect(page).toHaveURL(isHome);
    await expect(page.getByTestId("home-dashboard-entry-link")).toBeVisible();

    await page.goForward();
    await expect(page).toHaveURL(isDashboard);

    await page.reload();
    await expect(page).toHaveURL(isDashboard);
    await expect(dashboardLandmark(page)).toBeVisible({ timeout: 20_000 });
  });
});
