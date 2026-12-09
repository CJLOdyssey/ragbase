import { chromium } from 'playwright';

const BASE = 'http://localhost:5174';
const b = await chromium.launch();
const ctx = await b.newContext({ viewport: { width: 1440, height: 900 } });
const p = await ctx.newPage();
await p.request.post(`${BASE}/api/auth/login`, {
  data: { email: 'admin@example.com', password: 'admin123' },
});
await p.goto(BASE, { waitUntil: 'networkidle' });
await p.waitForTimeout(1500);
const tip = () => p.locator('.ant-tooltip-container:visible');
const row = p.locator('aside [data-ai="session.row"]').nth(3);
await row.hover();
await p.waitForTimeout(650);
const before = await tip().evaluate((el) => el.closest('.ant-tooltip').getBoundingClientRect().toJSON());
// 滚轮滚动列表
await p.mouse.move(140, 500);
await p.mouse.wheel(0, 160);
await p.waitForTimeout(700);
const n = await tip().count();
const after = n ? await tip().evaluate((el) => el.closest('.ant-tooltip').getBoundingClientRect().toJSON()) : null;
console.log(JSON.stringify({ before: before.y, open: n, after: after?.y ?? null }));
await b.close();
