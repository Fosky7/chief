import { test, expect, type Page } from "@playwright/test";

const email = process.env.E2E_USER_EMAIL;
const password = process.env.E2E_USER_PASSWORD;

/**
 * Signs in through the real form when the runner supplied a disposable
 * account, so the ranking is verified in the state the page actually serves it
 * (signed-in members only). Without credentials it returns false and the
 * honest signed-out surface is verified instead of a ranking the page never
 * renders for a visitor.
 */
async function signIn(page: Page): Promise<boolean> {
  if (!email || !password) return false;
  await page.goto("/auth");
  await page.getByLabel(/email/i).fill(email);
  await page.getByLabel(/password/i).fill(password);
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await expect(page).not.toHaveURL(/\/auth/i, { timeout: 20_000 });
  return true;
}

test.describe("@affected leaderboard", () => {
  test("leaderboard page shows the ranked top givers or its real empty state", async ({ page }) => {
    test.setTimeout(90_000);
    const signedIn = await signIn(page);

    await page.goto("/leaderboard");

    await expect(page.getByRole("heading", { level: 1, name: "Leaderboard" })).toBeVisible();
    await expect(
      page.getByText("The top 100 givers, ranked by the total amount they have donated to bills on Chief."),
    ).toBeVisible();

    // The sign-in check must settle before the rendered outcome is read.
    await expect(page.getByTestId("leaderboard-auth-loading")).toHaveCount(0, { timeout: 20_000 });

    if (!signedIn) {
      // Signed out: the page offers sign-in, never a ranking, an empty state or
      // a failure state pretending to be the ranking.
      await expect(page.getByTestId("leaderboard-signin-prompt")).toBeVisible();
      await expect(page.getByTestId("leaderboard-list")).toHaveCount(0);
      await expect(page.getByTestId("leaderboard-empty")).toHaveCount(0);
      await expect(page.getByTestId("leaderboard-error")).toHaveCount(0);
      return;
    }

    // Signed in: no prompt, no fabricated/fallback state, and the live read
    // must finish.
    await expect(page.getByTestId("leaderboard-signin-prompt")).toHaveCount(0);
    await expect(page.getByTestId("leaderboard-loading")).toHaveCount(0, { timeout: 20_000 });
    await expect(page.getByTestId("leaderboard-error")).toHaveCount(0);
    await expect(page.locator("body")).not.toContainText("temporarily unavailable");

    const list = page.getByTestId("leaderboard-list");

    if ((await list.count()) > 0) {
      const rows = list.getByRole("listitem");
      await expect(rows.first()).toBeVisible();

      const rowCount = await rows.count();
      expect(rowCount).toBeGreaterThan(0);
      expect(rowCount).toBeLessThanOrEqual(100);

      // Rank 1 is rendered first and carries its rank label and a Naira total.
      await expect(rows.first().getByLabel("Rank 1")).toBeVisible();
      await expect(rows.first()).toContainText("₦");

      // Every rendered row exposes its own rank on the real ranking surface.
      for (let rank = 1; rank <= rowCount; rank += 1) {
        await expect(page.getByLabel(`Rank ${rank}`)).toBeVisible();
      }

      // Totals must never increase as the ranking goes down.
      const amounts = await rows.evaluateAll((items) =>
        items.map((item) => {
          const totalText = item.querySelector(".leaderboard-total")?.textContent ?? "";
          return Number(totalText.replace(/[^0-9.]/g, "")) || 0;
        }),
      );
      expect(amounts.length).toBe(rowCount);

      for (let index = 1; index < amounts.length; index += 1) {
        expect(amounts[index]).toBeLessThanOrEqual(amounts[index - 1]);
      }
    } else {
      // Fresh backend: the honest empty state must be visible instead of rows.
      await expect(page.getByTestId("leaderboard-empty")).toBeVisible();
      await expect(page.getByText("No givers yet")).toBeVisible();
      await expect(page.getByRole("listitem")).toHaveCount(0);
    }
  });

  test("leaderboard page declares its own sharing details @affected", async ({ page }) => {
    await page.goto("/leaderboard");

    await expect(page.getByRole("heading", { level: 1, name: "Leaderboard" })).toBeVisible();

    // The leaderboard must not reuse the home page's title or description.
    await expect(page).toHaveTitle("Top givers leaderboard — Chief");
    await expect(page.locator('meta[name="description"]').first()).toHaveAttribute(
      "content",
      /top 100 givers/,
    );
    await expect(page.locator('meta[property="og:title"]').first()).toHaveAttribute(
      "content",
      "Top givers leaderboard — Chief",
    );
    await expect(page.locator('meta[property="og:description"]').first()).toHaveAttribute(
      "content",
      /top 100 givers/,
    );
    await expect(page.locator('meta[property="og:type"]').first()).toHaveAttribute("content", "website");
    await expect(page.locator('meta[name="twitter:card"]').first()).toHaveAttribute(
      "content",
      "summary_large_image",
    );
  });

  test("leaderboard page survives refresh, back and forward navigation", async ({ page }) => {
    await page.goto("/");
    await expect(page.getByRole("heading", { level: 1, name: "Pay a bill with a swipe" })).toBeVisible();

    await page.goto("/leaderboard");
    await expect(page.getByRole("heading", { level: 1, name: "Leaderboard" })).toBeVisible();

    await page.reload();
    await expect(page.getByRole("heading", { level: 1, name: "Leaderboard" })).toBeVisible();

    await page.goBack();
    await expect(page.getByRole("heading", { level: 1, name: "Pay a bill with a swipe" })).toBeVisible();

    await page.goForward();
    await expect(page.getByRole("heading", { level: 1, name: "Leaderboard" })).toBeVisible();
  });
});
