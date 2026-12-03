import { test, expect, type Page } from "@playwright/test";

/**
 * /admin is admin-only (src/routes/admin.tsx + src/components/ProtectedRoute.tsx):
 *
 *   signed out        -> /auth?redirect=%2Fadmin, no review queue, no admin link
 *   signed in, member -> /dashboard (their normal dashboard)
 *   signed in, admin  -> the review queue with Approve / reject / payout actions
 *
 * The previous revision opened /admin anonymously and expected the queue to be
 * public. That assumption no longer holds, so it is asserted the other way
 * round here, plus a direct anonymous read of admin-only data.
 */

const ADMIN_EMAIL = process.env.E2E_ADMIN_EMAIL ?? "efosatrader@gmail.com";
const ADMIN_PASSWORD = process.env.E2E_ADMIN_PASSWORD ?? "";
const MEMBER_EMAIL = process.env.E2E_USER_EMAIL ?? "";
const MEMBER_PASSWORD = process.env.E2E_USER_PASSWORD ?? "";

const signOutControl = (page: Page) =>
  page
    .getByRole("button", { name: "Sign out" })
    .or(page.getByRole("link", { name: "Sign out" }))
    .first();

async function signIn(page: Page, email: string, password: string) {
  await page.goto("/auth");
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password").fill(password);
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  // The shared auth store has resolved once the signed-in chrome appears.
  await expect(signOutControl(page)).toBeVisible({ timeout: 20_000 });
}

test("signed-out visitor is sent to sign-in and sees no admin link @affected", async ({ page }) => {
  await page.goto("/admin");

  // Criteria 1 + 4: never the queue, always the single sign-in page, and the
  // originally requested URL is preserved so an admin returns to /admin.
  await expect(page).toHaveURL(/\/auth(\?|$)/, { timeout: 20_000 });
  expect(new URL(page.url()).searchParams.get("redirect")).toBe("/admin");
  await expect(page.getByLabel("Email")).toBeVisible();
  await expect(page.getByRole("heading", { name: "Bills awaiting review" })).toHaveCount(0);
  await expect(page.getByTestId("nav-admin")).toHaveCount(0);

  await page.getByTestId("nav-menu-toggle").click();
  await expect(page.getByTestId("nav-admin")).toHaveCount(0);
});

test("signed-in member is redirected from /admin to their dashboard @affected", async ({ page }) => {
  test.skip(
    !MEMBER_EMAIL || !MEMBER_PASSWORD,
    "E2E_USER_EMAIL / E2E_USER_PASSWORD disposable non-admin account not provided.",
  );

  await signIn(page, MEMBER_EMAIL, MEMBER_PASSWORD);
  await page.goto("/admin");

  // Criterion 2: a signed-in non-admin never sees the queue.
  await expect(page).toHaveURL(/\/dashboard/, { timeout: 20_000 });
  await expect(page.getByRole("heading", { name: "Bills awaiting review" })).toHaveCount(0);
  await expect(page.getByTestId("nav-admin")).toHaveCount(0);

  await page.getByTestId("nav-menu-toggle").click();
  await expect(page.getByTestId("nav-admin")).toHaveCount(0);
});

test("admin sees the review queue and can approve and pay out @affected", async ({ page }) => {
  test.skip(
    !ADMIN_PASSWORD,
    "E2E_ADMIN_PASSWORD for the promoted admin account is not configured.",
  );

  await signIn(page, ADMIN_EMAIL, ADMIN_PASSWORD);

  // Criterion 3 + 5: the admin reaches /admin and the review queue loads.
  await page.goto("/admin");
  await expect(page.getByRole("heading", { name: "Bills awaiting review" })).toBeVisible({
    timeout: 20_000,
  });
  await expect(page).toHaveURL(/\/admin/, { timeout: 20_000 });

  // The admin link is the one account that may see it (criterion 4).
  await page.getByTestId("nav-menu-toggle").click();
  await krossRevealInMenu(page, page.getByTestId("nav-admin"));
  await expect(page.getByTestId("nav-admin")).toBeVisible();
  await page.keyboard.press("Escape");

  const pending = page.locator('[data-testid="review-card"][data-status="pending"]').first();
  await expect(pending.getByRole("button", { name: "Approve" })).toBeVisible();
  await expect(pending.getByRole("button", { name: "Reject" })).toBeVisible();

  const pendingTitle = await pending.locator("h2").innerText();
  await pending.getByRole("button", { name: "Approve" }).click();
  const approvedCard = page.locator('[data-testid="review-card"]', { hasText: pendingTitle });
  await expect(approvedCard.getByText("Bill approved")).toBeVisible();

  const funded = page.locator('[data-testid="review-card"][data-status="funded"]').first();
  const fundedTitle = await funded.locator("h2").innerText();
  await funded.getByRole("button", { name: "Mark paid to biller" }).click();
  const paidCard = page.locator('[data-testid="review-card"]', { hasText: fundedTitle });
  await expect(paidCard.getByText("Paid out")).toBeVisible();
});

test("admin-only data is not readable without an admin session @database", async ({ request }) => {
  const url = process.env.VITE_SUPABASE_URL;
  const key = process.env.VITE_SUPABASE_PUBLISHABLE_KEY ?? process.env.VITE_SUPABASE_ANON_KEY;
  test.skip(!url || !key, "Supabase URL / publishable key are not exposed to the test runner.");

  // Criterion 6: RLS (not just hidden UI) must block anonymous reads. Either a
  // refusal status or an empty result set is acceptable; rows are not.
  const response = await request.get(`${url}/rest/v1/profiles?select=id,role`, {
    headers: { apikey: key as string, Authorization: `Bearer ${key}` },
  });

  if (response.status() < 400) {
    const rows = await response.json().catch(() => null);
    expect(Array.isArray(rows) ? rows.length : 0, "anonymous reads must not return profile rows").toBe(0);
  } else {
    expect(response.status()).toBeGreaterThanOrEqual(400);
  }
});

// Added by KrossBuild: the app keeps its top-bar links inside a menu, so open it
// when a link is not already visible.
async function krossRevealInMenu(page: any, target: any) {
  if (await target.isVisible().catch(() => false)) return;
  const toggle = page.locator('header button[aria-expanded="false"], [role="banner"] button[aria-expanded="false"]').first();
  if (await toggle.count().catch(() => 0)) {
    await toggle.click().catch(() => {});
    await target.waitFor({ state: "visible", timeout: 3000 }).catch(() => {});
  }
}
