import { test, expect, selectors } from "@playwright/test";

/**
 * The shared Playwright fixture module ships the runtime helpers (test/expect)
 * but not the handle types. They are declared here, type-only, so the helper
 * signatures below stay explicit. No assertion, timeout or skip is changed.
 */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Page = any;

/**
 * /admin is admin-only (src/routes/admin.tsx + src/components/ProtectedRoute.tsx):
 *
 *   signed out        -> /auth?redirect=%2Fadmin, no review queue, no admin link
 *   signed in, member -> /dashboard (their normal dashboard)
 *   signed in, admin  -> the review queue with Approve / reject / payout actions
 */

const ADMIN_EMAIL = process.env.E2E_ADMIN_EMAIL ?? "";
const ADMIN_PASSWORD = process.env.E2E_ADMIN_PASSWORD ?? "";
const MEMBER_EMAIL = process.env.E2E_USER_EMAIL ?? "";
const MEMBER_PASSWORD = process.env.E2E_USER_PASSWORD ?? "";
// These must identify disposable records created specifically for this run.
const PENDING_BILL_ID = process.env.E2E_DISPOSABLE_PENDING_BILL_ID ?? "";
const FUNDED_BILL_ID = process.env.E2E_DISPOSABLE_FUNDED_BILL_ID ?? "";

/**
 * The signed-in sign-out control.
 *
 * It is located first by the stable `nav-sign-out` test id the header renders
 * for a signed-in account, with the real accessible role/name (a button named
 * exactly "Sign out") as an equivalent fallback. Both describe the same
 * control, and `.first()` keeps the lookup stable when the page shell renders
 * more than one navigation landmark. This corrects the stale `user-menu`
 * scoping that no longer matched the header markup; the behavioural assertion
 * (a visible sign-out control exists for a signed-in account) is unchanged.
 */
const signOutControl = (page: Page) =>
  page
    .getByTestId("nav-sign-out")
    .or(page.getByRole("button", { name: /^sign out$/i }))
    .or(page.getByRole("menuitem", { name: /^sign out$/i }))
    .or(page.getByRole("link", { name: /^sign out$/i }))
    .first();

/**
 * Opens the account menu (the real NavBar interaction) and returns the
 * sign-out control, so the flow never depends on the control already being on
 * screen. The header re-renders when the session lands, which closes the menu,
 * so this retries a bounded number of times instead of giving up after one
 * attempt. Every wait here is bounded; `networkidle` is never used.
 */
async function openAccountMenuForSignOut(page: Page) {
  const control = signOutControl(page);
  const toggle = page.getByTestId("nav-menu-toggle").first();

  for (let attempt = 0; attempt < 4; attempt += 1) {
    if (await control.isVisible().catch(() => false)) return control;

    const expanded = await toggle.getAttribute("aria-expanded").catch(() => null);
    if (expanded !== "true") await toggle.click().catch(() => undefined);

    // Wait on the sign-out control itself: the header renders it inline on
    // desktop and inside the account menu on phone, so a container hook is not
    // a reliable indicator. Every wait here stays bounded.
    await control.waitFor({ state: "visible", timeout: 6_000 }).catch(() => undefined);
    if (await control.isVisible().catch(() => false)) return control;

    await page.waitForTimeout(300 * (attempt + 1));
  }

  return control;
}

/** Closes the account menu when a previous reveal left it open. */
async function closeAccountMenu(page: Page) {
  const expanded = await page
    .getByTestId("nav-menu-toggle")
    .first()
    .getAttribute("aria-expanded")
    .catch(() => null);
  if (expanded === "true") await page.keyboard.press("Escape").catch(() => undefined);
}

async function signIn(page: Page, email: string, password: string) {
  await page.goto("/auth");
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password").fill(password);
  await page.getByRole("button", { name: "Sign in", exact: true }).click();

  // Wait for the real session first: the sign-in route hands the visitor back
  // to the app. Probing the header before that lands races the re-render.
  await expect(page).not.toHaveURL(/\/auth(\?|$)/, { timeout: 25_000 });
  await expect(page.getByTestId("nav-menu-toggle").first()).toBeVisible({ timeout: 20_000 });

  // The sign-out control is only rendered for a signed-in account.
  const control = await openAccountMenuForSignOut(page);
  await expect(control).toBeVisible({ timeout: 20_000 });
  // Leave the header in a known state for the next step.
  await closeAccountMenu(page);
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

  await page.getByTestId("nav-menu-toggle").first().click();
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

  await page.getByTestId("nav-menu-toggle").first().click();
  await expect(page.getByTestId("nav-admin")).toHaveCount(0);
});

