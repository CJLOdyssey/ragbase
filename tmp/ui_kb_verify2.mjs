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
  }
  await page.goto(`${BASE}/knowledge-bases`, { waitUntil: 'networkidle', timeout: 30000 });
  await page.waitForTimeout(1200);

  await page.getByRole('button', { name: '新建', exact: true }).first().click();
  await page.waitForTimeout(500);
  console.log('CREATE MODAL', (await page.locator('body').innerText()).includes('创建知识库'));
  await page.getByRole('button', { name: /高级设置/ }).click();
  await page.waitForTimeout(300);
  console.log('CREATE HAS CHUNK', (await page.locator('body').innerText()).includes('分块大小'));
  await page.screenshot({ path: `${OUT}/create_advanced.png` });
  await page.keyboard.press('Escape');
  await page.waitForTimeout(500);

  await page.locator('.kb-list-card').first().click();
  await page.waitForTimeout(2000);
  await page.setViewportSize({ width: 390, height: 844 });
  await page.waitForTimeout(900);
  const tableText = await page.locator('.kb-ds-table tbody').innerText();
  console.log('MOBILE TABLE HAS ENABLE', tableText.includes('启用'));
  console.log('MOBILE TABLE TEXT', JSON.stringify(tableText.slice(0, 220)));
  await page.screenshot({ path: `${OUT}/dataset_mobile_after.png`, fullPage: true });
} catch (err) {
  console.error('ERR', err);
  console.log('BODY', (await page.locator('body').innerText()).slice(0, 800));
} finally {
  await browser.close();
}
