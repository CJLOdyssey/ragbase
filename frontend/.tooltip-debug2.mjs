import { chromium } from 'playwright';

const BASE = 'http://localhost:5174';
const b = await chromium.launch();
const ctx = await b.newContext({ viewport: { width: 1440, height: 900 } });
const p = await ctx.newPage();
const errs = [];
p.on('console', (m) => {
  if (m.type() === 'error') errs.push(m.text());
});
p.on('pageerror', (e) => errs.push(String(e)));
await p.request.post(`${BASE}/api/auth/login`, {
  data: { email: 'admin@example.com', password: 'admin123' },
});
await p.goto(BASE, { waitUntil: 'networkidle' });
await p.waitForTimeout(1500);

const row = p.locator('aside [data-ai="session.row"]').nth(3);
console.log('row box', JSON.stringify(await row.boundingBox()));
console.log('title', await row.locator('[data-session-title]').innerText());
await row.hover();
await p.waitForTimeout(700);
console.log('ant tooltip nodes', await p.locator('.ant-tooltip').count());
console.log(
  'body tail',
  JSON.stringify(
    await p.evaluate(() =>
      [...document.body.children].slice(-5).map((el) => el.className || el.tagName),
    ),
  ),
);
console.log('row html', (await row.innerHTML()).slice(0, 400));
console.log('errors', JSON.stringify(errs.slice(0, 4)));
await b.close();
