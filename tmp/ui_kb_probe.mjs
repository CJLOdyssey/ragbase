import { chromium } from 'file:///C:/Users/odyssey/Desktop/%E6%AF%95%E4%B8%9A%E8%AE%BE%E8%AE%A1/ragbase/frontend/node_modules/playwright/index.mjs';
import { mkdirSync } from 'fs';

const BASE = 'http://localhost:5174';
const OUT = 'C:/Users/odyssey/Desktop/毕业设计/ragbase/tmp/ui_kb_probe';
mkdirSync(OUT, { recursive: true });

const browser = await chromium.launch({ headless: true });
const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
page.on('console', (msg) => {
  if (msg.type() === 'error') console.log('[console.error]', msg.text().slice(0, 200));
});

try {
  await page.goto(`${BASE}/knowledge-bases`, { waitUntil: 'networkidle', timeout: 45000 });
  console.log('URL after load:', page.url());
  const hasLogin = await page.locator('#login-email').count();
  console.log('login field:', hasLogin);
  if (hasLogin) {
    await page.fill('#login-email', 'admin@example.com');
    await page.fill('#login-password', 'admin123');
    await page.locator('#login-password').press('Enter');
    await page.waitForTimeout(3000);
  }
  console.log('URL after login:', page.url());
  await page.waitForTimeout(1500);
  console.log('BODY LIST:\n' + (await page.locator('body').innerText()).slice(0, 1600));
  await page.screenshot({ path: `${OUT}/list.png`, fullPage: false });

  const cards = page.locator('[data-testid="kb-card"], .kb-card');
  console.log('cards:', await cards.count());
  if (await cards.count()) {
    await cards.first().click();
    await page.waitForTimeout(3000);
    console.log('URL after open:', page.url());
    console.log('BODY DETAIL:\n' + (await page.locator('body').innerText()).slice(0, 2400));
    await page.screenshot({ path: `${OUT}/detail.png`, fullPage: false });
  }

  await page.setViewportSize({ width: 390, height: 844 });
  await page.waitForTimeout(800);
  console.log('BODY MOBILE:\n' + (await page.locator('body').innerText()).slice(0, 1600));
  await page.screenshot({ path: `${OUT}/detail_mobile.png`, fullPage: false });
} catch (err) {
  console.error('ERR', err);
  console.log('BODY ERROR:\n' + (await page.locator('body').innerText()).slice(0, 800));
} finally {
  await browser.close();
}
