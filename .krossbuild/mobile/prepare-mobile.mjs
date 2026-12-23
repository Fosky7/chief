import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
const root = path.resolve('.krossbuild/mobile');
const config = JSON.parse(process.env.KROSS_CONFIG || '{}');
const platform = process.env.KROSS_PLATFORM;
if (!['android','ios'].includes(platform)) throw new Error('Unsupported platform');
const source = path.resolve(process.argv[2] || 'dist');
if (!fs.existsSync(path.join(source, 'index.html'))) throw new Error('The static web build has no index.html');
fs.mkdirSync(root, { recursive: true });
fs.writeFileSync(path.join(root, 'package.json'), JSON.stringify({
  private: true, type: 'module',
  dependencies: {
    '@capacitor/core': '9.1.1', '@capacitor/cli': '9.1.1',
    ['@capacitor/' + platform]: '9.1.1', '@capgo/capacitor-updater': '^9.0.6',
    ...(config.privacy?.usesCameraOrMicrophone ? { '@capacitor/camera': '^9.0.0' } : {}),
    ...(config.privacy?.collectsPreciseLocation ? { '@capacitor/geolocation': '^9.0.0' } : {}),
    ...(config.privacy?.usesPushNotifications ? { '@capacitor/push-notifications': '^9.0.0' } : {}),
    ...(config.privacy?.usesBiometrics ? { 'capacitor-native-biometric': '^4.2.2' } : {}),
    ...(config.privacy?.storesWalletSecrets ? { 'capacitor-secure-storage-plugin': '^0.15.0' } : {})
  },
  devDependencies: { '@playwright/test': '^1.58.0', 'serve': '^14.2.4', '@resvg/resvg-js': '2.6.2' }
}, null, 2));
fs.writeFileSync(path.join(root, 'capacitor.config.json'), JSON.stringify({
  appId: config.appId, appName: config.appName, webDir: 'www',
  android: { allowMixedContent: false }, ios: { contentInset: 'automatic' },
  plugins: { CapacitorUpdater: { autoUpdate: false, appReadyTimeout: 10000 } }
}, null, 2));
if (process.argv.includes('--config-only')) process.exit(0);
const inspect = (directory) => {
  for (const name of fs.readdirSync(directory)) {
    const file = path.join(directory, name);
    const stat = fs.lstatSync(file);
    if (stat.isSymbolicLink()) throw new Error('Symbolic links cannot enter the mobile bundle: ' + name);
    if (/^(?:\.env(?:\..*)?|\.git|\.jj|node_modules)$|\.(?:p8|p12|pem|key|jks|keystore|mobileprovision)$/i.test(name)) throw new Error('Private or non-web files cannot enter the mobile bundle: ' + name);
    if (stat.isDirectory()) inspect(file);
    else if (!stat.isFile()) throw new Error('Only ordinary web assets can enter the mobile bundle.');
  }
};
inspect(source);
const www = path.join(root, 'www');
fs.rmSync(www, { recursive: true, force: true });
fs.cpSync(source, www, { recursive: true, dereference: false });
const nativeFingerprint = config.nativeFingerprints[platform];
// What these pages are, so an installed app can tell when it already has the offered version.
const pagesId = String(config.sourceFingerprint || '');
fs.writeFileSync(path.join(www, 'kross-ota.js'), `(() => {
  const PAGES = ${JSON.stringify(pagesId)};
  const run = async () => {
    const capacitor = window.Capacitor;
    const updater = capacitor && capacitor.Plugins && capacitor.Plugins.CapacitorUpdater;
    if (!capacitor || !capacitor.isNativePlatform || !capacitor.isNativePlatform() || !updater) return;
    try {
      await updater.notifyAppReady();
      const query = new URLSearchParams({ projectId: ${JSON.stringify(config.projectId)}, platform: ${JSON.stringify(platform)}, nativeFingerprint: ${JSON.stringify(nativeFingerprint)} });
      // One private random ID keeps this installation in the same gradual-delivery group.
      try {
        let installation = localStorage.getItem('kross-installation-id');
        if (!installation || !/^[0-9a-f-]{36}$/.test(installation)) {
          installation = 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (letter) => {
            const value = Math.floor(Math.random() * 16);
            return (letter === 'x' ? value : (value & 3) | 8).toString(16);
          });
          localStorage.setItem('kross-installation-id', installation);
        }
        query.set('installationId', installation);
      } catch (_) { /* Full releases still work when storage is unavailable. */ }
      const response = await fetch(${JSON.stringify(config.otaUrl)} + '?' + query);
      if (!response.ok) return;
      const update = await response.json();
      if (!update.url || !update.id || update.nativeFingerprint !== ${JSON.stringify(nativeFingerprint)}) return;
      // These pages are already the offered version.
      if (PAGES && update.source === PAGES) return;
      // Downloaded on an earlier start: use it. One that failed to start is never tried again.
      const listed = await updater.list().catch(() => null);
      const have = listed && Array.isArray(listed.bundles) ? listed.bundles.find((bundle) => bundle.version === update.id) : null;
      if (have && have.status === 'error') return;
      const bundle = have || await updater.download({ url: update.url, version: update.id });
      // Used from the next start, never in the middle of what someone is doing.
      if (bundle && bundle.id) await updater.next({ id: bundle.id });
    } catch (_) { /* Keep the installed pages working; try again next start. */ }
  };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', run, { once: true }); else run();
})();`);
const indexPath = path.join(www, 'index.html');
let html = fs.readFileSync(indexPath, 'utf8');
html = html.replace(/<base\b[^>]*>/gi, '');
if (!html.includes('kross-ota.js')) html = html.replace(/<\/body>/i, '<script src="/kross-ota.js"></script></body>');
fs.writeFileSync(indexPath, html);
// An update for installed apps needs only the pages.
if (process.argv.includes('--web-only')) process.exit(0);
const metadata = config.metadata || {};
const androidText = path.join(root, 'fastlane/metadata/android/en-US');
fs.mkdirSync(androidText, { recursive: true });
const androidFiles = { 'title.txt': metadata.title, 'short_description.txt': metadata.subtitle, 'full_description.txt': metadata.description, 'whatsnew.txt': metadata.releaseNotes };
for (const [name, value] of Object.entries(androidFiles)) fs.writeFileSync(path.join(androidText, name), String(value || '').slice(0, name === 'short_description.txt' ? 80 : 4000));
const appleMeta = path.join(root, 'fastlane/metadata/en-US');
fs.mkdirSync(appleMeta, { recursive: true });
for (const [name, value] of Object.entries({ 'name.txt': metadata.title, 'subtitle.txt': metadata.subtitle, 'description.txt': metadata.description, 'keywords.txt': metadata.keywords, 'release_notes.txt': metadata.releaseNotes, 'promotional_text.txt': metadata.promotionalText, 'support_url.txt': metadata.supportUrl, 'privacy_url.txt': metadata.privacyUrl })) fs.writeFileSync(path.join(appleMeta, name), String(value || ''));
fs.mkdirSync(path.join(root, 'fastlane'), { recursive: true });
fs.copyFileSync(path.join(root, 'Fastfile'), path.join(root, 'fastlane/Fastfile'));
const cli = path.join(root, 'node_modules/@capacitor/cli/bin/capacitor');
const added = spawnSync(process.execPath, [cli, 'add', platform], { cwd: root, stdio: 'inherit' });
if (added.status !== 0) process.exit(added.status || 1);
const synced = spawnSync(process.execPath, [cli, 'sync', platform], { cwd: root, stdio: 'inherit' });
if (synced.status !== 0) process.exit(synced.status || 1);
if (platform === 'android') {
  const gradlePath = path.join(root, 'android/app/build.gradle');
  let gradle = fs.readFileSync(gradlePath, 'utf8');
  gradle = gradle.replace(/versionCode\s+\d+/, 'versionCode ' + Number(config.buildNumber)).replace(/versionName\s+"[^"]+"/, 'versionName "' + config.versionName + '"');
  gradle += "\n// Read signing credentials only from the cloud runner's secret environment.\nandroid {\n    signingConfigs {\n        krossRelease {\n            storeFile file('../../upload.jks')\n            storePassword System.getenv('KROSS_ANDROID_STORE_PASSWORD')\n            keyAlias 'upload'\n            keyPassword System.getenv('KROSS_ANDROID_KEY_PASSWORD')\n        }\n    }\n    buildTypes {\n        release {\n            signingConfig signingConfigs.krossRelease\n            // A website shell gains nothing from code shrinking, and shrinking can remove what the app needs to start.\n            minifyEnabled false\n            shrinkResources false\n        }\n    }\n}\n";
  fs.writeFileSync(gradlePath, gradle);
  const manifestPath = path.join(root, 'android/app/src/main/AndroidManifest.xml');
  let manifest = fs.readFileSync(manifestPath, 'utf8');
  const permissions = [];
  if (config.privacy?.usesCameraOrMicrophone) permissions.push('android.permission.CAMERA', 'android.permission.RECORD_AUDIO');
  if (config.privacy?.collectsPreciseLocation) permissions.push('android.permission.ACCESS_FINE_LOCATION');
  if (config.privacy?.usesPushNotifications) permissions.push('android.permission.POST_NOTIFICATIONS');
  if (config.privacy?.usesBiometrics) permissions.push('android.permission.USE_BIOMETRIC');
  const declarations = permissions.filter((name) => !manifest.includes(name)).map((name) => '<uses-permission android:name="' + name + '" />').join('\n');
  if (declarations) manifest = manifest.replace(/<application\b/, declarations + '\n<application');
  fs.writeFileSync(manifestPath, manifest);
} else {
  const plistPath = path.join(root, 'ios/App/App/Info.plist');
  let plist = fs.readFileSync(plistPath, 'utf8');
  const purposes = [];
  if (config.privacy?.usesCameraOrMicrophone) purposes.push(['NSCameraUsageDescription', 'Camera access is used by app features you choose.'], ['NSMicrophoneUsageDescription', 'Microphone access is used by app features you choose.']);
  if (config.privacy?.collectsPreciseLocation) purposes.push(['NSLocationWhenInUseUsageDescription', 'Location is used by app features you choose.']);
  if (config.privacy?.usesBiometrics) purposes.push(['NSFaceIDUsageDescription', 'Biometric unlock protects your app account.']);
  const entries = purposes.filter(([key]) => !plist.includes('<key>' + key + '</key>')).map(([key, value]) => '<key>' + key + '</key><string>' + value + '</string>').join('\n');
  if (entries) plist = plist.replace(/<\/dict>\s*<\/plist>/, entries + '</dict></plist>');
  fs.writeFileSync(plistPath, plist);
}