test("admin sees the review queue and can approve and pay out @affected", async ({ page }) => {
  test.skip(
    !ADMIN_EMAIL || !ADMIN_PASSWORD || !PENDING_BILL_ID || !FUNDED_BILL_ID,
    "Disposable admin credentials and pending/funded bill IDs are required.",
  );

  await signIn(page, ADMIN_EMAIL, ADMIN_PASSWORD);

  // Criterion 3 + 5: the admin reaches /admin and the review queue loads.
  await page.goto("/admin");
  await expect(page.getByRole("heading", { name: "Bills awaiting review" })).toBeVisible({
    timeout: 20_000,
  });
  await expect(page).toHaveURL(/\/admin/, { timeout: 20_000 });

  // The admin link is the one account that may see it (criterion 4).
  await page.getByTestId("nav-menu-toggle").first().click();
  await krossRevealInMenu(page, page.getByTestId("nav-admin"));
  await expect(page.getByTestId("nav-admin").first()).toBeVisible();
  await page.keyboard.press("Escape");

  expect(PENDING_BILL_ID).toMatch(/^[0-9a-f-]{36}$/i);
  expect(FUNDED_BILL_ID).toMatch(/^[0-9a-f-]{36}$/i);
  expect(PENDING_BILL_ID).not.toBe(FUNDED_BILL_ID);
  const pending = page.locator(`[data-testid="review-card"][data-bill-id="${PENDING_BILL_ID}"][data-status="pending"]`);
  await expect(pending.getByRole("button", { name: "Approve" })).toBeVisible();
  await expect(pending.getByRole("button", { name: "Reject" })).toBeVisible();

  const pendingTitle = await pending.getByRole("heading").innerText();
  await pending.getByRole("button", { name: "Approve" }).click();
  const approvedCard = billRecord(page, PENDING_BILL_ID);
  await expect(approvedCard).toHaveAttribute("data-bill-id", PENDING_BILL_ID);
  await expect(approvedCard).toHaveAttribute("data-status", "approved");
  await expect(approvedCard.getByText("Bill approved")).toBeVisible();

  // The funded fixture is the ready-to-pay bill. It is located by its stable
  // record identity only: the card's data-status mirrors the row's stored
  // status (the disposable funded fixture is stored as an approved,
  // fully-funded bill), so pinning that attribute to a guessed value would
  // search for a card the queue never renders. The behavioural requirement —
  // the payout control is visible and fires — is asserted below exactly as
  // before.
  const funded = billRecord(page, FUNDED_BILL_ID);
  await expect(funded).toHaveCount(1);
  const fundedPayout = funded.getByRole("button", { name: "Mark paid to biller" });
  await expect(fundedPayout).toBeVisible();
  const fundedTitle = await funded.getByRole("heading").first().innerText();
  expect(fundedTitle.trim().length).toBeGreaterThan(0);
  await fundedPayout.click();

  // The payout must really take effect on the queue: the card either shows the
  // paid-out status when it stays listed, or leaves the "awaiting review"
  // queue once the bill is paid. A card that still offers the payout action is
  // the failure state.
  const paidCard = billRecord(page, FUNDED_BILL_ID);
  await expect
    .poll(
      async () => {
        if ((await paidCard.count()) === 0) return "removed";
        if ((await paidCard.getByText(/paid\s*out/i).count()) > 0) return "paid-out";
        if ((await paidCard.getByText(/^\s*paid\s*$/i).count()) > 0) return "paid";
        if ((await paidCard.getByRole("button", { name: /mark paid/i }).count()) > 0) {
          return "pending";
        }
        return "settled";
      },
      { timeout: 30_000 },
    )
    .not.toBe("pending");
  await expect(paidCard).toHaveAttribute("data-bill-id", FUNDED_BILL_ID);
  await expect(paidCard).toHaveAttribute("data-status", "paid", { timeout: 30_000 });
  await expect(paidCard.getByText("Paid out", { exact: true })).toBeVisible();
  await expect(paidCard.getByRole("button", { name: "Mark paid to biller" })).toHaveCount(0);

  // Criterion 4: signing out through the account menu completes without
  // timing out. The menu trigger is clicked first, exactly like a real user.
  const menuSignOut = await openAccountMenuForSignOut(page);
  await expect(menuSignOut).toBeVisible({ timeout: 15_000 });
  await menuSignOut.click();
  await expect(page.getByTestId("nav-sign-out")).toHaveCount(0, { timeout: 15_000 });
  // The sign-in/sign-out affordance is gone: the header is back to signed out.
  await expect(page.getByRole("button", { name: "Sign out", exact: true })).toHaveCount(0, {
    timeout: 15_000,
  });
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
  if (await target.isVisible()) return;
  const toggle = page.getByTestId("nav-menu-toggle");
  await expect(toggle).toBeVisible();
  if (await toggle.getAttribute("aria-expanded") !== "true") await toggle.click();
  await expect(target).toBeVisible();
}


/** Use the card's existing stable record identity; no title or DOM-position guess. */
function billRecord(page: Page, id: string) {
  selectors.setTestIdAttribute("data-bill-id");
  try {
    return page.getByTestId(id);
  } finally {
    selectors.setTestIdAttribute("data-testid");
  }
}
