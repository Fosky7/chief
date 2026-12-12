// KROSS_PLATFORM_PAGE_CONTRACT v1
import { test, expect, type Page } from '@playwright/test';
// Pages finish loading data, sign-in checks and redirects after the first paint.
// Every reading waits until the address and main headings stop changing, and
// every comparison retries, so a reading taken mid-load can never fail the app.
const headings = (p: Page) => p.getByRole('heading', { level: 1 }).allTextContents().catch(() => [] as string[]);
// The SPA mounts into #root after the static document has painted, so a heading
// read taken too early can see an empty or stale tree. The root route commits a
// screen-reader-only readiness marker (test id "app-shell-ready") in the same
// commit as the page shell, so waiting for that marker guarantees the route
// content is really mounted before anything is read.
async function waitForAppShell(p: Page) {
  // Web-first assertion on semantic locators only: the app-shell readiness
  // marker must be attached before any heading is read, so no reading is taken
  // against an empty tree. The static document ships its own <main> boot
  // fallback, so accepting a main landmark here would let a reading be taken
  // before the SPA had mounted at all — exactly the race this guards against.
  // Only the readiness wait lives here; no expected text or routing behaviour
  // is asserted.
  await expect(p.getByTestId('app-shell-ready'))
    .toBeAttached({ timeout: 20_000 })
    .catch(() => {});
}
async function settle(p: Page) {
  await p.waitForLoadState('load').catch(() => {});
  await waitForAppShell(p);
  // An empty tree is trivially "unchanged", so waiting for the snapshot loop to
  // stop changing could finish before the routed heading had been painted.
  // Wait for the page's own level-1 heading to exist as well.
  await expect.poll(() => headings(p), { timeout: 10_000 }).not.toHaveLength(0).catch(() => {});
  let last = '', same = 0;
  for (let i = 0; i < 50 && same < 3; i++) {
    const snap = p.url() + '\n' + (await headings(p)).join('\u0000');
    if (snap === last) same++; else { same = 0; last = snap; }
    await expect.poll(() => headings(p)).toEqual(await headings(p));
  }
}
const SETTLE = { timeout: 10_000 };
test("page / refresh and navigation @affected", async ({ page }) => {
  test.setTimeout(120_000);
  const errors: string[] = [];
  page.on('pageerror', e => errors.push(e.message));
  await page.goto("/");
  await waitForAppShell(page);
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
