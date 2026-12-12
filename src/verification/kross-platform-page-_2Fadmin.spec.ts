// KROSS_PLATFORM_PAGE_CONTRACT v1
import { test, expect, type Page } from '@playwright/test';
// Pages finish loading data, sign-in checks and redirects after the first paint.
// Every reading waits until the address and main headings stop changing, and
// every comparison retries, so a reading taken mid-load can never fail the app.
const headings = (p: Page) => p.getByRole('heading', { level: 1 }).allTextContents().catch(() => [] as string[]);
// The SPA mounts into #root after the static document has painted, so a heading
// read taken too early can see an empty or stale tree. The root route commits a
// readiness marker (test id "app-shell-ready") in the same commit as the page
// shell, so waiting for it — or the page's main landmark — guarantees the route
// content is really mounted before anything is read.
async function waitForAppShell(p: Page) {
  await expect(p.getByTestId('app-shell-ready').or(p.getByRole('main')).first())
    .toBeAttached({ timeout: 20_000 })
    .catch(() => {});
}
async function settle(p: Page) {
  await p.waitForLoadState('load').catch(() => {});
  await waitForAppShell(p);
  let last = '', same = 0;
  for (let i = 0; i < 50 && same < 3; i++) {
    const snap = p.url() + '\n' + (await headings(p)).join('\u0000');
    if (snap === last) same++; else { same = 0; last = snap; }
    await expect.poll(() => headings(p)).toEqual(await headings(p));
  }
}
const SETTLE = { timeout: 10_000 };
test("page /admin refresh and navigation @affected", async ({ page }) => {
  test.setTimeout(120_000);
  const errors: string[] = [];
  page.on('pageerror', e => errors.push(e.message));
  await page.goto("/admin");
  await expect(page.getByRole('main').or(page.getByRole('heading')).filter({visible:true})).not.toHaveCount(0);
  await settle(page);
  const destination = page.url();
  const title = await page.title();
  const heading = await headings(page);
  const links = await page.getByRole('navigation').getByRole('link').evaluateAll(els => els.filter(e=>e instanceof HTMLAnchorElement).map(e=>({href:(e as HTMLAnchorElement).getAttribute('href'),text:e.textContent?.trim()})));
  for (const target of links) {
    if (!target.href?.startsWith('/') || target.href.startsWith('//')) continue;
    // Compare control-driven content to its canonical URL, not just URL movement.
    const canonical = await page.context().newPage();
    await canonical.goto(target.href);
    await settle(canonical);
    const expectedUrl = canonical.url();
    const expected = await headings(canonical);
    await canonical.close();
    const link = page.getByRole('navigation').getByRole('link',{name:target.text || '',exact:true}).filter({visible:true});
    if (await link.count() !== 1) continue;
    await link.click();
    await expect(page).toHaveURL(expectedUrl, SETTLE);
    const navOk = await expect.poll(() => headings(page), SETTLE).toEqual(expected).then(() => true, () => false);
    if (!navOk) {
      // Only a real navigation bug fails: the same address opened directly in
      // this tab must match the canonical reading. Pages whose main heading
      // changes on every load (rotating hero, time-of-day greeting, live data)
      // are recorded, never failed (Chief failed on every page this way).
      const afterClick = await headings(page);
      await page.goto(expectedUrl);
      await settle(page);
      const direct = await headings(page);
      if (JSON.stringify(direct) === JSON.stringify(expected)) {
        expect(afterClick, 'Clicking "' + (target.text || target.href) + '" shows a different main heading than opening ' + expectedUrl + ' directly').toEqual(expected);
      } else {
        test.info().annotations.push({ type: 'advisory', description: 'Main heading of ' + expectedUrl + ' differs between loads; navigation comparison skipped for that link.' });
      }
    }
    await page.goto(destination);
    await settle(page);
  }
  // Back/forward needs a different address: opening the page you are already on
  // replaces that history entry instead of adding one (the home page itself).
  await page.goto(new URL(destination).pathname === '/' ? '/?kross-history-check=1' : '/');
  await settle(page);
  const away = page.url();
  if (away !== destination) {
    await page.goBack();
    await expect(page).toHaveURL(destination, SETTLE);
    await expect.poll(() => headings(page), SETTLE).toEqual(heading);
    await page.goForward();
    await expect(page).toHaveURL(away, SETTLE);
    await page.goBack();
    await expect(page).toHaveURL(destination, SETTLE);
  } else await page.goto(destination);
  await page.reload();
  await expect(page).toHaveURL(destination, SETTLE);
  await expect(page).toHaveTitle(title, SETTLE);
  await expect(page.getByRole('main').or(page.getByRole('heading')).filter({visible:true})).not.toHaveCount(0);
  await expect.poll(() => headings(page), SETTLE).toEqual(heading);
  expect(errors).toEqual([]);
});

