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

  const newBtn = page.getByRole('button', { name: '新建', exact: true }).first();
  if (await newBtn.count()) {
    await newBtn.click();
    await page.waitForTimeout(800);
    await page.screenshot({ path: `${OUT}/create_modal.png` });
    console.log('CREATE MODAL BODY:\n' + (await page.locator('body').innerText()).slice(-700));
    const closeBtn = page.getByRole('button', { name: '关闭', exact: true }).last();
    if (await closeBtn.count()) await closeBtn.click();
    await page.waitForTimeout(400);
  }

  await page.locator('.kb-list-card').first().click();
  await page.waitForTimeout(2500);
  const searchTab = page.getByText('搜索测试', { exact: true }).first();
  await searchTab.click();
  await page.waitForTimeout(700);
  const configBtn = page.getByRole('button', { name: /搜索配置/ }).first();
  if (await configBtn.count()) {
    await configBtn.click();
    await page.waitForTimeout(800);
    await page.screenshot({ path: `${OUT}/search_config_modal.png` });
    console.log('SEARCH CONFIG BODY:\n' + (await page.locator('body').innerText()).slice(-1100));
  }
} catch (err) {
  console.error('ERR', err);
  console.log('BODY ERROR:\n' + (await page.locator('body').innerText()).slice(-600));
} finally {
  await browser.close();
}
