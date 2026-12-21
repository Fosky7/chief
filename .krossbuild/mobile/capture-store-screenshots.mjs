import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { chromium } from '@playwright/test';
const root = path.resolve('.krossbuild/mobile');
const config = JSON.parse(process.env.KROSS_CONFIG || '{}');
const platform = process.env.KROSS_PLATFORM;
const sizes = platform === 'ios' ? [{ width: 1290, height: 2796, folder: 'iPhone 6.7' }, { width: 1242, height: 2688, folder: 'iPhone 6.5' }] : [{ width: 1080, height: 1920, folder: 'phoneScreenshots' }];
const server = spawn(process.execPath, [path.join(root, 'node_modules/serve/build/main.js'), path.resolve('dist'), '-l', '4173'], { stdio: 'ignore' });
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
try {
  await sleep(1200);
  const browser = await chromium.launch({ headless: true });
  for (const size of sizes) {
    const page = await browser.newPage({ viewport: { width: Math.min(size.width, 430), height: Math.min(size.height, 900) }, deviceScaleFactor: 1 });
    await page.goto('http://127.0.0.1:4173', { waitUntil: 'domcontentloaded', timeout: 30000 });
    await sleep(1500);
    const raw = path.join(root, 'raw-' + size.width + '.png');
    await page.screenshot({ path: raw });
    const image = fs.readFileSync(raw).toString('base64');
    const callout = String(config.metadata.subtitle || config.appName).replace(/[<>&"]/g, '');
    await page.setViewportSize(size);
    await page.setContent('<!doctype html><html><body style="margin:0;background:#101418;color:white;font-family:Arial;display:flex;flex-direction:column;align-items:center;box-sizing:border-box;padding:70px 30px;width:' + size.width + 'px;height:' + size.height + 'px"><h1 style="font-size:' + Math.round(size.width / 13) + 'px;text-align:center;max-width:90%">' + callout + '</h1><div style="margin-top:50px;border:12px solid #323a44;border-radius:50px;overflow:hidden;box-shadow:0 30px 80px #0008"><img style="display:block;width:' + Math.round(size.width * .82) + 'px;height:' + Math.round(size.height * .68) + 'px;object-fit:cover;object-position:top" src="data:image/png;base64,' + image + '"></div></body></html>');
    const destination = platform === 'ios' ? path.join(root, 'fastlane/screenshots/en-US', size.folder + '.png') : path.join(root, 'fastlane/metadata/android/en-US/images/phoneScreenshots', size.width + '.png');
    fs.mkdirSync(path.dirname(destination), { recursive: true });
    await page.screenshot({ path: destination });
    await page.close();
  }
  await browser.close();
} finally { server.kill(); }
