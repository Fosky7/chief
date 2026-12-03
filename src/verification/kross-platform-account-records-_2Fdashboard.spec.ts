// KROSS_PLATFORM_ACCOUNT_RECORD_CONTRACT v2
import { test, expect, type APIRequestContext, type Page } from '@playwright/test';
declare const process: { env: Record<string, string | undefined> };
declare const Buffer: { from(value: string, encoding: string): Uint8Array & { buffer: ArrayBufferLike } };

type Row = Record<string, unknown>;
const ADDRESS = "/dashboard";
const TABLE = "bills";
const DECLARED_OWNER = "requester_id";
const OWNER_NAMES = ['user_id','owner_id','created_by','author_id','requester_id','profile_id','account_id','member_id','uid','id'];
const DISPLAY_FIELDS = ['title','name','display_name','label','heading','description'];

async function signIn(page: Page, request: APIRequestContext, backend: string, key: string, email: string, password: string) {
  await page.goto("/signin", { waitUntil: 'domcontentloaded' });
  const emailField = page.locator('input[type="email"]').filter({ visible: true });
  const passwordField = page.locator('input[type="password"]').filter({ visible: true });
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
  await expect(page.locator('body')).not.toBeEmpty();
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

const CREATE_ADDRESS = "/create-bill";
const KEY = "id";
const FIXTURE: Record<string, string | number | boolean> = {"title":"E2E disposable bill","category":"Utilities","goal_amount":5000,"status":"pending"};

function words(name: string) { return name.replace(/_/g, ' ').replace(/\b(id)\b/i, '').trim(); }

async function fillField(page: Page, name: string, value: string | number | boolean) {
  const label = new RegExp('^\\s*' + words(name).replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/ /g, '[ _-]?') + '\\b', 'i');
  const byName = page.locator('[name="' + name + '"], #' + name).filter({ visible: true }).first();
  const field = (await byName.count()) ? byName : page.getByLabel(label).filter({ visible: true }).first();
  if (!(await field.count())) return false; // the form may name it differently; the rest are filled below
  const tag = await field.evaluate((el: { tagName: string; type?: string }) => el.tagName.toLowerCase() + ':' + (el.type || ''));
  if (tag.startsWith('select')) await field.selectOption({ label: String(value) }).catch(() => field.selectOption(String(value))).catch(() => null);
  else if (tag.endsWith('checkbox')) await field.setChecked(Boolean(value));
  else if (tag.endsWith('file') || tag.startsWith('button')) return false;
  else await field.fill(String(value));
  return true;
}

/** Fill whatever the form still requires the way a person would: text, amounts, a future date, an option, a small proof image. */
async function fillRest(page: Page) {
  const form = page.locator('form').filter({ has: page.locator('button[type="submit"]') }).filter({ visible: true }).last();
  const fields = form.locator('input:not([type=hidden]):not([type=submit]):not([type=checkbox]):not([type=radio]), textarea, select');
  const due = new Date(Date.now() + 30 * 864e5).toISOString().slice(0, 10);
  const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64');
  for (let i = 0, n = await fields.count(); i < n; i++) {
    const field = fields.nth(i);
    const info = await field.evaluate((el: { tagName: string; type?: string; value?: string; accept?: string; inputMode?: string; options?: ArrayLike<{ value: string }> }) => ({ tag: el.tagName.toLowerCase(), type: el.type || '', value: el.value || '', accept: el.accept || '', mode: el.inputMode || '', option: el.options ? Array.from(el.options).map(o => o.value).find(v => v) || '' : '' }));
    if (info.type === 'file') { await field.setInputFiles({ name: 'proof.png', mimeType: 'image/png', buffer: png }); continue; }
    if (info.value || !(await field.isVisible())) continue;
    if (info.tag === 'select') { if (info.option) await field.selectOption(info.option); }
    else if (info.type === 'date') await field.fill(due);
    else if (info.type === 'number' || info.mode === 'numeric' || info.mode === 'decimal') await field.fill('5000');
    else if (info.type === 'email') await field.fill('kross-check@example.com');
    else if (info.type === 'url') await field.fill('https://example.com');
    else if (info.type === 'tel') await field.fill('08000000000');
    else await field.fill('Automated save check');
  }
}

test('saving a ' + TABLE + ' record through the app survives reload on ' + ADDRESS + ' @affected @authenticated @database @persistence', async ({ page, request }) => {
  test.setTimeout(90_000);
  const email = process.env['E2E_USER_EMAIL'];
  const password = process.env['E2E_USER_PASSWORD'];
  const backend = process.env['VITE_SUPABASE_URL'];
  const key = process.env['VITE_SUPABASE_PUBLISHABLE_KEY'] ?? process.env['VITE_SUPABASE_ANON_KEY'];
  if (!email || !password || !backend || !key) throw new Error('[kross:runner] disposable account and backend configuration are required');
  const session = await signIn(page, request, backend, key, email, password);
  const marker = 'Kross save ' + Date.now().toString(36);
  const values = { ...FIXTURE };
  const textField = DISPLAY_FIELDS.find(field => typeof values[field] === 'string');
  if (textField) values[textField] = marker;
  await page.goto(CREATE_ADDRESS, { waitUntil: 'domcontentloaded' });
  for (const [name, value] of Object.entries(values)) {
    if (name === 'status') continue; // workflow state is set by the app, never typed by a user
    await fillField(page, name, value);
  }
  await fillRest(page);
  const write = page.waitForResponse(response => {
    try { const url = new URL(response.url()); return url.pathname === '/rest/v1/' + TABLE && ['POST', 'PATCH'].includes(response.request().method()); } catch { return false; }
  }, { timeout: 20_000 });
  await page.locator('form button[type="submit"], button[type="submit"]').filter({ visible: true }).last().click();
  const saved = await write;
  expect(saved.ok(), 'The app must really save the ' + TABLE + ' record').toBe(true);
  const filter = textField ? textField + '=eq.' + encodeURIComponent(marker) : 'order=' + KEY + '.desc&limit=1';
  const found = await request.get(backend + '/rest/v1/' + TABLE + '?select=*&' + filter, { headers: session.headers, timeout: 10_000 });
  expect(found.ok()).toBe(true);
  const row = rowsOf(await found.json())[0];
  expect(row, 'The saved record must be readable by its owner').toBeTruthy();
  try {
    expect(ownerOf(row!), 'The saved record must belong to the signed-in account').toBe(session.id);
    await page.goto(ADDRESS, { waitUntil: 'domcontentloaded' });
    await page.reload({ waitUntil: 'domcontentloaded' });
    const again = await request.get(backend + '/rest/v1/' + TABLE + '?select=*&' + KEY + '=eq.' + encodeURIComponent(String(row![KEY])), { headers: session.headers, timeout: 10_000 });
    expect(rowsOf(await again.json()).length, 'The saved record must still exist after reload').toBe(1);
    if (textField) await expect(page.getByText(marker, { exact: true }).first(), 'The saved record must show after reload').toBeVisible({ timeout: 15_000 });
    test.info().annotations.push({ type: 'kross-persistence-proof', description: JSON.stringify({ table: TABLE, via: CREATE_ADDRESS, uiWrite: true, reload: true, backendRead: true, visibleReadback: !!textField }) });
  } finally {
    await request.delete(backend + '/rest/v1/' + TABLE + '?' + KEY + '=eq.' + encodeURIComponent(String(row![KEY])), { headers: session.headers, timeout: 10_000 }).catch(() => null);
  }
});
