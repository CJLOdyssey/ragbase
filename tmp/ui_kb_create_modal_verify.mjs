import { chromium } from 'file:///C:/Users/odyssey/Desktop/%E6%AF%95%E4%B8%9A%E8%AE%BE%E8%AE%A1/ragbase/frontend/node_modules/playwright/index.mjs';
import { mkdirSync } from 'fs';

const BASE = 'http://localhost:5174';
const OUT = 'C:/Users/odyssey/Desktop/毕业设计/ragbase/tmp/ui_kb_probe_after';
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
    await page.goto(`${BASE}/knowledge-bases`, { waitUntil: 'networkidle', timeout: 30000 });
  }
  await page.waitForTimeout(1200);
  await page.getByRole('button', { name: '新建', exact: true }).first().click();
  await page.waitForTimeout(600);

  const body = await page.locator('body').innerText();
  console.log('HAS TEXT MODEL', body.includes('文本理解模型'));
  console.log('HAS IMAGE MODEL', body.includes('图片理解模型'));
  console.log('HAS ADVANCED', body.includes('高级设置'));

  await page.evaluate(() => document.documentElement.classList.remove('dark'));
  await page.waitForTimeout(150);
  await page.screenshot({ path: `${OUT}/create_modal_previous_light.png`, fullPage: true });
} finally {
  await browser.close();
}
