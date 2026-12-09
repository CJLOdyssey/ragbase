import { createRequire } from 'node:module';
const require = createRequire('C:/Users/odyssey/Desktop/毕业设计/ragbase/frontend/package.json');
const { chromium } = require('playwright');

const browser = await chromium.launch({ headless: true });
const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
const login = async () => {
  await page.goto('http://localhost:5174/', { waitUntil: 'networkidle' });
  if (await page.locator('#login-email').count()) {
    await page.fill('#login-email', 'admin@example.com');
    await page.fill('#login-password', 'admin123');
    await page.locator('#login-password').press('Enter');
    await page.waitForTimeout(2000);
  }
};
await login();
console.log('trigger count', await page.locator('[data-ai="userMenu.trigger"]').count());
await page.locator('[data-ai="userMenu.trigger"]').first().click();
await page.waitForTimeout(500);
console.log('menu text:\n' + (await page.locator('body').innerText()).slice(-800));
console.log('visible buttons:', JSON.stringify((await page.locator('button:visible').allTextContents()).filter(Boolean)));
await page.screenshot({ path: 'C:/Users/odyssey/Desktop/毕业设计/ragbase/tmp/verification/menu.png' });
await browser.close();
