import { createRequire } from 'node:module';
import fs from 'node:fs';
const require = createRequire('C:/Users/odyssey/Desktop/毕业设计/ragbase/frontend/package.json');
const { chromium } = require('playwright');

const BASE = 'http://localhost:5174';
const OUT = 'C:/Users/odyssey/Desktop/毕业设计/ragbase/tmp/verification';
const browser = await chromium.launch({ headless: true });
const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
const result = {};

const sleep = (ms) => page.waitForTimeout(ms);
async function snap(name) {
  await page.screenshot({ path: `${OUT}/${name}.png` });
}
function pick(text, needle, before = 40, after = 220) {
  const i = text.indexOf(needle);
  if (i < 0) return null;
  return text.slice(Math.max(0, i - before), Math.min(text.length, i + after)).replace(/\s+/g, ' ');
}

try {
  await page.goto(BASE, { waitUntil: 'networkidle', timeout: 30000 });
  if (await page.locator('#login-email').count()) {
    await page.fill('#login-email', 'admin@example.com');
    await page.fill('#login-password', 'admin123');
    await page.locator('#login-password').press('Enter');
    await sleep(2200);
  }
  result.loggedIn = (await page.locator('#login-email').count()) === 0;

  // 知识库
  await page.getByRole('navigation').getByRole('button', { name: '知识库', exact: true }).click();
  await sleep(1200);
  await snap('01_knowledge_bases');
  const kbText = await page.locator('body').innerText();
  result.kb = {
    hasSummaryTotal: kbText.includes('知识库总数'),
    hasIndexedRate: kbText.includes('索引率'),
    countText: pick(kbText, '知识库', 0, 160),
    hasCreate: kbText.includes('新建知识库'),
  };

  // 检索记录
  await page.getByRole('navigation').getByRole('button', { name: '检索记录', exact: true }).click();
  await sleep(1200);
  await snap('02_retrieval_logs');
  const logText = await page.locator('body').innerText();
  result.logs = {
    hasKBColumn: logText.includes('知识库'),
    firstRow: pick(logText, '如何申请年假', 0, 60),
    hasExport: logText.includes('导出'),
    hasSearch: /搜索|Search/.test(logText),
  };

  // 质量监控：默认窗口
  await page.getByRole('navigation').getByRole('button', { name: '质量监控', exact: true }).click();
  await sleep(1400);
  await snap('03_monitoring_default');
  const monDefault = await page.locator('body').innerText();
  result.monitoringDefault = {
    empty: monDefault.includes('暂无数据') || monDefault.includes('还没有') || monDefault.includes('暂无质量数据'),
    windowText: pick(monDefault, '今日', 0, 40),
  };

  // 切到“全部”
  const allBtn = page.getByRole('button', { name: '全部', exact: true });
  if (await allBtn.count()) {
    await allBtn.first().click();
    await sleep(1400);
    await snap('04_monitoring_all');
    const monAll = await page.locator('body').innerText();
    result.monitoringAll = {
      score: pick(monAll, '健康分', 0, 80),
      warns: pick(monAll, '告警', 0, 120),
      emptyRate: pick(monAll, '空召回', 0, 100),
    };
  }

  // 用户管理
  await page.getByRole('navigation').getByRole('button', { name: '用户管理', exact: true }).click();
  await sleep(1400);
  await snap('05_admin_users_page1');
  const users1 = await page.locator('body').innerText();
  result.usersPage1 = {
    kpi: pick(users1, '总用户', 80, 180),
    pagination: pick(users1, '1 /', 0, 30),
  };

  const nextBtn = page.getByRole('button', { name: '下一页' });
  if (await nextBtn.count()) {
    await nextBtn.first().click();
    await sleep(1200);
    await snap('06_admin_users_page2');
    const users2 = await page.locator('body').innerText();
    result.usersPage2 = {
      kpi: pick(users2, '总用户', 80, 180),
      pagination: pick(users2, '2 /', 0, 30),
    };
  }

  // 设置
  await page.locator('[data-ai="userMenu.trigger"]').first().click();
  await sleep(300);
  await page.getByRole('button', { name: '设置', exact: true }).click();
  await sleep(600);
  await snap('07_settings');
  const settingsText = await page.locator('.settings-modal').innerText().catch(() => '');
  result.settings = {
    hasTabs: ['通用', '对话', '外观', '安全', '关于'].every((x) => settingsText.includes(x)),
    text: settingsText.slice(0, 700).replace(/\s+/g, ' '),
  };
  await page.keyboard.press('Escape');
  await sleep(400);

  // 模型中心
  await page.locator('[data-ai="userMenu.trigger"]').first().click();
  await sleep(300);
  await page.getByRole('button', { name: '模型中心', exact: true }).click();
  await sleep(1000);
  await snap('08_model_center_models');
  const modelsText = await page.locator('body').innerText();
  result.modelCenter = {
    hasAdd: modelsText.includes('添加模型'),
    hasDefaultLabel: modelsText.includes('默认'),
    text: pick(modelsText, '模型中心', 0, 400),
  };

  const usageTab = page.getByRole('tab', { name: '用量' });
  if (await usageTab.count()) {
    await usageTab.first().click();
    await sleep(900);
    await snap('09_model_center_usage');
    const usageText = await page.locator('body').innerText();
    result.modelUsage = {
      hasTokens: usageText.includes('token') || usageText.includes('Token'),
      text: pick(usageText, '用量', 0, 300),
    };
  }
  await page.keyboard.press('Escape');

  fs.writeFileSync(`${OUT}/ui_result.json`, JSON.stringify(result, null, 2));
  console.log(JSON.stringify(result, null, 2));
} catch (err) {
  console.error('ERR', err);
  await snap('99_error');
  try {
    console.error((await page.locator('body').innerText()).slice(0, 800));
  } catch {}
} finally {
  await browser.close();
}
