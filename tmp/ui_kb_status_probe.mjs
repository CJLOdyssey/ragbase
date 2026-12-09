import { chromium } from 'file:///C:/Users/odyssey/Desktop/%E6%AF%95%E4%B8%9A%E8%AE%BE%E8%AE%A1/ragbase/frontend/node_modules/playwright/index.mjs';
const BASE = 'http://localhost:5174';
const browser = await chromium.launch({ headless: true });
const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
try {
  await page.goto(`${BASE}/knowledge-bases`, { waitUntil: 'networkidle', timeout: 45000 });
  if (await page.locator('#login-email').count()) {
    await page.fill('#login-email', 'admin@example.com');
    await page.fill('#login-password', 'admin123');
    await page.locator('#login-password').press('Enter');
    await page.waitForTimeout(3000);
  }
  await page.goto(`${BASE}/knowledge-bases`, { waitUntil: 'networkidle', timeout: 30000 });
  await page.waitForTimeout(1000);
  console.log('LIST CARDS TEXT', (await page.locator('.kb-list-card').first().innerText()));
  await page.locator('.kb-list-card').first().click();
  await page.waitForTimeout(2000);
  console.log('STATUS COUNT', await page.locator('.kb-ds-status').count());
  console.log('TABLE TEXT', (await page.locator('.kb-ds-table tbody').innerText()).slice(0, 700));
} finally {
  await browser.close();
}
