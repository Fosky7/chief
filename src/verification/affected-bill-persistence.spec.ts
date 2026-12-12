import { test, expect } from "@playwright/test";

const EMAIL = process.env.E2E_USER_EMAIL;
const PASSWORD = process.env.E2E_USER_PASSWORD;
const SUPABASE_URL = process.env.VITE_SUPABASE_URL;
const SUPABASE_KEY =
  process.env.VITE_SUPABASE_PUBLISHABLE_KEY ?? process.env.VITE_SUPABASE_ANON_KEY;

/**
 * Save/reload/readback proof for the owner-scoped `bills` record.
 *
 * The test signs in through the real /auth form with the runner's disposable
 * account, submits a bill with a run-unique title and goal amount through the
 * real create-bill form, waits until the backend actually holds the row,
 * reloads the owner dashboard and asserts the saved title is still shown, then
 * independently reads the exact owner row over REST with the publishable key
 * plus the signed-in session token. Only the row(s) this test created are
 * deleted in teardown.
 */
test("submitted bill persists to the backend and reads back for its owner after reload @affected @database @persistence", async ({
  page,
}) => {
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
  const title = `E2E disposable swipe bill ${suffix}`;
  const goalAmount = String(5000 + Math.floor(Math.random() * 4000));

  // Sign in through the real form.
  await page.goto("/auth");
  await page.getByLabel("Email", { exact: true }).fill(EMAIL);
  await page.getByLabel("Password", { exact: true }).fill(PASSWORD);
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await expect(
    page
      .getByRole("navigation", { name: "Main" })
      .getByRole("button", { name: "Sign out", exact: true }),
  ).toBeVisible({ timeout: 20_000 });

  // Session token for an independent, owner-scoped REST read.
  const accessToken = await page.evaluate(() => {
    for (let i = 0; i < window.localStorage.length; i += 1) {
      const key = window.localStorage.key(i);
      if (!key || !key.includes("auth-token")) continue;
      try {
        const raw = window.localStorage.getItem(key);
        if (!raw) continue;
        const parsed = JSON.parse(raw) as {
          access_token?: string;
          currentSession?: { access_token?: string };
        };
        const token = parsed?.access_token ?? parsed?.currentSession?.access_token;
        if (token) return token;
      } catch {
        // Ignore non-JSON entries and keep looking.
      }
    }
    return null;
  });
  expect(accessToken, "signed-in session token must be available for owner readback").toBeTruthy();

  const headers = {
    apikey: SUPABASE_KEY,
    Authorization: `Bearer ${accessToken}`,
  };
  const createdIds: string[] = [];

  try {
    // Submit through the real create-bill form.
    await page.goto("/bills/new");
    await page.getByLabel(/bill title|^title$/i).first().fill(title);
    await page
      .getByLabel(/description|story|reason|details/i)
      .first()
      .fill("Disposable E2E bill proving the save/reload round-trip. Safe to delete.");

    const category = page.getByLabel(/category/i).first();
    try {
      await category.selectOption({ index: 1 });
    } catch {
      await category.fill("Other");
    }

    await page.getByLabel("Biller name", { exact: true }).fill("Ikeja Electric");
    await page.getByLabel("Due date", { exact: true }).fill(new Date(Date.now() + 30 * 864e5).toISOString().slice(0, 10));
    await page.getByLabel("Proof of bill", { exact: true }).setInputFiles({
      name: "proof.png", mimeType: "image/png",
      buffer: Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==", "base64"),
    });

    await page.getByLabel(/goal|target|amount/i).first().fill(goalAmount);
    await page
      .getByRole("button", { name: /submit|post bill|create bill|save/i })
      .first()
      .click();

    // Wait for the successful backend write of this exact disposable title.
    const listUrl = `${SUPABASE_URL}/rest/v1/bills?select=id,title,goal_amount&title=eq.${encodeURIComponent(
      title,
    )}`;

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
    }>;
    expect(Array.isArray(rows)).toBeTruthy();
    expect(rows.length).toBeGreaterThan(0);
    const saved = rows[0];
    createdIds.push(saved.id);
    expect(saved.title).toBe(title);
    expect(Number(saved.goal_amount)).toBe(Number(goalAmount));

    // Reload the owner surface and confirm the saved value is still visible.
    await page.goto("/dashboard");
    await page.reload();
    await expect(page.getByText(title).first()).toBeVisible({ timeout: 25_000 });
    const afterReload = await page.request.get(listUrl, { headers });
    expect(afterReload.ok()).toBeTruthy();
    const restored = await afterReload.json();
    expect(restored.some((row: { id: string; title: string }) => row.id === saved.id && row.title === title)).toBeTruthy();
  } finally {
    // Remove only the rows this test created; tolerate an already-removed row.
    for (const id of createdIds) {
      await page.request
        .delete(`${SUPABASE_URL}/rest/v1/bills?id=eq.${encodeURIComponent(id)}`, { headers })
        .catch(() => undefined);
    }
  }
});
