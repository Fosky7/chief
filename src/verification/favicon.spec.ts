import { test, expect } from "@playwright/test";

test.describe("Chief document shell & favicon @affected", () => {
  test("document title uses Chief, not SwipePay @affected", async ({ page }) => {
    await page.goto("/");
    await expect(page).toHaveTitle(/Chief/);
    const title = await page.title();
    expect(title).not.toMatch(/Swi(p|f)ePay/i);
  });

  test("favicon link points to the chief cap SVG and it is served @affected", async ({ page }) => {
    await page.goto("/");
    const icon = page.locator('link[rel="icon"][href="/favicon.svg"]').first();
    await expect(icon).toHaveAttribute("type", "image/svg+xml");

    const res = await page.request.get("/favicon.svg");
    expect(res.ok()).toBeTruthy();
    const body = await res.text();
    expect(body).toContain("<svg");
    expect(body).toMatch(/<title(?:\s[^>]*)?>\s*Chief\s*<\/title>/i);
  });

  test("no legacy brand name anywhere in the rendered page @affected", async ({ page }) => {
    await page.goto("/");
    await expect(page.getByRole("link", { name: "Chief home" })).toBeVisible();
    const html = await page.content();
    expect(html).not.toMatch(/Swi(p|f)ePay/i);
  });
});
