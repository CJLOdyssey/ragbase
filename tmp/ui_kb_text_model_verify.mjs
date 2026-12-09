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

async function login() {
  await page.goto(`${BASE}/knowledge-bases`, { waitUntil: 'networkidle', timeout: 45000 });
  if (await page.locator('#login-email').count()) {
    await page.fill('#login-email', 'admin@example.com');
    await page.fill('#login-password', 'admin123');
    await page.locator('#login-password').press('Enter');
    await page.waitForTimeout(3000);
  }
  await page.goto(`${BASE}/knowledge-bases`, { waitUntil: 'networkidle', timeout: 30000 });
  await page.waitForTimeout(1500);
}

try {
  await login();
  await page.locator('.kb-list-card').first().click();
  await page.waitForTimeout(2200);
  console.log('DETAIL URL', page.url());

  console.log('CONFIG TAB COUNT', await page.getByRole('tab', { name: '配置' }).count());
  console.log('TEXT MODEL COUNT', await page.getByText('文本理解模型').count());
  console.log('FOLLOW CHAT COUNT', await page.getByText('跟随对话模型').count());

  await page.screenshot({ path: `${OUT}/detail_text_model_after.png`, fullPage: true });

  const sidebar = page.locator('.kb-workbench-side');
  console.log('SIDEBAR VISIBLE', await sidebar.isVisible());
  await sidebar.screenshot({ path: `${OUT}/sidebar_text_model_after.png` }).catch(() => {});

  await page.goto(`${BASE}/knowledge-bases/${page.url().split('/').pop().split('?')[0]}?tab=config`, {
    waitUntil: 'networkidle',
    timeout: 30000,
  });
  await page.waitForTimeout(1200);
  console.log('CONFIG URL ACTIVE DATASET', await page.getByRole('tab', { name: '数据集' }).getAttribute('aria-selected'));
} finally {
  await browser.close();
}
