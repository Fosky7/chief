import { test, expect } from "@playwright/test";

/**
 * Bounded page reveal. `networkidle` is never awaited — it can hang on
 * streaming requests and long-lived sockets and stall the whole suite.
 */
async function krossReveal(page: any) {
  await page.waitForLoadState("domcontentloaded").catch(() => undefined);
}

test.describe("home page: 'Build this plan?' line removed", () => {
  test("the served home page source no longer contains the removed line @affected", async ({ request }) => {
    const response = await request.get("/");
    expect(response.ok()).toBeTruthy();
    const html = await response.text();
    expect(html).not.toContain("Build this plan?");
  });

  test("the line is gone, the heading and navigation still work on mobile and desktop @affected", async ({
    page,
  }) => {
    for (const viewport of [
      { width: 390, height: 844 },
      { width: 1280, height: 800 },
    ]) {
      await page.setViewportSize(viewport);
      await page.goto("/");
      await krossReveal(page);

      // The removed copy must not appear anywhere on the page...
      await expect(page.getByText("Build this plan?", { exact: true })).toHaveCount(0);
      await expect(page.locator("body")).not.toContainText("Build this plan?");

      // ...and the heading it sat under is still rendered.
      const heading = page.getByRole("heading", { level: 1 });
      await expect(heading).toBeVisible();
      await expect(heading).toContainText("Pay a bill with a");

      // No collapsed/empty leftover block sits between the heading and the
      // intro paragraph: the paragraph stays directly under the heading.
      const leftover = page.locator("p", { hasText: /^\s*$/ });
      await expect(leftover).toHaveCount(0);

      // Navigation proof that the surrounding page is untouched.
      await page.getByTestId("home-dashboard-entry-link").click();
      await expect(page).toHaveURL(/\/dashboard\/?(?:[?#].*)?$/);
      await expect(page.getByRole("heading", { name: "Your dashboard" })).toBeVisible();

      await page.goBack();
      await expect(page.getByText("Build this plan?", { exact: true })).toHaveCount(0);
      await expect(page.getByRole("heading", { level: 1 })).toContainText("Pay a bill with a");

      await page.getByTestId("brand-link").click();
      await expect(page).toHaveURL(/\/(?:[?#].*)?$/);
      await expect(page.getByText("Build this plan?", { exact: true })).toHaveCount(0);

      // The /home alias resolves to the same page, still without the line.
      await page.goto("/home");
      await krossReveal(page);
      await expect(page.getByText("Build this plan?", { exact: true })).toHaveCount(0);
      await expect(page.getByRole("heading", { level: 1 })).toContainText("Pay a bill with a");
    }
  });
});

test.describe("home page: 'Want the short version?' blurb removed", () => {
  test("blurb and its two links are gone while the rest of the CTA remains @affected", async ({ page }) => {
    await page.goto("/");
    await krossReveal(page);
    await expect(page.getByRole("heading", { level: 1 })).toBeVisible();

    await expect(page.getByText("Want the short version?")).toHaveCount(0);
    await expect(page.getByText("Visit the home overview")).toHaveCount(0);
    await expect(page.getByText("See a missing page")).toHaveCount(0);
    await expect(page.getByTestId("home-cta-home-link")).toHaveCount(0);
    await expect(page.getByTestId("home-cta-not-found-link")).toHaveCount(0);
    await expect(page.getByText("Build this plan?", { exact: true })).toHaveCount(0);

    // Neighbouring CTA content is preserved.
    await expect(page.getByText("Someone's bill could be paid today")).toBeVisible();
    await expect(page.getByTestId("home-cta-start-helping")).toBeVisible();
    await expect(page.getByTestId("home-cta-start-helping")).toHaveAttribute("href", "/discover");
    await expect(page.getByTestId("home-admin-link")).toBeVisible();
    await expect(page.getByRole("link", { name: "Sign in to your account" })).toBeVisible();
    // Home navigation remains available in the shared navigation, not the removed CTA.
    const homeLink = page.getByTestId("brand-link");
    await expect(homeLink).toBeVisible();
    await expect(homeLink).toHaveAccessibleName("Chief home");
    await expect(homeLink).toHaveAttribute("href", "/");
  });
});
