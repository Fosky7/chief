import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';

const root = path.resolve('.krossbuild/mobile');
const repo = process.cwd();
const config = JSON.parse(process.env.KROSS_CONFIG || '{}');
const platform = process.env.KROSS_PLATFORM;
if (!['android', 'ios'].includes(platform)) throw new Error('Unsupported platform');

const escape = (value) => String(value).replace(/[&<>"']/g, (letter) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&apos;' }[letter]));
const colour = (value) => typeof value === 'string' && /^#[0-9a-f]{6}$/i.test(value) ? value : null;
const regularFile = (file) => fs.existsSync(file) && !fs.lstatSync(file).isSymbolicLink() && fs.statSync(file).isFile();

const names = ['icon-1024.png', 'icon-512.png', 'android-chrome-512x512.png', 'icon.png', 'logo.png', 'apple-touch-icon.png', 'favicon.svg', 'logo.svg', 'favicon.png'];
const candidates = [
  'mobile/assets/icon.svg',
  ...names.map((name) => 'public/' + name),
  ...names.map((name) => 'dist/' + name),
];
const source = candidates.map((file) => path.join(repo, file)).find(regularFile) || null;
const isSvg = !source || path.extname(source).toLowerCase() === '.svg';
const rawSvg = source && isSvg ? fs.readFileSync(source, 'utf8') : null;
// Brand artwork must be self-contained: never read remote/private resources.
if (rawSvg && /<!DOCTYPE|<!ENTITY|(?:href|xlink:href)\s*=\s*['"](?!#|data:image\/)|url\(\s*['"]?(?!#)/i.test(rawSvg)) {
  throw new Error('The phone icon SVG must be self-contained, without external images or fonts.');
}
const background = colour(rawSvg?.match(/#[0-9a-f]{6}\b/i)?.[0]) || '#334155';
const label = String(config.appName || 'App').trim() || 'App';
const initial = Array.from(label)[0]?.toUpperCase() || 'A';
const svgText = rawSvg || '<svg xmlns="http://www.w3.org/2000/svg" width="1024" height="1024" viewBox="0 0 1024 1024"><title>' + escape(label) + ' launcher icon</title><rect width="1024" height="1024" rx="180" fill="' + background + '"/><text x="512" y="690" text-anchor="middle" font-family="sans-serif" font-size="620" font-weight="700" fill="#ffffff">' + escape(initial) + '</text></svg>';

const require = createRequire(path.join(root, 'package.json'));
const { Resvg } = require('@resvg/resvg-js');
const render = (svg, size) => new Resvg(svg, { fitTo: { mode: 'width', value: size }, font: { loadSystemFonts: true } }).render().asPng();
const basePng = isSvg ? render(svgText, 1024) : fs.readFileSync(source);
const compose = (data, inset, bg = '') => '<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" width="1024" height="1024" viewBox="0 0 1024 1024">' + (bg ? '<rect width="1024" height="1024" fill="' + bg + '"/>' : '') + '<image x="' + inset + '" y="' + inset + '" width="' + (1024 - inset * 2) + '" height="' + (1024 - inset * 2) + '" preserveAspectRatio="xMidYMid meet" xlink:href="data:image/png;base64,' + data.toString('base64') + '"/></svg>';
const fullSvg = compose(basePng, 0, background);
const adaptiveSvg = compose(basePng, 160);

if (platform === 'android') {
  const res = path.join(root, 'android/app/src/main/res');
  fs.mkdirSync(path.join(res, 'values'), { recursive: true });
  fs.writeFileSync(path.join(res, 'values/ic_launcher_background.xml'), '<?xml version="1.0" encoding="utf-8"?>\n<resources>\n    <color name="ic_launcher_background">' + background + '</color>\n</resources>\n');
  const adaptiveXml = '<?xml version="1.0" encoding="utf-8"?>\n<adaptive-icon xmlns:android="http://schemas.android.com/apk/res/android">\n    <background android:drawable="@color/ic_launcher_background"/>\n    <foreground android:drawable="@mipmap/ic_launcher_foreground"/>\n</adaptive-icon>\n';
  fs.mkdirSync(path.join(res, 'mipmap-anydpi-v26'), { recursive: true });
  fs.writeFileSync(path.join(res, 'mipmap-anydpi-v26/ic_launcher.xml'), adaptiveXml);
  fs.writeFileSync(path.join(res, 'mipmap-anydpi-v26/ic_launcher_round.xml'), adaptiveXml);
  for (const stale of ['drawable/ic_launcher_background.xml', 'drawable-v24/ic_launcher_foreground.xml']) {
    fs.rmSync(path.join(res, stale), { force: true });
  }
  const densities = [
    { dir: 'mipmap-mdpi', legacy: 48, foreground: 108 },
    { dir: 'mipmap-hdpi', legacy: 72, foreground: 162 },
    { dir: 'mipmap-xhdpi', legacy: 96, foreground: 216 },
    { dir: 'mipmap-xxhdpi', legacy: 144, foreground: 324 },
    { dir: 'mipmap-xxxhdpi', legacy: 192, foreground: 432 },
  ];
  for (const { dir, legacy, foreground } of densities) {
    const folder = path.join(res, dir);
    fs.mkdirSync(folder, { recursive: true });
    const icon = render(fullSvg, legacy);
    fs.writeFileSync(path.join(folder, 'ic_launcher.png'), icon);
    fs.writeFileSync(path.join(folder, 'ic_launcher_round.png'), icon);
    fs.writeFileSync(path.join(folder, 'ic_launcher_foreground.png'), render(adaptiveSvg, foreground));
  }
} else {
  const appiconset = path.join(root, 'ios/App/App/Assets.xcassets/AppIcon.appiconset');
  fs.mkdirSync(appiconset, { recursive: true });
  for (const entry of fs.readdirSync(appiconset)) {
    if (entry.toLowerCase().endsWith('.png')) fs.rmSync(path.join(appiconset, entry), { force: true });
  }
  fs.writeFileSync(path.join(appiconset, 'AppIcon-512@2x.png'), render(fullSvg, 1024));
  fs.writeFileSync(path.join(appiconset, 'Contents.json'), JSON.stringify({
    images: [{ filename: 'AppIcon-512@2x.png', idiom: 'universal', platform: 'ios', size: '1024x1024' }],
    info: { author: 'xcode', version: 1 },
  }, null, 2) + '\n');
}
console.log('Branded launcher icons ready for ' + platform + ' (' + (source ? path.relative(repo, source) : 'monogram') + ').');
