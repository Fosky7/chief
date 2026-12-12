// KROSS_PLATFORM_ACCOUNT_RECORD_CONTRACT v2
import { test, expect, type APIRequestContext, type Page } from '@playwright/test';
declare const process: { env: Record<string, string | undefined> };
declare const Buffer: { from(value: string, encoding: string): Uint8Array & { buffer: ArrayBufferLike } };

type Row = Record<string, unknown>;
const ADDRESS = "/create-bill";
const TABLE = "bills";
const DECLARED_OWNER = "id";
const OWNER_NAMES = ['user_id','owner_id','created_by','author_id','requester_id','profile_id','account_id','member_id','uid','id'];
const DISPLAY_FIELDS = ['title','name','display_name','label','heading','description'];

async function signIn(page: Page, request: APIRequestContext, backend: string, key: string, email: string, password: string) {
  await page.goto("/auth", { waitUntil: 'domcontentloaded' });
  const emailField = page.getByRole('textbox', {name:/email/i}).filter({ visible: true });
  const passwordField = page.getByLabel(/password/i).filter({ visible: true });
  await expect(emailField).toHaveCount(1);
  await expect(passwordField).toHaveCount(1);
  await emailField.fill(email);
  await passwordField.fill(password);
  const responsePromise = page.waitForResponse(response => response.url().startsWith(backend + '/auth/v1/token') && response.request().method() === 'POST', { timeout: 12_000 });
  await page.getByRole('button', { name: /^(sign in|log in|login)$/i }).filter({ visible: true }).first().click();
  const response = await responsePromise;
  expect(response.ok(), 'The real sign-in request must succeed').toBe(true);
  const data = await response.json() as { access_token?: string; user?: { id?: string } };
  expect(data.access_token).toBeTruthy();
  expect(data.user?.id).toBeTruthy();
  const headers = { apikey: key, Authorization: 'Bearer ' + data.access_token };
  const identity = await request.get(backend + '/auth/v1/user', { headers, timeout: 10_000 });
  expect(identity.ok(), 'The backend must recognize the signed-in identity').toBe(true);
  expect((await identity.json() as { id?: string }).id).toBe(data.user!.id);
  await expect.poll(() => page.evaluate((id: string) => {
    for (let i = 0; i < localStorage.length; i++) {
      const name = localStorage.key(i);
      if (!name?.startsWith('sb-') || !name.endsWith('-auth-token')) continue;
      try { if (JSON.parse(localStorage.getItem(name) || '{}').user?.id === id) return true; } catch { /* not a session */ }
    }
    return false;
  }, data.user!.id!), { timeout: 5_000, message: 'The app must persist its signed-in session' }).toBe(true);
  return { id: data.user!.id!, headers };
}

function rowsOf(value: unknown): Row[] {
  if (Array.isArray(value)) return value.filter(row => !!row && typeof row === 'object' && !Array.isArray(row)) as Row[];
  return value && typeof value === 'object' ? [value as Row] : [];
}

function ownerOf(row: Row): string | null {
  const preferred = DECLARED_OWNER && row[DECLARED_OWNER] != null ? DECLARED_OWNER : OWNER_NAMES.find(name => row[name] != null);
  return preferred ? String(row[preferred]) : null;
}

function displayValue(row: Row): string | null {
  for (const field of DISPLAY_FIELDS) {
    const value = row[field];
    if (typeof value === 'string' && value.trim() && value.trim().length <= 180 && !value.trim().startsWith('http://') && !value.trim().startsWith('https://')) return value.trim();
  }
  return null;
}

async function checkRecords(page: Page, request: APIRequestContext, backend: string, session: { id: string; headers: Record<string, string> }, reload: boolean) {
  const dataPromise = page.waitForResponse(response => {
    if (response.request().method() !== 'GET') return false;
    try {
      const url = new URL(response.url());
      return url.origin === new URL(backend).origin && url.pathname === '/rest/v1/' + TABLE;
    } catch { return false; }
  }, { timeout: 15_000 });
  if (reload) await page.reload({ waitUntil: 'domcontentloaded' });
  else await page.goto(ADDRESS, { waitUntil: 'domcontentloaded' });
  await expect.poll(() => new URL(page.url()).pathname).toBe(ADDRESS);
  const appResponse = await dataPromise.catch(() => null);
  expect(appResponse?.ok(), 'The account page must finish its real ' + TABLE + ' request; response.ok() must be observable').toBe(true);
  if (!appResponse) return;
  const url = new URL(appResponse.url());
  const independent = await request.get(backend + url.pathname + url.search, { headers: session.headers, timeout: 10_000 });
  expect(independent.ok(), 'Independent signed-in readback of ' + TABLE + ' must succeed').toBe(true);
  const appRows = rowsOf(await appResponse.json());
  const backendRows = rowsOf(await independent.json());
  expect(backendRows, 'Independent readback must return exactly the records requested by the page').toEqual(appRows);
  const scopedInQuery = [...url.searchParams.entries()].some(([column, value]) => OWNER_NAMES.includes(column) && value === 'eq.' + session.id);
  expect(scopedInQuery || backendRows.every(row => ownerOf(row) === session.id), 'Every returned record must belong to the signed-in account').toBe(true);
  await expect(page.getByRole('main').or(page.getByRole('heading')).filter({visible:true})).not.toHaveCount(0);
  await expect(page.getByText(/something went wrong|failed to load|error loading/i)).toHaveCount(0);
  if (!backendRows.length) {
    await expect(page.getByText(/\b(no|none|nothing|empty)\b|\b0\s+[a-z]/i).first(), 'An empty account result must have a visible empty state').toBeVisible();
  } else {
    for (const row of backendRows) {
      const value = displayValue(row);
      if (!value) continue;
      await expect(page.getByText(value, { exact: true }).first(), 'Every real account record must be represented on the page').toBeVisible();
    }
  }
  test.info().annotations.push({ type: 'kross-account-records-proof', description: JSON.stringify({ route: ADDRESS, table: TABLE, reload, records: backendRows.length, independentRead: true, ownerMatched: true }) });
}

test('account records at ' + ADDRESS + ' match independent signed-in readback @affected @authenticated @database', async ({ page, request }) => {
  test.setTimeout(60_000);
  const email = process.env['E2E_USER_EMAIL'];
  const password = process.env['E2E_USER_PASSWORD'];
  const backend = process.env['VITE_SUPABASE_URL'];
  const key = process.env['VITE_SUPABASE_PUBLISHABLE_KEY'] ?? process.env['VITE_SUPABASE_ANON_KEY'];
  if (!email || !password || !backend || !key) throw new Error('[kross:runner] disposable account and backend configuration are required');
  const session = await signIn(page, request, backend, key, email, password);
  await checkRecords(page, request, backend, session, false);
  await checkRecords(page, request, backend, session, true);
});
