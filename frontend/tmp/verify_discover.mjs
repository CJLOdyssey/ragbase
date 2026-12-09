import { createRequire } from 'node:module';
const require = createRequire('C:/Users/odyssey/Desktop/毕业设计/ragbase/frontend/package.json');
const { chromium } = require('playwright');

const BASE = 'http://localhost:5174';
const browser = await chromium.launch({ headless: true });
const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });

try {
  await page.goto(BASE, { waitUntil: 'networkidle', timeout: 30000 });
  console.log('URL after load:', page.url());
  const hasLogin = await page.locator('#login-email').count();
  console.log('login field:', hasLogin);
  if (hasLogin) {
    await page.fill('#login-email', 'admin@example.com');
    await page.fill('#login-password', 'admin123');
    await page.locator('#login-password').press('Enter');
    await page.waitForTimeout(2500);
  }
  console.log('URL after login:', page.url());
  console.log('body start:\n' + (await page.locator('body').innerText()).slice(0, 900));
  console.log('buttons:', JSON.stringify((await page.locator('button').allTextContents()).filter(Boolean).slice(0, 60)));
} catch (err) {
  console.error('ERR', err);
  try { console.log('body:', (await page.locator('body').innerText()).slice(0, 500)); } catch {}
} finally {
  await browser.close();
}