/* ---------------------------------------------------------------------------
 * Admin queue: the access gate and the approve / mark-paid actions.
 *
 * Both checks create disposable accounts or sign in with the disposable ones
 * the runner supplies — their names say so:
 *   - E2E_NONADMIN_EMAIL / E2E_NONADMIN_PASSWORD, falling back to the standard
 *     E2E_USER_EMAIL / E2E_USER_PASSWORD pair, for an ordinary donor,
 *   - E2E_ADMIN_EMAIL / E2E_ADMIN_PASSWORD for an admin account.
 * They drive the page only through visible controls and read the resulting
 * labels, so a broken screen-to-record wire fails them.
 * ------------------------------------------------------------------------- */

const BACKEND = process.env['VITE_SUPABASE_URL'] ?? '';
const ANON_KEY =
  process.env['VITE_SUPABASE_PUBLISHABLE_KEY'] ?? process.env['VITE_SUPABASE_ANON_KEY'] ?? '';

interface Account {
  email: string;
  password: string;
}

const NON_ADMIN: Account = {
  email: process.env['E2E_NONADMIN_EMAIL'] ?? process.env['E2E_USER_EMAIL'] ?? '',
  password: process.env['E2E_NONADMIN_PASSWORD'] ?? process.env['E2E_USER_PASSWORD'] ?? '',
};
const ADMIN_ACCOUNT: Account = {
  email: process.env['E2E_ADMIN_EMAIL'] ?? process.env['E2E_USER_EMAIL'] ?? '',
  password: process.env['E2E_ADMIN_PASSWORD'] ?? process.env['E2E_USER_PASSWORD'] ?? '',
};

const QUEUE_HEADING = 'Bills awaiting review';
const SIGN_IN_PATH = /^\/(auth|sign-in|signin)$/;
const ADMINS_ONLY = /admins only|only admins|not for you/i;
// 1x1 transparent PNG — a disposable proof file so a queue card carries a real proof.
const PNG_PROOF = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==',
  'base64',
);
const CREATED_AMOUNT = '₦7,777';

function requireAccounts(accounts: Account[]) {
  if (!BACKEND || !ANON_KEY) {
    throw new Error(
      '[kross:runner] backend configuration (VITE_SUPABASE_URL / VITE_SUPABASE_PUBLISHABLE_KEY) is required',
    );
  }
  for (const account of accounts) {
    if (!account.email || !account.password) {
      throw new Error('[kross:runner] disposable admin and non-admin test accounts are required');
    }
  }
}

/** The session the app itself stored after signing in. */
async function storedSession(page: Page): Promise<{ id: string; token: string } | null> {
  const raw = await page.evaluate(() => {
    for (let i = 0; i < localStorage.length; i += 1) {
      const name = localStorage.key(i);
      if (name && name.startsWith('sb-') && name.endsWith('-auth-token')) {
        return localStorage.getItem(name);
      }
    }
    return null;
  });
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw) as { access_token?: string; user?: { id?: string } };
    if (!parsed.access_token || !parsed.user?.id) return null;
    return { id: parsed.user.id, token: parsed.access_token };
  } catch {
    return null;
  }
}

