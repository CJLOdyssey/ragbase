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
  await page.waitForTimeout(2500);
  console.log('DETAIL URL', page.url());

  // 1) 宽屏配置 Tab 应可见，并能看到分块配置卡
  const configTab = page.getByRole('tab', { name: '配置' });
  console.log('CONFIG TAB COUNT', await configTab.count());
  if (await configTab.count()) {
    await configTab.click();
    await page.waitForTimeout(800);
    console.log('CONFIG PANEL HAS CHUNK', (await page.locator('body').innerText()).includes('分块配置'));
    await page.screenshot({ path: `${OUT}/config_chunking_wide.png`, fullPage: true });
    await page.getByRole('tab', { name: '数据集' }).click();
    await page.waitForTimeout(600);
  }

  // 2) 行菜单应出现建立索引/重试/分块入口
  const row = page.locator('.kb-ds-table tbody tr').first();
  const rowId = (await row.getAttribute('data-testid'))?.replace('knowledge_item-item-', '');
  if (rowId) {
    await page.getByTestId(`more-${rowId}`).click();
    await page.waitForTimeout(300);
    const menuText = await page.locator('[role="menu"]').innerText();
    console.log('ROW MENU TEXT:', JSON.stringify(menuText));
    await page.screenshot({ path: `${OUT}/row_menu_after.png` });
    await page.keyboard.press('Escape');
  }

  // 3) 搜索测试配置：topK / 结果过滤
  const searchTab = page.getByRole('tab', { name: '搜索测试' });
  console.log('SEARCH TAB COUNT', await searchTab.count());
  if (await searchTab.count()) {
    await searchTab.click();
    await page.waitForTimeout(700);
    await page.getByRole('button', { name: '搜索配置' }).click();
    await page.waitForTimeout(400);
    await page.getByRole('tab', { name: '搜索过滤' }).click();
    await page.waitForTimeout(300);
    const configText = await page.locator('body').innerText();
    console.log('SEARCH CONFIG HAS TOPK', configText.includes('召回数量'));
    console.log('SEARCH CONFIG HAS FILTER', configText.includes('结果过滤'));
    await page.screenshot({ path: `${OUT}/search_config_after.png` });
    await page.getByRole('button', { name: '关闭' }).first().click();
    await page.waitForTimeout(300);
  }

  // 4) 创建弹窗高级设置
  await page.goto(`${BASE}/knowledge-bases`, { waitUntil: 'networkidle', timeout: 30000 });
  await page.waitForTimeout(1200);
  await page.getByRole('button', { name: '新建', exact: true }).first().click();
  await page.waitForTimeout(500);
  const advanced = page.getByRole('button', { name: /高级设置/ });
  console.log('ADVANCED COUNT', await advanced.count());
  if (await advanced.count()) {
    await advanced.click();
    await page.waitForTimeout(300);
    const modalText = await page.locator('body').innerText();
    console.log('CREATE MODAL HAS CHUNK SIZE', modalText.includes('分块大小'));
    await page.screenshot({ path: `${OUT}/create_advanced.png` });
  }
  await page.keyboard.press('Escape');
  await page.waitForTimeout(300);

  // 5) 移动端数据集不应再出现“启用”残影
  await page.goto(`${BASE}/knowledge-bases`, { waitUntil: 'networkidle', timeout: 30000 });
  await page.waitForTimeout(1000);
  await page.locator('.kb-list-card').first().click();
  await page.waitForTimeout(2000);
  await page.setViewportSize({ width: 390, height: 844 });
  await page.waitForTimeout(900);
  const tableText = await page.locator('.kb-ds-table tbody').innerText();
  console.log('MOBILE TABLE HAS ENABLE', tableText.includes('启用'));
  console.log('MOBILE TABLE TEXT', JSON.stringify(tableText.slice(0, 300)));
  await page.screenshot({ path: `${OUT}/dataset_mobile_after.png`, fullPage: true });
} catch (err) {
  console.error('ERR', err);
  console.log('BODY', (await page.locator('body').innerText()).slice(0, 1200));
} finally {
  await browser.close();
}
