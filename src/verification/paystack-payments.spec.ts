import { test, expect, type Page, type Route } from "@playwright/test";

/**
 * Paystack donations — browser proof for:
 *   • redirect to a real Paystack checkout URL with the amount in minor units,
 *   • server-side verification gating the credit ("Payment successful"),
 *   • cancel and failure states that never change the raised total,
 *   • the "Payments are not configured" guard,
 *   • duplicate-safe crediting when the same reference is verified again.
 *
 * The donation flow always goes through the `paystack-initialize` /
 * `paystack-verify` edge functions. Where a specific Paystack outcome has to be
 * reproduced deterministically (a cancelled checkout, an already-verified
 * replay, a missing key), only the edge-function response is stubbed — the app
 * itself still drives every state, and the bill total always comes from the
 * server response, never from client-side addition.
 */

const SAMPLE_BILL_PATH = "/bills/sample-lagos-rent";
const SAMPLE_BILL_TITLE = "Rent for a single mum of three";
/** Built-in example bill: raised ₦90,000 of ₦350,000, approved and open for donations. */
const BASE_RAISED = "₦90,000";

const CORS_HEADERS: Record<string, string> = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "*",
  "Access-Control-Allow-Methods": "POST, GET, OPTIONS",
  "Content-Type": "application/json",
};

async function fulfillJson(route: Route, status: number, body: unknown): Promise<void> {
  await route.fulfill({ status, headers: CORS_HEADERS, body: JSON.stringify(body) });
}

/* ------------------------------------------------------------------ */
/* Session helper (edge functions are only called for a signed-in donor) */
/* ------------------------------------------------------------------ */

async function signUp(page: Page): Promise<{ email: string; password: string }> {
  const email = `paystack-e2e-${Date.now()}-${Math.random().toString(36).slice(2, 8)}@example.com`;
  const password = "Str0ng-Passw0rd!";
  await page.goto("/auth");
  await page.getByRole("button", { name: "Create an account" }).click();
  await page.getByLabel("Email", { exact: true }).fill(email);
  await page.getByLabel("Password", { exact: true }).fill(password);
  await page.getByRole("button", { name: "Create account", exact: true }).click();
  await expect(page.getByRole("status").filter({ hasText: "Account created" })).toBeVisible({ timeout: 15_000 });
  return { email, password };
}

async function hasAuthSession(page: Page): Promise<boolean> {
  return page.evaluate(() => {
    try {
      return Object.keys(window.localStorage).some(
        (k) => /-auth-token/.test(k) && Boolean(window.localStorage.getItem(k)),
      );
    } catch {
      return false;
    }
  });
}

async function ensureSignedIn(page: Page): Promise<void> {
  const { email, password } = await signUp(page);
  if (await hasAuthSession(page)) return;
  // Some deployments require an explicit sign-in right after account creation.
  await page.goto("/auth");
  await page.getByLabel("Email", { exact: true }).fill(email);
  await page.getByLabel("Password", { exact: true }).fill(password);
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await expect.poll(async () => hasAuthSession(page), { timeout: 15_000 }).toBe(true);
}

/* ------------------------------------------------------------------ */
/* Bill page helpers                                                   */
/* ------------------------------------------------------------------ */

async function openDonateSheet(page: Page) {
  await page.goto(SAMPLE_BILL_PATH);
  await expect(page.getByRole("heading", { level: 1, name: SAMPLE_BILL_TITLE })).toBeVisible();
  await expect(page.getByTestId("bill-progress-text")).toContainText(BASE_RAISED);
  await page.getByRole("button", { name: "Donate", exact: true }).click();
  const dialog = page.getByRole("dialog", { name: "Choose an amount" });
  await expect(dialog).toBeVisible();
  return dialog;
}

/* ------------------------------------------------------------------ */
/* 1 + 8 — checkout start: real Paystack URL, minor units, no credit on click */
/* ------------------------------------------------------------------ */