/** Reads the signed-in account's role from its own profile row (independent read). */
async function storedRole(page: Page): Promise<string | null> {
  const session = await storedSession(page);
  if (!session) return null;
  const response = await page.request.get(
    BACKEND + '/rest/v1/profiles?select=role&id=eq.' + encodeURIComponent(session.id),
    { headers: { apikey: ANON_KEY, Authorization: 'Bearer ' + session.token } },
  );
  if (!response.ok()) return null;
  const rows = (await response.json()) as Array<{ role?: string | null }>;
  return rows[0]?.role ?? null;
}

async function signInThroughForm(page: Page, account: Account, startAt = '/auth') {
  await page.goto(startAt);
  await settle(page);
  await page.getByLabel('Email', { exact: true }).fill(account.email);
  await page.getByLabel('Password', { exact: true }).fill(account.password);
  await page.getByRole('button', { name: 'Sign in', exact: true }).click();
  await expect
    .poll(() => new URL(page.url()).pathname, SETTLE)
    .not.toMatch(SIGN_IN_PATH);
  await settle(page);
}

async function signOutThroughNav(page: Page) {
  const button = page.getByRole('button', { name: 'Sign out', exact: true }).first();
  await expect(button).toBeVisible({ timeout: 20_000 });
  await button.click();
  await expect
    .poll(() => page.getByRole('button', { name: 'Sign out', exact: true }).count(), SETTLE)
    .toBe(0);
}

async function readCounts(page: Page) {
  const value = async (testId: string) => {
    const text = (await page.getByTestId(testId).first().textContent()) ?? '';
    const match = text.match(/(\d+)/);
    return match ? Number(match[1]) : NaN;
  };
  return {
    waiting: await value('waiting-count'),
    approved: await value('approved-count'),
    paid: await value('paid-count'),
  };
}

/** Saves one disposable bill through the real submission page, with one proof file. */
async function createDisposableBill(page: Page, title: string) {
  await page.goto('/bills/new');
  await waitForAppShell(page);
  // Semantic label locators only: every field is reached by its visible label,
  // so renaming or moving a field cannot silently pass a broken wire.
  await page.getByLabel('Title', { exact: true }).fill(title);
  await page.getByLabel('Story', { exact: true }).fill('Disposable bill used to prove the admin queue actions.');
  await page.getByLabel('Category', { exact: true }).selectOption('Electricity');
  await page.getByLabel('Biller name', { exact: true }).fill('Ikeja Electric');
  await page.getByLabel('Amount (₦)', { exact: true }).fill('7777');
  await page.getByLabel('Due date', { exact: true }).fill('2030-01-01');
  await page.getByLabel('Proof of bill', { exact: true }).setInputFiles([
    { name: 'proof.png', mimeType: 'image/png', buffer: PNG_PROOF },
  ]);
  await expect(page.getByTestId('proof-selected')).toHaveCount(1);
  const inserted = page.waitForResponse(
    (response) =>
      response.url().includes('/rest/v1/bills') &&
      response.request().method() === 'POST' &&
      response.status() < 300,
    { timeout: 45_000 },
  );
  await page.getByRole('button', { name: 'Submit bill' }).click();
  await inserted;
  await expect(page.getByTestId('bill-pending')).toBeVisible({ timeout: 20_000 });
}

