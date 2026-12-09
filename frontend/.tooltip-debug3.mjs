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
await p.locator('aside [data-ai="session.row"]').nth(3).hover();
await p.waitForTimeout(700);
const tip = p.locator('.ant-tooltip');
console.log('count', await tip.count());
console.log(
  'info',
  JSON.stringify(
    await tip.evaluateAll((els) =>
      els.map((el) => ({
        cls: el.className,
        html: el.innerHTML.slice(0, 200),
        box: el.getBoundingClientRect().toJSON(),
        opacity: getComputedStyle(el).opacity,
        display: getComputedStyle(el).display,
        visibility: getComputedStyle(el).visibility,
      })),
    ),
  ),
);
await b.close();
