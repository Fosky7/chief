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
// Every command sent to the test phone has a time limit: a frozen phone must end the check, never hold the build open.
let stage = 'before the app was installed';
const stuck = (error) => error && error.code === 'ETIMEDOUT';
const stuckError = () => new Error('The test phone stopped responding ' + stage + ', so the start could not be confirmed. Your installable file is not affected: try it on your own phone.');
const sh = (command, args, options = {}) => {
  const out = spawnSync(command, args, { encoding: 'utf8', maxBuffer: 50 * 1024 * 1024, timeout: 30000, killSignal: 'SIGKILL', ...options });
  if (stuck(out.error)) throw stuckError();
  return out;
};
const must = (command, args, ms, options = {}) => {
  try { return execFileSync(command, args, { stdio: 'inherit', timeout: ms, killSignal: 'SIGKILL', ...options }); }
  catch (error) { if (stuck(error)) throw stuckError(); throw error; }
};
const result = { platform, device: '', launched: false, detail: '', screenshot: false, screens: [] };
// Fast mode deliberately does not navigate screens, match text or sign in.

try {
  if (!/^[a-z][a-z0-9]*(?:\.[a-z][a-z0-9]*){2,}$/.test(appId)) throw new Error('The app ID is missing.');
  if (platform === 'android') {
    const apk = path.join(appRoot, 'android/app/build/outputs/apk/release/app-release.apk');
    if (!fs.existsSync(apk)) throw new Error('The Android test file was not built.');
    result.device = 'Android emulator (' + (sh('adb', ['shell', 'getprop', 'ro.build.version.release']).stdout || '').trim() + ')';
    stage = 'while the app was being installed';
    must('adb', ['install', '-r', apk], 240000);
    sh('adb', ['logcat', '-c']);
    stage = 'while the app was being opened';
    must('adb', ['shell', 'monkey', '-p', appId, '-c', 'android.intent.category.LAUNCHER', '1'], 60000);
    stage = 'after the app was opened';
    const running = () => (sh('adb', ['shell', 'pidof', appId]).stdout || '').trim().length > 0;
    let started = false;
    for (let attempt = 0; attempt < 30 && !started; attempt += 1) { await sleep(2000); started = running(); }
    if (!started) {
      // Say why when Android recorded it, so a failed start names its own cause.
      const why = /FATAL EXCEPTION[\s\S]{0,700}/.exec(sh('adb', ['logcat', '-d', '-s', 'AndroidRuntime:E']).stdout || '');
      throw new Error('The app did not start within a minute.' + (why ? ' Android reported: ' + why[0].replace(/\s+/g, ' ').slice(0, 600) : ''));
    }
    // Still running after its first screens have had time to draw.
    await sleep(15000);
    const crash = /FATAL EXCEPTION[\s\S]{0,600}/.exec(sh('adb', ['logcat', '-d', '-s', 'AndroidRuntime:E', 'ReactNativeJS:E']).stdout || '');
    if (!running()) throw new Error('The app closed itself after starting.' + (crash ? ' ' + crash[0].replace(/\s+/g, ' ').slice(0, 500) : ''));
    if (crash) throw new Error('The app reported a fatal launch error: ' + crash[0].replace(/\s+/g, ' ').slice(0, 500));
    const png = sh('adb', ['exec-out', 'screencap', '-p'], { encoding: 'buffer' }).stdout;
    if (png && png.length > 1000) { fs.writeFileSync(shot, png); result.screenshot = true; }
    result.launched = true;
    result.detail = 'It started and stayed open for 15 seconds. Screens and sign-in are yours to check.';
  } else if (platform === 'ios') {
    const products = path.join(appRoot, 'ios/build/Build/Products/Release-iphonesimulator');
    const app = fs.existsSync(products) ? fs.readdirSync(products).find((name) => name.endsWith('.app')) : null;
    if (!app) throw new Error('The iPhone simulator build was not produced.');
    // A zipped copy of the simulator app, for the clickable cloud phone. Made first so a failed start below does not lose it.
    try { execFileSync('ditto', ['-c', '-k', '--keepParent', path.join(products, app), path.join(tools, 'simulator-app.zip')], { timeout: 180000, killSignal: 'SIGKILL' }); } catch { /* the start test does not need it */ }
    const listed = JSON.parse(must('xcrun', ['simctl', 'list', 'devices', 'available', '-j'], 60000, { encoding: 'utf8', stdio: 'pipe' }));
    const phones = Object.entries(listed.devices).filter(([runtime]) => /iOS/.test(runtime)).sort(([a], [b]) => b.localeCompare(a, undefined, { numeric: true }))
      .flatMap(([, devices]) => devices).filter((device) => /^iPhone/.test(device.name));
    const phone = phones.find((device) => !/SE|mini/i.test(device.name)) || phones[0];
    if (!phone) throw new Error('The cloud machine has no iPhone simulator.');
    result.device = phone.name + ' simulator';
    sh('xcrun', ['simctl', 'boot', phone.udid], { timeout: 120000 });
    must('xcrun', ['simctl', 'bootstatus', phone.udid, '-b'], 300000);
    stage = 'while the app was being installed';
    must('xcrun', ['simctl', 'install', phone.udid, path.join(products, app)], 240000);
    stage = 'while the app was being opened';
    const launch = sh('xcrun', ['simctl', 'launch', phone.udid, appId]);
    if (launch.status !== 0) throw new Error('The app did not start: ' + String(launch.stderr || launch.stdout).trim().slice(0, 400));
    stage = 'after the app was opened';
    await sleep(20000);
    const alive = (sh('xcrun', ['simctl', 'spawn', phone.udid, 'launchctl', 'list']).stdout || '').includes(appId);
    if (!alive) throw new Error('The app closed itself after starting.');
    if (sh('xcrun', ['simctl', 'io', phone.udid, 'screenshot', shot]).status === 0 && fs.existsSync(shot)) result.screenshot = true;
    result.launched = true;
    result.detail = 'It started and stayed open for 20 seconds. Screens and sign-in are yours to check.';
  } else throw new Error('Unsupported platform');
} catch (error) {
  result.launched = false;
  result.detail = String(error && error.message ? error.message : error).slice(0, 900);
}
fs.writeFileSync(resultFile, JSON.stringify(result));
console.log(JSON.stringify(result));
// Leave at once: nothing left running may keep the cloud machine waiting.
process.exit(0);
