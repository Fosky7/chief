import fs from 'node:fs';
import crypto from 'node:crypto';
const phase = process.argv[2];
const config = JSON.parse(process.env.KROSS_CONFIG || '{}');
const platform = process.env.KROSS_PLATFORM;
const headers = { 'content-type': 'application/json', 'x-kross-mobile-token': process.env.KROSS_CALLBACK_TOKEN || '' };
async function post(body) {
  const response = await fetch(process.env.KROSS_CALLBACK_URL, { method: 'POST', headers, body: JSON.stringify({ ...body, buildId: config[platform + 'BuildId'], runId: process.env.GITHUB_RUN_ID, runUrl: process.env.GITHUB_SERVER_URL + '/' + process.env.GITHUB_REPOSITORY + '/actions/runs/' + process.env.GITHUB_RUN_ID }) });
  if (!response.ok) throw new Error('KrossBuild callback failed: ' + response.status + ' ' + (await response.text()).slice(0, 500));
}
async function upload(url, file, contentType) {
  const bytes = fs.readFileSync(file);
  const response = await fetch(url, { method: 'PUT', headers: { 'content-type': contentType, 'x-upsert': 'true' }, body: bytes });
  if (!response.ok) throw new Error('Release upload failed: ' + response.status + ' ' + (await response.text()).slice(0, 500));
  return { size: bytes.length, sha256: crypto.createHash('sha256').update(bytes).digest('hex') };
}
if (phase === 'android-key') {
  const value = fs.readFileSync('.krossbuild/mobile/upload.jks');
  await post({ phase, keystoreBase64: value.toString('base64') });
} else if (phase === 'test-file') {
  // The installable Android test file, signed with the app's own upload key.
  const result = await upload(process.env.KROSS_UPLOAD_URL, '.krossbuild/mobile/android/app/build/outputs/apk/release/app-release.apk', 'application/vnd.android.package-archive');
  await post({ phase: 'artifact', ...result });
} else if (phase === 'test-done') {
  // What the emulator or simulator showed. A missing result means it never ran, and is said so.
  let test = { launched: false, device: '', detail: 'The emulator or simulator did not run, so the app was not started there.', screenshot: false };
  try { test = { ...test, ...JSON.parse(fs.readFileSync('.krossbuild/mobile/device-test.json', 'utf8')) }; } catch { /* keep the honest default */ }
  let shot;
  if (test.screenshot && process.env.KROSS_SHOT_URL && fs.existsSync('.krossbuild/mobile/device-shot.png')) {
    try { shot = await upload(process.env.KROSS_SHOT_URL, '.krossbuild/mobile/device-shot.png', 'image/png'); } catch { shot = undefined; }
  }
  // The iPhone simulator copy of the app, stored privately for the clickable cloud phone.
  let simApp;
  if (process.env.KROSS_SIM_URL && fs.existsSync('.[REDACTED]/mobile/simulator-app.zip')) {
    try { simApp = await upload(process.env.KROSS_SIM_URL, '.[REDACTED]/mobile/simulator-app.zip', 'application/zip'); } catch { simApp = undefined; }
  }
  let urls = [];
  try { urls = JSON.parse(process.env.KROSS_SCREEN_URLS || '[]'); } catch { urls = []; }
  const screens = [];
  for (const [index, screen] of (Array.isArray(test.screens) ? test.screens : []).slice(0, 6).entries()) {
    const entry = { route: String(screen.route || '').slice(0, 200), changed: !!screen.changed, opened: !!screen.opened, unverified: !!screen.unverified, detail: String(screen.detail || '').slice(0, 400) };
    const file = '.[REDACTED]/mobile/screen-shot-' + index + '.png';
    if (screen.shot && urls[index] && fs.existsSync(file)) {
      try { entry.shot = { index, ...await upload(urls[index], file, 'image/png') }; } catch { /* no picture claimed */ }
    }
    screens.push(entry);
  }
  await post({ phase: 'device-test', deviceTest: { launched: !!test.launched, device: String(test.device || '').slice(0, 120), detail: String(test.detail || '').slice(0, 900) }, ...(shot ? { shot } : {}), ...(simApp ? { simApp } : {}), ...(screens.length ? { screens } : {}) });
  await post({ phase: 'success', storeUploaded: false });
} else if (phase === 'success') {
  const root = '.krossbuild/mobile';
  const artifact = platform === 'android' ? root + '/android/app/build/outputs/bundle/release/app-release.aab' : root + '/build/App.ipa';
  const result = await upload(process.env.KROSS_UPLOAD_URL, artifact, 'application/octet-stream');
  await post({ phase: 'artifact', ...result });
  const ota = await upload(process.env.KROSS_OTA_UPLOAD_URL, root + '/ota.zip', 'application/zip');
  await post({ phase: 'success', ota, storeUploaded: platform === 'ios' ? !!process.env.KROSS_APPLE_P8 : !!process.env.KROSS_GOOGLE_PLAY_JSON });
} else {
  await post({ phase: 'failure', error: 'The cloud runner failed. Open the run for the exact build or store response.' });
}
