import { chromium } from 'file:///C:/Users/odyssey/Desktop/%E6%AF%95%E4%B8%9A%E8%AE%BE%E8%AE%A1/ragbase/frontend/node_modules/playwright/index.mjs';
import { mkdirSync } from 'fs';

const BASE = 'http://localhost:5174';
const OUT = 'C:/Users/odyssey/Desktop/毕业设计/ragbase/tmp/ui_kb_probe';
mkdirSync(OUT, { recursive: true });

const browser = await chromium.launch({ headless: true });
const context = await browser.newContext({
  viewport: { width: 1440, height: 900 },
  serviceWorkers: 'block',
});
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
  await page.waitForTimeout(2000);
  console.log('URL:', page.url());
  console.log('CARDS:', await page.locator('.kb-list-card').count());
  console.log('LIST BODY:\n' + (await page.locator('body').innerText()).slice(0, 1400));
  await page.screenshot({ path: `${OUT}/list_real.png` });

  if (await page.locator('.kb-list-card').count()) {
    await page.locator('.kb-list-card').first().click();
    await page.waitForTimeout(3000);
    console.log('DETAIL URL:', page.url());
    console.log('DETAIL BODY:\n' + (await page.locator('body').innerText()).slice(0, 2600));
    await page.screenshot({ path: `${OUT}/detail_real.png` });

    const searchTab = page.getByText('搜索测试', { exact: true }).first();
    if (await searchTab.count()) {
      await searchTab.click();
      await page.waitForTimeout(1000);
      await page.screenshot({ path: `${OUT}/search_real.png` });
      console.log('SEARCH BODY:\n' + (await page.locator('body').innerText()).slice(0, 2200));
    }

    await page.setViewportSize({ width: 390, height: 844 });
    await page.waitForTimeout(1000);
    await page.screenshot({ path: `${OUT}/detail_real_mobile.png`, fullPage: true });
    console.log('MOBILE BODY:\n' + (await page.locator('body').innerText()).slice(0, 1800));
  }
} catch (err) {
  console.error('ERR', err);
  console.log('BODY ERROR:\n' + (await page.locator('body').innerText()).slice(0, 800));
} finally {
  await browser.close();
}
