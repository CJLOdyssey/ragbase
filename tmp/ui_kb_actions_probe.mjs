import { chromium } from 'file:///C:/Users/odyssey/Desktop/%E6%AF%95%E4%B8%9A%E8%AE%BE%E8%AE%A1/ragbase/frontend/node_modules/playwright/index.mjs';
import { mkdirSync } from 'fs';

const BASE = 'http://localhost:5174';
const OUT = 'C:/Users/odyssey/Desktop/毕业设计/ragbase/tmp/ui_kb_probe';
mkdirSync(OUT, { recursive: true });

const browser = await chromium.launch({ headless: true });
const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, serviceWorkers: 'block' });
const page = await context.newPage();

try {
  await page.goto(`${BASE}/knowledge-bases`, { waitUntil: 'networkidle', timeout: 45000 });
  if (await page.locator('#login-email').count()) {
    await page.fill('#login-email', 'admin@example.com');
    await page.fill('#login-password', 'admin123');
    await page.locator('#login-password').press('Enter');
    await page.waitForTimeout(3000);
  }
  await page.goto(`${BASE}/knowledge-bases`, { waitUntil: 'networkidle', timeout: 30000 });
  await page.waitForTimeout(1500);
  await page.locator('.kb-list-card').first().click();
  await page.waitForTimeout(2500);

  await page.setViewportSize({ width: 390, height: 844 });
  await page.waitForTimeout(800);
  await page.screenshot({ path: `${OUT}/dataset_mobile.png`, fullPage: true });

  const firstRow = page.locator('.kb-ds-table tbody tr').first();
  if (await firstRow.count()) {
    await firstRow.click();
    await page.waitForTimeout(1200);
    await page.screenshot({ path: `${OUT}/preview_mobile.png`, fullPage: false });
    console.log('PREVIEW BODY:\n' + (await page.locator('body').innerText()).slice(-1200));
    await page.keyboard.press('Escape');
    await page.waitForTimeout(500);
  }

  await page.setViewportSize({ width: 1440, height: 900 });
  await page.waitForTimeout(500);
  const moreBtn = page.locator('.kb-ds-more button').first();
  if (await moreBtn.count()) {
    await moreBtn.click();
    await page.waitForTimeout(500);
    await page.screenshot({ path: `${OUT}/row_menu.png` });
    console.log('MENU ITEM TEXTS:', JSON.stringify(await page.locator('body').innerText()).slice(-500));
  }
} catch (err) {
  console.error('ERR', err);
  console.log('BODY ERROR:\n' + (await page.locator('body').innerText()).slice(-600));
} finally {
  await browser.close();
}
