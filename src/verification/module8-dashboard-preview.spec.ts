import { test, expect } from "@playwright/test";
async function krossRevealHeaderControls(page: any) {
  const toggle = page.getByTestId("nav-menu-toggle");
  await expect(toggle).toBeVisible();
  if (await toggle.getAttribute("aria-expanded") !== "true") await toggle.click();
  await expect(toggle).toHaveAttribute("aria-expanded", "true");
}


test.describe("Module 8 — dashboard preview @affected", () => {
  test("signed-out dashboard shows My bills statuses, My donations and ₦ totals @affected", async ({ page }) => {
    await page.goto("/");


    await krossRevealHeaderControls(page);
    await page.getByRole("navigation", { name: "Main" }).getByRole("link", { name: "Dashboard" }).first().click();
    await expect(page).toHaveURL(/\/dashboard/);
    await expect(page.getByTestId("dashboard-signed-out")).toBeVisible();
    await expect(page.getByRole("heading", { name: "My bills" })).toBeVisible();
    await expect(page.getByRole("heading", { name: "My donations" })).toBeVisible();
    await expect(page.getByTestId("bill-status").filter({ hasText: "Pending review" }).first()).toBeVisible();
    await expect(page.getByTestId("bill-status").filter({ hasText: "Approved" }).first()).toBeVisible();
    await expect(page.getByText("Total given")).toBeVisible();
    await expect(page.getByText("Total raised")).toBeVisible();
    await expect(page.getByTestId("total-given")).toContainText("₦");
    await expect(page.getByTestId("total-raised")).toContainText("₦");
    await expect(page.getByTestId("donation-amount").first()).toContainText("₦");

    await page.getByTestId("my-bill-link").first().click();
    await expect(page).toHaveURL(/\/bills\//);
    await expect(page.getByText("Story").first()).toBeVisible();
  });
});
