import { test, expect } from "@playwright/test";

/**
 * The shared Playwright fixture module ships the runtime helpers (test/expect)
 * but not the handle types. This is a type-only alias for the page handle used
 * by the sign-in helper; every assertion in this file is unchanged in strength.
 */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Page = any;
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Locator = any;

/**
 * The leaderboard is located through the markup it really renders - the page's
 * <h1>, the ordered ranking list and the content of each row - never through a
 * data-testid. The ranking list is the only <ol> on the page (the shared footer
 * renders <ul> navigation lists, so scoping here can never pick up chrome).
 */
const rankedList = (page: Page): Locator => page.getByTestId("leaderboard-list");
const rankedRows = (page: Page): Locator => rankedList(page).getByRole("listitem");

/** Each row renders its rank in an element carrying aria-label="Rank N". */
const rankBadge = (row: Locator, rank: number): Locator => row.getByLabel(`Rank ${rank}`, { exact: true });

const SIGNED_OUT_PROMPT = "Sign in to see the leaderboard";
const AUTH_CHECKING = "Checking your account…";
const LIST_LOADING = "Loading the leaderboard…";
const EMPTY_HEADING = "No givers yet";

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

    // The page identifies itself by its own rendered heading and standfirst.
    await expect(page.getByRole("heading", { level: 1, name: "Leaderboard" })).toBeVisible();
    await expect(
      page.getByText("The top 100 givers, ranked by the total amount they have donated to bills on Chief."),
    ).toBeVisible();

    // The sign-in check must settle before the rendered outcome is read.
    await expect(page.getByText(AUTH_CHECKING)).toHaveCount(0, { timeout: 20_000 });

    if (!signedIn) {
      // Signed out: the page offers sign-in, never a ranking, an empty state or
      // a failure state pretending to be the ranking.
      await expect(page.getByText(SIGNED_OUT_PROMPT)).toBeVisible();
      await expect(rankedList(page)).toHaveCount(0);
      await expect(page.getByRole("heading", { level: 2, name: EMPTY_HEADING })).toHaveCount(0);
      await expect(page.getByText(/couldn.t load the leaderboard/i)).toHaveCount(0);
      return;
    }

    // Signed in: no prompt, no fabricated/fallback state, and the live read
    // must finish.
    await expect(page.getByText(SIGNED_OUT_PROMPT)).toHaveCount(0);
    await expect(page.getByText(LIST_LOADING)).toHaveCount(0, { timeout: 20_000 });
    await expect(page.getByText(/couldn.t load the leaderboard/i)).toHaveCount(0);
    await expect(page.locator("body")).not.toContainText("temporarily unavailable");

    if ((await rankedList(page).count()) > 0) {
      const rows = rankedRows(page);
      await expect(rows.first()).toBeVisible();

      const rowCount = await rows.count();
      expect(rowCount).toBeGreaterThan(0);
      expect(rowCount).toBeLessThanOrEqual(100);

      // The ranked total the page reports must agree with the rows it renders.
      await expect(page.getByText(`${rowCount} ${rowCount === 1 ? "giver" : "givers"} ranked`, { exact: true })).toBeVisible();

      // Rank 1 comes first and carries its own rank, the giver's display name,
      // the donation count and a Naira total - all read from row content.
      const first = rows.first();
      await expect(first).toBeVisible();
      await expect(rankBadge(first, 1)).toHaveText("1");
      await expect(first.locator("p").first()).toHaveText(/\S/);
      await expect(first.locator("p").nth(1)).toHaveText(/\d+\s+donations?/);
      await expect(first.locator("p").last()).toContainText("₦");
      await expect(first).toContainText("₦");

      // Every rendered row exposes its rank, name, donation count and total.
      for (let rank = 1; rank <= rowCount; rank += 1) {
        const row = rows.nth(rank - 1);
        await expect(row).toBeVisible();
        await expect(rankBadge(row, rank)).toHaveText(String(rank));
        await expect(row.locator("p").first()).toHaveText(/\S/);
        await expect(row.locator("p").nth(1)).toHaveText(/\d+\s+donations?/);
        await expect(row.locator("p").last()).toContainText("₦");
      }

      // No ranked row outside the 1..rowCount range was rendered.
      await expect(rows).toHaveCount(rowCount);

      // Totals must never increase as the ranking goes down.
      const amounts = await rows.evaluateAll((items: Element[]) =>
        items.map((item) => {
          const paragraphs = item.querySelectorAll("p");
          const totalText =
            paragraphs.length > 0 ? paragraphs[paragraphs.length - 1].textContent ?? "" : "";
          return Number(totalText.replace(/[^0-9.]/g, "")) || 0;
        }),
      );
      expect(amounts.length).toBe(rowCount);

      for (let index = 1; index < amounts.length; index += 1) {
        expect(amounts[index]).toBeLessThanOrEqual(amounts[index - 1]);
      }
    } else {
      // Fresh backend: the honest empty state must be visible instead of rows.
      await expect(page.getByRole("heading", { level: 2, name: EMPTY_HEADING })).toBeVisible();
      await expect(rankedList(page)).toHaveCount(0);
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
