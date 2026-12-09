import { chromium } from 'playwright';

const BASE = 'http://localhost:5174';
const b = await chromium.launch();
const ctx = await b.newContext({ viewport: { width: 1440, height: 900 } });
const p = await ctx.newPage();
await p.request.post(`${BASE}/api/auth/login`, {
  data: { email: 'admin@example.com', password: 'admin123' },
});
await p.goto(BASE, { waitUntil: 'networkidle' });
await p.waitForTimeout(1600);

const rows = p.locator('aside [data-ai="session.row"] button').first();
const n = await p.locator('aside [data-ai="session.row"]').count();
let found = null;
for (let i = 0; i < Math.min(n, 8); i += 1) {
  await p.locator('aside [data-ai="session.row"] button').nth(i * 2).click();
  await p.waitForTimeout(900);
  const info = await p.evaluate(() => {
    const nodes = [...document.querySelectorAll('main *')].filter(
      (el) => el.children.length === 0 && el.textContent.trim(),
    );
    const dim = nodes.filter((el) => getComputedStyle(el).color === 'rgb(160, 165, 176)');
    return { dimCount: dim.length, sample: dim.slice(0, 3).map((e) => e.textContent.trim().slice(0, 24)) };
  });
  if (info.dimCount > 0) {
    found = { i, ...info };
    break;
  }
}
console.log('thinking', JSON.stringify(found));
if (found) {
  await p.screenshot({ path: 'thinking-dim.png', clip: { x: 300, y: 60, width: 800, height: 420 } });
}
await b.close();
