import { test, expect, type APIRequestContext } from "@playwright/test";

const EMAIL = process.env.E2E_USER_EMAIL;
const PASSWORD = process.env.E2E_USER_PASSWORD;
const SUPABASE_URL = process.env.VITE_SUPABASE_URL;
const SUPABASE_KEY = process.env.VITE_SUPABASE_PUBLISHABLE_KEY ?? process.env.VITE_SUPABASE_ANON_KEY;

type BillRow = {
  id: string;
  title: string;
  requester_id: string;
  status: string;
  goal_amount: number | string | null;
  currency: string;
};

const HEADERS: Record<string, string> = {};

async function readBillsByTitle(title: string, request: APIRequestContext): Promise<BillRow[]> {
  const res = await request.get(
    `${SUPABASE_URL}/rest/v1/bills?select=id,title,requester_id,status,goal_amount,currency&title=eq.${encodeURIComponent(title)}`,
    { headers: HEADERS, timeout: 10_000 },
  );
  expect(res.ok(), `bill readback failed with HTTP ${res.status()}`).toBeTruthy();
  return (await res.json()) as BillRow[];
}

async function deleteCreatedBills(ids: string[], request: APIRequestContext): Promise<void> {
  for (const id of ids) await request.delete(`${SUPABASE_URL}/rest/v1/bills?id=eq.${encodeURIComponent(id)}`, {
    headers: { ...HEADERS, Prefer: "return=minimal" }, timeout: 10_000,
  }).catch(() => undefined);
}

test("owner-saved bill persists across reload @affected @database @persistence", async ({ page, request }) => {
  if (!EMAIL || !PASSWORD || !SUPABASE_URL || !SUPABASE_KEY) {
    test.info().annotations.push({
      type: "setup-required",
      description:
        "E2E_USER_EMAIL/E2E_USER_PASSWORD plus VITE_SUPABASE_URL/VITE_SUPABASE_PUBLISHABLE_KEY must be supplied by the runner.",
    });
    test.skip(true, "Disposable account or backend configuration not supplied");
    return;
  }

  const marker = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
  const title = `E2E disposable persistence bill ${marker}`;
  const description = `Disposable owner bill written by browser verification. Safe to delete. ${marker}`;

  // Sign in through the real auth form.
  await page.goto("/auth");
  await page.getByLabel("Email", { exact: true }).fill(EMAIL);
  await page.getByLabel("Password", { exact: true }).fill(PASSWORD);
  await page.getByRole("button", { name: /^sign in$/i }).click();
  await expect(page).not.toHaveURL(/\/auth/, { timeout: 30_000 });
  const session = await page.evaluate(() => {
    for (let i = 0; i < localStorage.length; i++) {
      const key = localStorage.key(i);
      if (!key?.startsWith("sb-") || !key.endsWith("-auth-token")) continue;
      try { const value = JSON.parse(localStorage.getItem(key) || "null"); if (value?.access_token && value.user?.id) return { token: value.access_token, id: value.user.id }; } catch { /* not a session */ }
    }
    return null;
  });
  expect(session).toBeTruthy();
  if (!session) throw new Error("Signed-in owner identity unavailable");
  Object.assign(HEADERS, { apikey: SUPABASE_KEY, Authorization: `Bearer ${session.token}` });
  const createdIds: string[] = [];

  try {
    // Open the real bill form and save a unique disposable bill.
    await page.goto("/bills/new");
    await expect(page.getByRole("heading", { name: "Submit a bill", exact: true })).toBeVisible({
      timeout: 20_000,
    });

    await page.getByLabel(/title/i).fill(title);
    await page.getByLabel("Story", { exact: true }).fill(description);
    await page.getByLabel(/category/i).selectOption({ index: 1 });
    await page.getByLabel(/^Amount/).fill("2500");

    await page.getByLabel("Biller name", { exact: true }).fill("Ikeja Electric");
    await page.getByLabel("Due date", { exact: true }).fill(new Date(Date.now() + 30 * 864e5).toISOString().slice(0, 10));
    await page.getByLabel("Proof of bill", { exact: true }).setInputFiles({
      name: "proof.png", mimeType: "image/png",
      buffer: Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==", "base64"),
    });

    await page.getByRole("button", { name: /submit bill|submit|create bill|post bill/i }).click();

    // The successful backend write must be observable by an independent read.
    await expect
      .poll(async () => (await readBillsByTitle(title, request)).length, { timeout: 45_000 })
      .toBe(1);

    const [saved] = await readBillsByTitle(title, request);
    expect(saved.title).toBe(title);
    expect(Number(saved.goal_amount)).toBe(2500);
    expect(saved.requester_id).toBeTruthy();
    expect(saved.requester_id).toBe(session.id);
    createdIds.push(saved.id);

    // Reload and assert the visible owner state still shows the saved bill.
    await page.goto("/dashboard");
    await page.reload();
    await expect(page.getByText(title, { exact: false }).first()).toBeVisible({ timeout: 30_000 });
    const restored = await readBillsByTitle(title, request);
    expect(restored.some(row => row.id === saved.id && row.requester_id === session.id)).toBeTruthy();
  } finally {
    await deleteCreatedBills(createdIds, request);
  }
});
