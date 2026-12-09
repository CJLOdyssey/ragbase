import { chromium } from 'file:///C:/Users/odyssey/Desktop/%E6%AF%95%E4%B8%9A%E8%AE%BE%E8%AE%A1/ragbase/frontend/node_modules/playwright/index.mjs';
import { mkdirSync } from 'fs';

const BASE = 'http://localhost:5174';
const OUT = 'C:/Users/odyssey/Desktop/毕业设计/ragbase/tmp/ui_kb_probe';
mkdirSync(OUT, { recursive: true });

const now = new Date().toISOString();
const kb = {
  id: 'kb-ui-sample',
  name: 'UI 分析样例库',
  description: '用于复核知识库页面的临时数据，不写入数据库。',
  embedModel: 'text-embedding-3-small',
  parserConfig: { chunk_size: 512, overlap: 64, contextual_retrieval: false, avatar: null },
  knowledgeItemCount: 6,
  createdAt: now,
  updatedAt: now,
};
const items = [
  { id: 'a1', name: '产品需求文档.pdf', knowledgeItemType: 'document', format: 'pdf', sizeBytes: 3565158, usageCount: 12, indexed: true, knowledgeBaseId: kb.id, tags: ['产品'], createdAt: now, updatedAt: now, chunkCount: 42 },
  { id: 'a2', name: '客服问答.xlsx', knowledgeItemType: 'data', format: 'xlsx', sizeBytes: 204800, usageCount: 3, indexed: false, knowledgeBaseId: kb.id, tags: [], createdAt: now, updatedAt: now, chunkCount: 0 },
  { id: 'a3', name: 'FAQ 问答集.txt', knowledgeItemType: 'document', format: 'txt', sizeBytes: 10240, usageCount: 28, indexed: true, knowledgeBaseId: kb.id, tags: ['FAQ'], createdAt: now, updatedAt: now, chunkCount: 8 },
  { id: 'a4', name: '架构图.png', knowledgeItemType: 'image', format: 'png', sizeBytes: 524288, usageCount: 1, indexed: false, knowledgeBaseId: kb.id, tags: [], createdAt: now, updatedAt: now, chunkCount: 0 },
  { id: 'a5', name: '索引失败示例.docx', knowledgeItemType: 'document', format: 'docx', sizeBytes: 81920, usageCount: 2, indexed: false, indexError: 'embedding provider timeout', knowledgeBaseId: kb.id, tags: [], createdAt: now, updatedAt: now, chunkCount: 0 },
  { id: 'a6', name: '这是一个非常长的知识条目名称用于检查表格换行与操作列挤压情况.md', knowledgeItemType: 'document', format: 'md', sizeBytes: 4096, usageCount: 5, indexed: true, knowledgeBaseId: kb.id, tags: [], createdAt: now, updatedAt: now, chunkCount: 3 },
];

const json = (body) => ({ status: 200, contentType: 'application/json', body: JSON.stringify(body) });

const browser = await chromium.launch({ headless: true });
const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
page.on('console', (msg) => {
  if (msg.type() === 'error') console.log('[console.error]', msg.text().slice(0, 200));
});

try {
  await page.goto(`${BASE}/knowledge-bases`, { waitUntil: 'networkidle', timeout: 45000 });
  if (await page.locator('#login-email').count()) {
    await page.fill('#login-email', 'admin@example.com');
    await page.fill('#login-password', 'admin123');
    await page.locator('#login-password').press('Enter');
    await page.waitForTimeout(3000);
  }

  await page.route('**/api/knowledge-bases', (route) => route.fulfill(json([kb])));
  await page.route('**/api/knowledge-bases/kb-ui-sample', (route) => route.fulfill(json(kb)));
  await page.route('**/api/knowledge-items**', (route) => {
    const url = route.request().url();
    if (url.includes('/progress')) return route.fulfill(json({ progress: {} }));
    return route.fulfill(json({ items, total: items.length }));
  });

  await page.goto(`${BASE}/knowledge-bases`, { waitUntil: 'networkidle', timeout: 30000 });
  await page.waitForTimeout(1500);
  console.log('LIST BODY:\n' + (await page.locator('body').innerText()).slice(0, 1000));
  await page.screenshot({ path: `${OUT}/list_with_card.png` });

  await page.goto(`${BASE}/knowledge-bases/kb-ui-sample?tab=dataset`, { waitUntil: 'networkidle', timeout: 30000 });
  await page.waitForTimeout(2000);
  console.log('DETAIL BODY:\n' + (await page.locator('body').innerText()).slice(0, 2200));
  await page.screenshot({ path: `${OUT}/detail_with_items.png` });

  await page.getByText('搜索测试', { exact: true }).first().click();
  await page.waitForTimeout(800);
  await page.screenshot({ path: `${OUT}/search_test.png` });

  await page.setViewportSize({ width: 390, height: 844 });
  await page.waitForTimeout(800);
  await page.screenshot({ path: `${OUT}/detail_mobile.png`, fullPage: true });
  console.log('MOBILE BODY:\n' + (await page.locator('body').innerText()).slice(0, 1600));
} catch (err) {
  console.error('ERR', err);
  console.log('BODY ERROR:\n' + (await page.locator('body').innerText()).slice(0, 800));
} finally {
  await browser.close();
}
