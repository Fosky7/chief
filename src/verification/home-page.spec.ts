import { test, expect } from "@playwright/test";

test.describe("Home page redesign @affected", () => {
  test("renders hero, stats and featured bills @affected", async ({ page }) => {
    await page.goto("/");
    await expect(page.getByRole("heading", { level: 1, name: "Pay a bill with a swipe" })).toBeVisible();
    await expect(page.getByText("₦1,000,000").first()).toBeVisible();
    await expect(page.getByRole("heading", { name: "How it works" })).toBeVisible();
    await expect(page.getByRole("heading", { name: "Bills people are paying today" })).toBeVisible();
    await expect(page.getByRole("link", { name: "Start swiping", exact: true })).toHaveCount(1);
  });

  test("Start swiping navigates to Discover @affected", async ({ page }) => {
    await page.goto("/");
    await page.getByRole("link", { name: "Start swiping", exact: true }).click();
    await expect(page).toHaveURL(/\/discover/);
    await expect(page.getByText("Discover bills").first()).toBeVisible();
  });

  test("removed CTA blurb and duplicate sign-in links are absent @affected", async ({ page }) => {
    await page.goto("/");

    // The old "Have a bill that needs paying?" blurb is gone entirely.
    await expect(page.getByText("Have a bill that needs paying?")).toHaveCount(0);
    await expect(page.getByTestId("home-post-bill-link")).toHaveCount(0);
    await expect(page.getByRole("link", { name: "Post a bill", exact: true })).toHaveCount(0);

    // ...along with the "Already have an account?" duplicate link row.
    await expect(page.getByText(/Already have an account\?/)).toHaveCount(0);
    await expect(page.getByRole("link", { name: "Donor sign-in", exact: true })).toHaveCount(0);
    await expect(page.getByTestId("home-dashboard-link")).toHaveCount(0);
    await expect(page.getByRole("link", { name: "Go to your home", exact: true })).toHaveCount(0);

    // The rest of the hero is unchanged.
    await expect(page.getByRole("heading", { level: 1, name: "Pay a bill with a swipe" })).toBeVisible();
    await expect(page.getByRole("link", { name: "Start swiping", exact: true })).toBeVisible();
    await expect(page.getByTestId("home-submit-bill-link")).toBeVisible();
    await expect(page.getByTestId("home-discover-bills-link")).toBeVisible();
  });
});
