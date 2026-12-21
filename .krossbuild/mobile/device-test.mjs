// Starts the freshly built app on a real Android emulator or iPhone simulator
// in the cloud, waits, and records whether it is still running, with one
// screenshot. A failure here is reported, never hidden, and never stops the
// installable test file from being delivered.
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync, spawnSync } from 'node:child_process';

const config = JSON.parse(process.env.KROSS_CONFIG || '{}');
const platform = process.env.KROSS_PLATFORM;
const repo = process.env.GITHUB_WORKSPACE || process.cwd();
const tools = path.join(repo, '.krossbuild/mobile');
// The native app lives in mobile/; the website-inside-an-app kind is generated in its tool folder.
const appRoot = path.join(repo, process.env.KROSS_APP_ROOT || 'mobile');
const shot = path.join(tools, 'device-shot.png');
const resultFile = path.join(tools, 'device-test.json');
const appId = String(config.appId || '');
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const sh = (command, args, options = {}) => spawnSync(command, args, { encoding: 'utf8', maxBuffer: 50 * 1024 * 1024, ...options });
const result = { platform, device: '', launched: false, detail: '', screenshot: false, screens: [] };
// The screens this test build was asked to open: changed ones first. Each is opened by its own address.
let scheme = '';
try { const expo = JSON.parse(fs.readFileSync(path.join(appRoot, 'app.json'), 'utf8')).expo || {}; scheme = String(Array.isArray(expo.scheme) ? expo.scheme[0] : expo.scheme || ''); } catch { scheme = ''; }
const wanted = config.screens && Array.isArray(config.screens[platform]) ? config.screens[platform] : [];
const targets = wanted.filter((screen) => screen && /^\/[A-Za-z0-9_\-\/]*$/.test(String(screen.route))).slice(0, 6);
const plain = (text) => text.replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#10;/g, ' ').replace(/&apos;|&#39;/g, "'");
// Maestro runs locally on this build machine: no app, account or data is uploaded to Maestro Cloud.
// Only navigation links, scrolling and back are allowed; never arbitrary app actions.
async function visit(open, check) {
  for (const [index, screen] of targets.entries()) {
    const entry = { route: String(screen.route), changed: !!screen.changed, opened: false, unverified: false, detail: '', shot: false };
    const file = path.join(tools, 'screen-shot-' + index + '.png');
    try {
      if (!screen.expectedText) { entry.unverified = true; throw new Error('No distinct visible result was found for this screen. Try it on the clickable phone.'); }
      const wrapper = config.interface !== 'native' && !scheme;
      if (!wrapper && !/^[a-z][a-z0-9+.-]*$/i.test(scheme)) { entry.unverified = true; throw new Error('The app has no screen-opening scheme.'); }
      if (wrapper && entry.route !== '/' && !screen.navigationText) { entry.unverified = true; throw new Error('No safe navigation link was found for this screen. Try it on the clickable phone.'); }
      const regex = String(screen.expectedText).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      const commands = wrapper
        ? [{ launchApp: { appId, stopApp: true, clearState: false } }, ...(entry.route === '/' ? [] : [{ tapOn: { text: String(screen.navigationText), retryTapIfNoChange: false } }])]
        : [{ openLink: scheme + ':///' + entry.route.replace(/^\//, '') }];
      const flow = path.join(tools, 'screen-' + index + '.yaml');
      const assert = { assertVisible: { text: '^' + regex + '$' } };
      const document = 'appId: ' + JSON.stringify(appId) + '\n---\n' + [...commands, assert, { takeScreenshot: file.replace(/\.png$/, '') }, { swipe: { direction: 'UP', duration: 300 } }].map((command) => '- ' + JSON.stringify(command)).join('\n') + '\n';
      fs.writeFileSync(flow, document);
      const tested = sh(process.env.KROSS_MAESTRO_BIN || path.join(process.env.HOME || '', '.maestro/bin/maestro'), ['test', flow], { timeout: 120000 });
      if (tested.error?.code === 'ENOENT') { entry.unverified = true; throw new Error('The device check tool was unavailable. The screen is not verified.'); }
      if (tested.status !== 0) {
        const hierarchy = sh(process.env.KROSS_MAESTRO_BIN || path.join(process.env.HOME || '', '.maestro/bin/maestro'), ['hierarchy'], { timeout: 15000 });
        if (/sign[ -]?in|log[ -]?in|enter your password/i.test(String(hierarchy.stdout || ''))) { entry.unverified = true; throw new Error('This screen requires sign-in. No real account was used; try it on the clickable phone.'); }
        throw new Error('The expected screen text was not confirmed on the device, or navigation failed. A sign-in screen is not proof of the requested screen.');
      }
      entry.shot = fs.existsSync(file);
      await check(file, entry);
      entry.detail = 'The device showed “' + String(screen.expectedText).slice(0, 120) + '” after navigation and stayed open after scrolling.';
      entry.opened = true;
    } catch (error) {
      entry.detail = String(error && error.message ? error.message : error).slice(0, 380);
    }
    result.screens.push(entry);
  }
}

try {
  if (!/^[a-z][a-z0-9]*(?:\.[a-z][a-z0-9]*){2,}$/.test(appId)) throw new Error('The app ID is missing.');
  if (platform === 'android') {
    const apk = path.join(appRoot, 'android/app/build/outputs/apk/release/app-release.apk');
    if (!fs.existsSync(apk)) throw new Error('The Android test file was not built.');
    result.device = 'Android emulator (' + (sh('adb', ['shell', 'getprop', 'ro.build.version.release']).stdout || '').trim() + ')';
    execFileSync('adb', ['install', '-r', apk], { stdio: 'inherit' });
    sh('adb', ['logcat', '-c']);
    execFileSync('adb', ['shell', 'monkey', '-p', appId, '-c', 'android.intent.category.LAUNCHER', '1'], { stdio: 'inherit' });
    const running = () => (sh('adb', ['shell', 'pidof', appId]).stdout || '').trim().length > 0;
    let started = false;
    for (let attempt = 0; attempt < 30 && !started; attempt += 1) { await sleep(2000); started = running(); }
    if (!started) throw new Error('The app did not start within a minute.');
    // Still running after its first screens have had time to draw.
    await sleep(15000);
    const crash = /FATAL EXCEPTION[\s\S]{0,600}/.exec(sh('adb', ['logcat', '-d', '-s', 'AndroidRuntime:E', 'ReactNativeJS:E']).stdout || '');
    if (!running()) throw new Error('The app closed itself after starting.' + (crash ? ' ' + crash[0].replace(/\s+/g, ' ').slice(0, 500) : ''));
    const png = sh('adb', ['exec-out', 'screencap', '-p'], { encoding: 'buffer' }).stdout;
    if (png && png.length > 1000) { fs.writeFileSync(shot, png); result.screenshot = true; }
    result.launched = true;
    result.detail = crash ? 'It stayed open, but reported an error: ' + crash[0].replace(/\s+/g, ' ').slice(0, 400) : 'It started and stayed open for 15 seconds.';
    await visit(async (address) => {
      sh('adb', ['logcat', '-c']);
      const started = sh('adb', ['shell', 'am', 'start', '-W', '-a', 'android.intent.action.VIEW', '-d', address, appId]);
      if (started.status !== 0 || /Error:/.test(String(started.stdout) + String(started.stderr))) throw new Error('The phone could not open this screen by its address.');
    }, async (file, entry) => {
      const fatal = () => { const found = /FATAL EXCEPTION[\s\S]{0,300}/.exec(sh('adb', ['logcat', '-d', '-s', 'AndroidRuntime:E', 'ReactNativeJS:E']).stdout || ''); return found ? ' ' + found[0].replace(/\s+/g, ' ').slice(0, 250) : ''; };
      if (!running()) throw new Error('The app closed when this screen opened.' + fatal());
      // What the screen shows, read from the phone itself.
      sh('adb', ['shell', 'uiautomator', 'dump', '/sdcard/kross-screen.xml']);
      const drawn = sh('adb', ['shell', 'cat', '/sdcard/kross-screen.xml']).stdout || '';
      const words = [...drawn.matchAll(/ text="([^"]+)"/g)].map((match) => plain(match[1]).trim()).filter(Boolean);
      if (/Unmatched Route|This screen doesn.t exist/i.test(words.join(' '))) throw new Error('No screen answers this address.');
      const png = sh('adb', ['exec-out', 'screencap', '-p'], { encoding: 'buffer' }).stdout;
      if (png && png.length > 1000) { fs.writeFileSync(file, png); entry.shot = true; }
      // Scroll it once: a screen that only breaks when moved is still broken.
      sh('adb', ['shell', 'input', 'swipe', '540', '1500', '540', '700', '300']);
      await sleep(1500);
      if (!running()) throw new Error('The app closed when this screen was scrolled.' + fatal());
      if (drawn && !words.length) return 'It opened and stayed open when scrolled, but no words were found on it.';
      return 'It opened and stayed open when scrolled.' + (words.length ? ' Shows: ' + words.slice(0, 3).join(' · ').slice(0, 150) : '');
    });
  } else if (platform === 'ios') {
    const products = path.join(appRoot, 'ios/build/Build/Products/Release-iphonesimulator');
    const app = fs.existsSync(products) ? fs.readdirSync(products).find((name) => name.endsWith('.app')) : null;
    if (!app) throw new Error('The iPhone simulator build was not produced.');
    // A zipped copy of the simulator app, for the clickable cloud phone. Made first so a failed start below does not lose it.
    try { execFileSync('ditto', ['-c', '-k', '--keepParent', path.join(products, app), path.join(tools, 'simulator-app.zip')]); } catch { /* the start test does not need it */ }
    const listed = JSON.parse(execFileSync('xcrun', ['simctl', 'list', 'devices', 'available', '-j'], { encoding: 'utf8' }));
    const phones = Object.entries(listed.devices).filter(([runtime]) => /iOS/.test(runtime)).sort(([a], [b]) => b.localeCompare(a, undefined, { numeric: true }))
      .flatMap(([, devices]) => devices).filter((device) => /^iPhone/.test(device.name));
    const phone = phones.find((device) => !/SE|mini/i.test(device.name)) || phones[0];
    if (!phone) throw new Error('The cloud machine has no iPhone simulator.');
    result.device = phone.name + ' simulator';
    sh('xcrun', ['simctl', 'boot', phone.udid]);
    execFileSync('xcrun', ['simctl', 'bootstatus', phone.udid, '-b'], { stdio: 'inherit', timeout: 300000 });
    execFileSync('xcrun', ['simctl', 'install', phone.udid, path.join(products, app)], { stdio: 'inherit' });
    const launch = sh('xcrun', ['simctl', 'launch', phone.udid, appId]);
    if (launch.status !== 0) throw new Error('The app did not start: ' + String(launch.stderr || launch.stdout).trim().slice(0, 400));
    await sleep(20000);
    const alive = (sh('xcrun', ['simctl', 'spawn', phone.udid, 'launchctl', 'list']).stdout || '').includes(appId);
    if (!alive) throw new Error('The app closed itself after starting.');
    if (sh('xcrun', ['simctl', 'io', phone.udid, 'screenshot', shot]).status === 0 && fs.existsSync(shot)) result.screenshot = true;
    result.launched = true;
    result.detail = 'It started and stayed open for 20 seconds.';
    const stillOpen = () => (sh('xcrun', ['simctl', 'spawn', phone.udid, 'launchctl', 'list']).stdout || '').includes(appId);
    await visit(async (address) => {
      const opened = sh('xcrun', ['simctl', 'openurl', phone.udid, address]);
      if (opened.status !== 0) throw new Error('The phone could not open this screen by its address.');
    }, async (file, entry) => {
      if (!stillOpen()) throw new Error('The app closed when this screen opened.');
      if (sh('xcrun', ['simctl', 'io', phone.udid, 'screenshot', file]).status === 0 && fs.existsSync(file)) entry.shot = true;
      return 'It opened and stayed open.';
    });
  } else throw new Error('Unsupported platform');
} catch (error) {
  result.launched = false;
  result.detail = String(error && error.message ? error.message : error).slice(0, 900);
}
fs.writeFileSync(resultFile, JSON.stringify(result));
console.log(JSON.stringify(result));