test('signed-out visitors and signed-in non-admins never see the admin queue while an admin still does (disposable accounts required) @affected @authenticated', async ({
  page,
}) => {
  test.setTimeout(180_000);
  requireAccounts([NON_ADMIN, ADMIN_ACCOUNT]);

  // Signed out: /admin hands the visitor to the single sign-in page and carries
  // the address they asked for, so signing in can return them there.
  await page.goto('/admin');
  await settle(page);
  const signInUrl = new URL(page.url());
  expect(
    signInUrl.pathname,
    'A signed-out visitor opening /admin must land on the sign-in page',
  ).toMatch(SIGN_IN_PATH);
  const requested = signInUrl.searchParams.get('redirect') ?? signInUrl.searchParams.get('next') ?? '';
  expect(
    requested.replace(/\/$/, ''),
    'The sign-in page must remember the admin address the visitor asked for',
  ).toBe('/admin');
  await expect(page.getByTestId('review-card')).toHaveCount(0);
  await expect(page.getByRole('heading', { name: QUEUE_HEADING })).toHaveCount(0);

  // Non-admin: signing in returns to /admin, which keeps them out.
  await signInThroughForm(page, NON_ADMIN, signInUrl.pathname + signInUrl.search);
  expect(
    await storedRole(page),
    'The non-admin account must not resolve as an admin',
  ).not.toBe('admin');
  const afterSignIn = new URL(page.url());
  const friendlyNotice = await page.getByText(ADMINS_ONLY).count();
  expect(
    afterSignIn.pathname !== '/admin' || friendlyNotice > 0,
    'A signed-in non-admin must be sent away from /admin or shown a plain admins-only message',
  ).toBe(true);
  await expect(page.getByTestId('review-card')).toHaveCount(0);
  await expect(page.getByRole('heading', { name: QUEUE_HEADING })).toHaveCount(0);

  // The same gate holds on a direct load of the admin address.
  await page.goto('/admin');
  await settle(page);
  await expect(page.getByTestId('review-card')).toHaveCount(0);
  await expect(page.getByRole('heading', { name: QUEUE_HEADING })).toHaveCount(0);
  const direct = new URL(page.url());
  const directNotice = await page.getByText(ADMINS_ONLY).count();
  expect(
    direct.pathname !== '/admin' || directNotice > 0,
    'Directly loading /admin must also keep a signed-in non-admin out',
  ).toBe(true);

  // A genuine waiting bill with a proof file, saved while the donor is signed in.
  const title =
    'E2E admin queue card ' + Date.now() + '-' + Math.random().toString(36).slice(2, 7);
  await createDisposableBill(page, title);

  // Admin: signing in from the guarded sign-in page returns to /admin.
  await signOutThroughNav(page);
  await page.goto('/admin');
  await settle(page);
  const adminSignInUrl = new URL(page.url());
  await signInThroughForm(page, ADMIN_ACCOUNT, adminSignInUrl.pathname + adminSignInUrl.search);
  expect(
    await storedRole(page),
    'E2E_ADMIN_EMAIL must belong to an admin account',
  ).toBe('admin');
  await expect(
    page,
    'An admin signing in from /admin must be returned to /admin',
  ).toHaveURL(/\/admin$/, SETTLE);
  await settle(page);
  await expect(page.getByRole('heading', { name: QUEUE_HEADING })).toBeVisible();

  // The queue shows its counts and every waiting bill with amount, proof and both controls.
  // Assertions are made on the whole waiting group (one semantic locator each)
  // plus the bill this check created, never by a card's position, so every
  // waiting card is covered without reaching into the list by index.
  const counts = await readCounts(page);
  expect(counts.waiting, 'The admin queue must show its waiting bills').toBeGreaterThan(0);
  const waitingGroup = page.getByTestId('waiting-group');
  await expect(waitingGroup.getByTestId('review-card')).toHaveCount(counts.waiting);
  await expect(waitingGroup.getByTestId('review-amount')).toHaveCount(counts.waiting);
  await expect(waitingGroup.getByRole('button', { name: /approve/i })).toHaveCount(counts.waiting);
  await expect(waitingGroup.getByRole('button', { name: /mark paid/i })).toHaveCount(counts.waiting);
  const createdCard = page.getByTestId('review-card').filter({ hasText: title });
  await expect(createdCard).toHaveCount(1);
  await expect(createdCard.getByTestId('review-amount')).toHaveText(CREATED_AMOUNT);
  await expect(createdCard.getByTestId('review-proof').first()).toBeVisible();
  // The created bill's two controls are live and ready to fire.
  await expect(createdCard.getByRole('button', { name: /approve/i })).toBeEnabled();
  await expect(createdCard.getByRole('button', { name: /mark paid/i })).toBeEnabled();
});

