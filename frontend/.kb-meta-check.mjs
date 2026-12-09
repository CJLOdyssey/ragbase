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
await p.locator('[data-ai="nav.knowledge"]').first().click();
await p.waitForTimeout(1500);
console.log(
  JSON.stringify(
    await p.evaluate(() => {
      const hit = [...document.querySelectorAll('*')].filter(
        (el) => el.children.length === 0 && el.textContent.trim().startsWith('更新于'),
      );
      return hit.slice(0, 2).map((el) => {
        let op = 1;
        let cur = el;
        const chain = [];
        while (cur && cur !== document.body) {
          const s = getComputedStyle(cur);
          chain.push(`${cur.tagName}.${String(cur.className).slice(0, 70)} color=${s.color} opacity=${s.opacity}`);
          op *= parseFloat(s.opacity || '1');
          cur = cur.parentElement;
        }
        return { text: el.textContent.trim(), color: getComputedStyle(el).color, op, chain: chain.slice(0, 3) };
      });
    }),
    null,
    1,
  ),
);
await b.close();
