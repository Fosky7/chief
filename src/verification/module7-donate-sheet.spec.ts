import { test, expect } from "@playwright/test";
async function krossRevealHeaderControls(page: any) {
  const toggle = page.getByTestId("nav-menu-toggle");
  await expect(toggle).toBeVisible();
  if (await toggle.getAttribute("aria-expanded") !== "true") await toggle.click();
  await expect(toggle).toHaveAttribute("aria-expanded", "true");
}


test.describe("Module 7 — Choose an amount donation sheet @affected", () => {
  test("Donate on a discover card opens the sheet with presets, Pay remaining and custom amount @affected", async ({ page }) => {
    await page.goto("/discover");

    await expect(page.getByRole("heading", { level: 1, name: "Discover bills" })).toBeVisible();
    const card = page.getByTestId("swipe-card").first();
    await expect(card).toBeVisible();
    await expect(card.getByTestId("raised-amount")).toContainText("₦");
    await card.getByRole("button", { name: "Donate", exact: true }).click();

    const dialog = page.getByRole("dialog", { name: "Choose an amount" });
    await expect(dialog).toBeVisible();
    await expect(dialog.getByRole("button", { name: "₦1,000", exact: true })).toBeVisible();
    await expect(dialog.getByRole("button", { name: "₦5,000", exact: true })).toBeVisible();
    await expect(dialog.getByRole("button", { name: "₦10,000", exact: true })).toBeVisible();
    await expect(dialog.getByRole("button", { name: "Pay remaining", exact: true })).toBeVisible();

    const pay = dialog.getByRole("button", { name: "Donate with Paystack" });
    await expect(pay).toBeDisabled();

    await dialog.getByRole("button", { name: "₦5,000", exact: true }).click();
    await expect(dialog.getByTestId("donate-total")).toHaveText("₦5,000");

    await dialog.getByLabel("Custom amount").fill("2500");
    await expect(dialog.getByTestId("donate-total")).toHaveText("₦2,500");
    await expect(pay).toBeEnabled();

    await dialog.getByLabel("Custom amount").fill("50");
    await expect(dialog.getByRole("alert")).toContainText("Minimum donation");
    await expect(pay).toBeDisabled();

    await dialog.getByRole("button", { name: "Close" }).click();
    await expect(dialog).toHaveCount(0);
  });

  test("bill detail page renders a heading without crashing @affected", async ({ page }) => {
    const errors: string[] = [];
    page.on("pageerror", (e) => errors.push(e.message));
    await page.goto("/bills/1");

    await expect(page.getByRole("heading", { level: 1 }).first()).toBeVisible({ timeout: 15000 });
    expect(errors).toEqual([]);
  });

  test("home Discover link shows a bill card with a Donate button @affected", async ({ page }) => {
    await page.goto("/");


    await krossRevealHeaderControls(page);
    await page.getByRole("navigation", { name: "Main" }).getByRole("link", { name: "Discover" }).first().click();
    await expect(page).toHaveURL(/\/discover/);
    await expect(page.getByRole("heading", { level: 1, name: "Discover bills" })).toBeVisible();
    await expect(
      page.getByTestId("swipe-card").first().getByRole("button", { name: "Donate", exact: true }),
    ).toBeVisible();
  });
});


for (const viewport of [{ width: 390, height: 844 }, { width: 1280, height: 1800 }]) {
  test(`donation popup remains clickable above the footer at ${viewport.width}px @affected`, async ({ page }) => {
    await page.setViewportSize(viewport);
    await page.goto("/discover");
    await expect(page.getByRole("heading", { name: "Discover bills", exact: true })).toBeVisible();
    const card = page.getByTestId("swipe-card").first();
    await expect(card).toBeVisible();
    await card.getByRole("button", { name: "Donate", exact: true }).click();
    const dialog = page.getByRole("dialog", { name: "Choose an amount", exact: true });
    await expect(dialog).toBeVisible();
    const pay = dialog.getByRole("button", { name: "Donate with Paystack", exact: true });
    await expect(pay).toBeDisabled();
    for (const amount of ["₦1,000", "₦5,000", "₦10,000"]) {
      await dialog.getByRole("button", { name: amount, exact: true }).click();
      await expect(dialog.getByTestId("donate-total")).toHaveText(amount);
    }
    await dialog.getByRole("button", { name: "Pay remaining", exact: true }).click();
    await expect(pay).toBeEnabled();
    await dialog.getByLabel("Custom amount", { exact: true }).fill("2500");
    await expect(dialog.getByTestId("donate-total")).toHaveText("₦2,500");
    await expect(pay).toBeEnabled();
    await dialog.getByLabel("Custom amount", { exact: true }).fill("50");
    await expect(dialog.getByRole("alert")).toContainText("Minimum donation");
    await expect(pay).toBeDisabled();
    await dialog.getByRole("button", { name: "Close", exact: true }).click();
    await expect(dialog).toHaveCount(0);
  });
}