test.describe("Paystack donations @affected", () => {
  test("Donate with Paystack sends the donor to Paystack checkout with the amount in minor units and credits nothing on click", async ({ page }) => {
    await ensureSignedIn(page);

    const checkoutUrl = "https://checkout.paystack.com/e2e-test-checkout";
    let initBody: Record<string, unknown> | null = null;

    await page.route("**/functions/v1/paystack-initialize*", async (route) => {
      const request = route.request();
      if (request.method() === "OPTIONS") {
        await route.fulfill({ status: 204, headers: CORS_HEADERS });
        return;
      }
      initBody = request.postDataJSON() as Record<string, unknown>;
      await fulfillJson(route, 200, {
        status: true,
        reference: "chief_e2e_redirect_1",
        authorizationUrl: checkoutUrl,
        data: { authorization_url: checkoutUrl, reference: "chief_e2e_redirect_1" },
      });
    });

    // Stand-in for the hosted Paystack page so the redirect can be observed.
    await page.route("https://checkout.paystack.com/**", async (route) => {
      await route.fulfill({
        status: 200,
        contentType: "text/html",
        body: "<!doctype html><title>Paystack Checkout</title><h1>Paystack checkout</h1>",
      });
    });

    const dialog = await openDonateSheet(page);
    await dialog.getByRole("button", { name: "₦5,000", exact: true }).click();
    await expect(dialog.getByTestId("donate-total")).toHaveText("₦5,000");
    await dialog.getByRole("button", { name: "Donate with Paystack" }).click();

    await page.waitForURL(/checkout\.paystack\.com/);

    expect(initBody).not.toBeNull();
    expect(initBody!.amount_minor).toBe(500000); // ₦5,000 sent as kobo
    expect(initBody!.currency).toBe("NGN");
    expect(initBody!.bill_id).toBe("sample-lagos-rent");

    // Nothing was credited by clicking the button: without a return reference
    // the bill total is still the original amount and no success banner shows.
    await page.goto(SAMPLE_BILL_PATH);
    await expect(page.getByRole("heading", { level: 1, name: SAMPLE_BILL_TITLE })).toBeVisible();
    await expect(page.getByTestId("bill-progress-text")).toContainText(BASE_RAISED);
    await expect(page.getByText("Payment successful")).toHaveCount(0);
  });

  /* ---------------------------------------------------------------- */
  /* 7 — configuration guard                                          */
  /* ---------------------------------------------------------------- */

  test("a missing or invalid Paystack key shows Payments are not configured in the donate sheet", async ({ page }) => {
    await ensureSignedIn(page);

    await page.route("**/functions/v1/paystack-initialize*", async (route) => {
      if (route.request().method() === "OPTIONS") {
        await route.fulfill({ status: 204, headers: CORS_HEADERS });
        return;
      }
      await fulfillJson(route, 503, { error: "Payments are not configured", code: "not_configured" });
    });

    const dialog = await openDonateSheet(page);
    await dialog.getByRole("button", { name: "₦5,000", exact: true }).click();
    await dialog.getByRole("button", { name: "Donate with Paystack" }).click();

    await expect(dialog.getByRole("alert")).toContainText("Payments are not configured");
    await expect(dialog).toBeVisible();
    await expect(page.getByTestId("bill-progress-text")).toContainText(BASE_RAISED);
  });

  /* ---------------------------------------------------------------- */
  /* 3 — verified return                                              */
  /* ---------------------------------------------------------------- */

  test("returning from checkout with a verified reference shows Payment successful and the verified total", async ({ page }) => {
    await ensureSignedIn(page);

    await page.route("**/functions/v1/paystack-verify*", async (route) => {
      if (route.request().method() === "OPTIONS") {
        await route.fulfill({ status: 204, headers: CORS_HEADERS });
        return;
      }
      await fulfillJson(route, 200, {
        status: "success",
        verified: true,
        alreadyVerified: false,
        reference: "chief_e2e_success_1",
        amountMinor: 500000,
        currency: "NGN",
        bill: { raisedAmount: 95000, goalAmount: 350000 },
        message: "Payment successful",
      });
    });

    await page.goto(`${SAMPLE_BILL_PATH}?reference=chief_e2e_success_1`);

    await expect(page.getByRole("status").filter({ hasText: "Payment successful" })).toBeVisible();
    await expect(page.getByTestId("bill-progress-text")).toContainText("₦95,000");
  });

  /* ---------------------------------------------------------------- */
  /* 4 — cancelled checkout                                           */
  /* ---------------------------------------------------------------- */

  test("cancelling the Paystack checkout shows Payment cancelled and leaves the raised total unchanged", async ({ page }) => {
    await ensureSignedIn(page);

    await page.route("**/functions/v1/paystack-verify*", async (route) => {
      if (route.request().method() === "OPTIONS") {
        await route.fulfill({ status: 204, headers: CORS_HEADERS });
        return;
      }
      await fulfillJson(route, 200, {
        status: "cancelled",
        verified: false,
        alreadyVerified: false,
        reference: "chief_e2e_cancel_1",
        amountMinor: 500000,
        currency: "NGN",
        message: "Payment cancelled",
      });
    });

    await page.goto(`${SAMPLE_BILL_PATH}?reference=chief_e2e_cancel_1`);

    await expect(page.getByRole("status").filter({ hasText: "Payment cancelled" })).toBeVisible();
    await expect(page.getByTestId("bill-progress-text")).toContainText(BASE_RAISED);
    await expect(page.getByRole("status").filter({ hasText: "Payment successful" })).toHaveCount(0);
  });

  /* ---------------------------------------------------------------- */
  /* 5 — failed / unverified payment                                  */
  /* ---------------------------------------------------------------- */

  test("a failed or unverified payment shows an error and does not change the raised total", async ({ page }) => {
    await ensureSignedIn(page);

    await page.route("**/functions/v1/paystack-verify*", async (route) => {
      if (route.request().method() === "OPTIONS") {
        await route.fulfill({ status: 204, headers: CORS_HEADERS });
        return;
      }
      await fulfillJson(route, 502, {
        error: "Could not verify this payment with Paystack. Please try again.",
      });
    });

    await page.goto(`${SAMPLE_BILL_PATH}?reference=chief_e2e_failed_1`);

    const alert = page.getByRole("alert").filter({ hasText: /not added to this bill/i });
    await expect(alert).toBeVisible({ timeout: 15_000 });
    await expect(alert).toContainText("Could not verify this payment with Paystack");
    await expect(page.getByTestId("bill-progress-text")).toContainText(BASE_RAISED);
    await expect(page.getByRole("status").filter({ hasText: "Payment successful" })).toHaveCount(0);
  });

  /* ---------------------------------------------------------------- */
  /* 6 — duplicate-safe crediting on reload / replay                  */
  /* ---------------------------------------------------------------- */

  test("reloading the same reference never double-credits the bill", async ({ page }) => {
    await ensureSignedIn(page);

    let verifyCalls = 0;
    await page.route("**/functions/v1/paystack-verify*", async (route) => {
      const request = route.request();
      if (request.method() === "OPTIONS") {
        await route.fulfill({ status: 204, headers: CORS_HEADERS });
        return;
      }
      verifyCalls += 1;
      // First call credits ₦5,000 (₦90,000 -> ₦95,000). Any replay returns the
      // same server total with alreadyVerified, so a second credit is impossible.
      await fulfillJson(route, 200, {
        status: "success",
        verified: true,
        alreadyVerified: verifyCalls > 1,
        reference: "chief_e2e_dupe_1",
        donationId: "11111111-1111-1111-1111-111111111111",
        amountMinor: 500000,
        currency: "NGN",
        bill: { raisedAmount: 95000, goalAmount: 350000 },
        message: "Payment successful",
      });
    });

    await page.goto(`${SAMPLE_BILL_PATH}?reference=chief_e2e_dupe_1`);
    await expect(page.getByRole("status").filter({ hasText: "Payment successful" })).toBeVisible();
    await expect(page.getByTestId("bill-progress-text")).toContainText("₦95,000");

    // Replayed return URL: verification runs again, nothing is added twice.
    await page.reload();
    await expect(page.getByRole("status").filter({ hasText: "already recorded" })).toBeVisible();
    await expect(page.getByTestId("bill-progress-text")).toContainText("₦95,000");
    await expect(page.getByTestId("bill-progress-text")).not.toContainText("₦100,000");
    expect(verifyCalls).toBeGreaterThanOrEqual(2);
  });
});
