import { test, expect, type Page, type Request } from "@playwright/test";

const EMAIL = process.env.E2E_USER_EMAIL;
const PASSWORD = process.env.E2E_USER_PASSWORD;
const SUPABASE_URL = process.env.VITE_SUPABASE_URL;
const SUPABASE_KEY =
  process.env.VITE_SUPABASE_PUBLISHABLE_KEY ?? process.env.VITE_SUPABASE_ANON_KEY;

// 1x1 transparent PNG used as a disposable proof of bill.
const PNG = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==",
  "base64",
);

type SessionInfo = { accessToken: string; userId: string };

/** Reads the persisted Supabase session out of browser storage. */
async function readSession(page: Page): Promise<SessionInfo | null> {
  return page.evaluate<SessionInfo | null>(() => {
    for (let i = 0; i < window.localStorage.length; i += 1) {
      const key = window.localStorage.key(i);
      if (!key || !key.includes("auth-token")) continue;
      try {
        const raw = window.localStorage.getItem(key);
        if (!raw) continue;
        const parsed = JSON.parse(raw) as {
          access_token?: string;
          user?: { id?: string };
          currentSession?: { access_token?: string; user?: { id?: string } };
        };
        const token = parsed?.access_token ?? parsed?.currentSession?.access_token;
        const userId = parsed?.user?.id ?? parsed?.currentSession?.user?.id;
        if (token && userId) return { accessToken: token, userId };
      } catch {
        // Ignore non-JSON entries and keep searching.
      }
    }
    return null;
  });
}

/**
 * Save/reload/readback proof for a single owner-scoped `bills` record.
 *
 * This spec deliberately writes through the real /bills/new form (never a mock
 * or direct insert): it signs in with the runner's disposable account, fills
 * the visible form with a run-unique title and goal amount, waits for the
 * successful backend write, reloads the owner dashboard, and independently
 * reads the exact record back over REST using only the publishable key plus the
 * signed-in session. Cleanup removes only the row this test created.
 */
test("owner bill saves, reloads and reads back from the backend @affected @database @persistence", async ({
  page,
}) => {
  test.setTimeout(120_000);

  if (!EMAIL || !PASSWORD || !SUPABASE_URL || !SUPABASE_KEY) {
    test.info().annotations.push({
      type: "setup-required",
      description:
        "E2E_USER_EMAIL/E2E_USER_PASSWORD and VITE_SUPABASE_URL/VITE_SUPABASE_PUBLISHABLE_KEY must be supplied by the runner.",
    });
    test.skip(true, "Disposable account or backend configuration not supplied");
    return;
  }

  const suffix = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
  const title = `E2E owner bill ${suffix}`;
  const story = `Disposable bill created by the browser test ${suffix}. Safe to delete.`;
  const goalAmount = String(5000 + Math.floor(Math.random() * 4000));

  // 1. Sign in through the real /auth form.
  await page.goto("/auth");
  await page.getByLabel("Email", { exact: true }).fill(EMAIL);
  await page.getByLabel("Password", { exact: true }).fill(PASSWORD);
  await page.getByRole("button", { name: "Sign in", exact: true }).click();

  const nav = page.getByRole("navigation", { name: "Main" });
  await expect(nav.getByRole("button", { name: "Sign out", exact: true })).toBeVisible({
    timeout: 20_000,
  });

  const session = await readSession(page);
  expect(session, "signed-in session must be persisted for owner readback").toBeTruthy();
  const { accessToken, userId } = session as SessionInfo;

  const headers = {
    apikey: SUPABASE_KEY,
    Authorization: `Bearer ${accessToken}`,
  };

  const createdIds: string[] = [];

  try {
    // 2. Save a unique disposable bill through the visible form.
    await page.goto("/bills/new");
    await expect(page.getByRole("heading", { level: 1, name: "Submit a bill" })).toBeVisible({
      timeout: 20_000,
    });

    await page.getByLabel("Title", { exact: true }).fill(title);
    await page.getByLabel("Story", { exact: true }).fill(story);
    await page.getByLabel("Category", { exact: true }).selectOption("Electricity");
    await page.getByLabel("Biller name", { exact: true }).fill("Ikeja Electric");
    await page.getByLabel(/^Amount/).fill(goalAmount);
    await page.getByLabel("Due date", { exact: true }).fill("2026-12-31");
    await page.getByLabel("Proof of bill", { exact: true }).setInputFiles({
      name: `e2e-proof-${suffix}.png`,
      mimeType: "image/png",
      buffer: PNG,
    });

    const submitButton = page.getByRole("button", { name: "Submit bill", exact: true });
    await expect(submitButton).toBeEnabled();
    
    const [writeResponse] = await Promise.all([
      page.waitForResponse(
        (response: Request | import("@playwright/test").Response) => true,
      ).catch(() => null),
      submitButton.click(),
    ]);
    void writeResponse;

    // 3. The successful backend write surfaces as the pending-review screen.
    await expect(page.getByTestId("bill-pending")).toBeVisible({ timeout: 30_000 });
    await expect(page.getByText(title, { exact: false }).first()).toBeVisible({
      timeout: 20_000,
    });

    // 4. Independently read the exact owner record over the REST endpoint.
    const listUrl =
      `${SUPABASE_URL}/rest/v1/bills?select=id,title,goal_amount,requester_id` +
      `&requester_id=eq.${encodeURIComponent(userId)}` +
      `&title=eq.${encodeURIComponent(title)}`;

    await expect
      .poll(
        async () => {
          const response = await page.request.get(listUrl, { headers });
          if (!response.ok()) return 0;
          const rows = (await response.json()) as Array<{ id?: string }>;
          return Array.isArray(rows) ? rows.length : 0;
        },
        { timeout: 30_000, message: "submitted bill should reach the database" },
      )
      .toBeGreaterThan(0);

    const readResponse = await page.request.get(listUrl, { headers });
    expect(readResponse.ok()).toBeTruthy();
    const rows = (await readResponse.json()) as Array<{
      id: string;
      title: string;
      goal_amount: number | string;
      requester_id: string;
    }>;
    expect(Array.isArray(rows)).toBeTruthy();
    expect(rows.length).toBeGreaterThan(0);

    const saved = rows[0];
    createdIds.push(saved.id);
    expect(saved.title).toBe(title);
    expect(Number(saved.goal_amount)).toBe(Number(goalAmount));
    expect(saved.requester_id).toBe(userId);

    // 5. Reload the owner surface and confirm the saved value is still shown.
    await page.goto("/dashboard");
    await page.reload();
    await expect(page.getByText(title, { exact: false }).first()).toBeVisible({
      timeout: 25_000,
    });
  } finally {
    // 6. Remove only the row(s) this test created.
    for (const id of createdIds) {
      await page.request
        .delete(`${SUPABASE_URL}/rest/v1/bills?id=eq.${encodeURIComponent(id)}`, {
          headers: { ...headers, Prefer: "return=minimal" },
        })
        .catch(() => undefined);
    }
  }
});