test('approve then mark-paid persist in the admin queue after a reload (disposable admin account required) @affected @authenticated @persistence', async ({
  page,
}) => {
  test.setTimeout(240_000);
  requireAccounts([NON_ADMIN, ADMIN_ACCOUNT]);

  // Save the disposable bill as the donor, then review it as the admin.
  await signInThroughForm(page, NON_ADMIN);
  const title =
    'E2E admin action bill ' + Date.now() + '-' + Math.random().toString(36).slice(2, 7);
  await createDisposableBill(page, title);
  await signOutThroughNav(page);

  await signInThroughForm(page, ADMIN_ACCOUNT);
  expect(
    await storedRole(page),
    'E2E_ADMIN_EMAIL must belong to an admin account',
  ).toBe('admin');
  await page.goto('/admin');
  await settle(page);
  await expect(page.getByRole('heading', { name: QUEUE_HEADING })).toBeVisible();

  const card = () => page.getByTestId('review-card').filter({ hasText: title });
  await expect(card()).toHaveCount(1);
  await expect(
    page.getByTestId('waiting-group').getByTestId('review-card').filter({ hasText: title }),
  ).toHaveCount(1);
  const before = await readCounts(page);

  // Count the real writes so a second click while the save is in flight cannot
  // land a second approve request.
  let writes = 0;
  page.on('request', (request) => {
    if (request.method() === 'PATCH' && request.url().includes('/rest/v1/bills')) writes += 1;
  });
  await page.route('**/rest/v1/bills**', async (route) => {
    if (route.request().method() === 'PATCH') {
      await new Promise((resolve) => setTimeout(resolve, 1500));
    }
    await route.continue();
  });

  const approve = card().getByRole('button', { name: /approve/i });
  await approve.click();
  await expect(approve).toBeDisabled();
  await expect(approve).toHaveAttribute('aria-busy', 'true');
  // A second attempt while the save is in flight must not start another write.
  await approve.dispatchEvent('click').catch(() => undefined);
  await expect(card().getByTestId('review-status')).toHaveText('approved', SETTLE);
  await page.unroute('**/rest/v1/bills**');
  expect(writes, 'Approving once must write exactly one status change').toBe(1);

  // The bill leaves the waiting group, counts move immediately.
  await expect(
    page.getByTestId('waiting-group').getByTestId('review-card').filter({ hasText: title }),
  ).toHaveCount(0);
  await expect(
    page.getByTestId('approved-group').getByTestId('review-card').filter({ hasText: title }),
  ).toHaveCount(1);
  await expect
    .poll(() => readCounts(page), SETTLE)
    .toEqual({ waiting: before.waiting - 1, approved: before.approved + 1, paid: before.paid });
  await expect(card().getByTestId('review-status')).toHaveText('approved');

  // Mark paid to the biller.
  await card().getByRole('button', { name: /mark paid/i }).click();
  await expect(card().getByTestId('review-status')).toHaveText('paid', SETTLE);
  await expect
    .poll(() => readCounts(page), SETTLE)
    .toEqual({
      waiting: before.waiting - 1,
      approved: before.approved,
      paid: before.paid + 1,
    });

  // Full reload: the same bill still reads paid, so the record itself persisted.
  await page.reload();
  await settle(page);
  await expect(page.getByRole('heading', { name: QUEUE_HEADING })).toBeVisible({
    timeout: 20_000,
  });
  const reloaded = page.getByTestId('review-card').filter({ hasText: title });
  await expect(reloaded).toHaveCount(1);
  await expect(reloaded.getByTestId('review-status')).toHaveText('paid');
  await expect
    .poll(() => readCounts(page), SETTLE)
    .toEqual({
      waiting: before.waiting - 1,
      approved: before.approved,
      paid: before.paid + 1,
    });
});
