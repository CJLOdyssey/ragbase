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

const rows = p.locator('aside [data-ai="session.row"]');
const count = await rows.count();
const info = [];
for (let i = 0; i < count; i += 1) {
  info.push(await rows.nth(i).evaluate((row) => {
    const t = row.querySelector('[data-session-title]');
    return { title: t?.textContent, truncated: t ? t.scrollWidth > t.clientWidth + 1 : null, native: row.querySelector('button')?.getAttribute('title') };
  }));
}
console.log('rows', JSON.stringify(info));

const longIdx = info.findIndex((r) => r.truncated);
const shortIdx = info.findIndex((r) => r.truncated === false);

if (longIdx >= 0) {
  const row = rows.nth(longIdx);
  await row.hover();
  const early = await p.locator('[role="tooltip"]').count();
  await p.waitForTimeout(520);
  const tip = await p.locator('[role="tooltip"]').count();
  const text = tip ? await p.locator('[role="tooltip"]').innerText() : null;
  const box = await row.boundingBox();
  await p.screenshot({ path: 'tooltip-row.png', clip: { x: 0, y: Math.max(0, box.y - 90), width: 300, height: 260 } });
  await p.mouse.move(700, 400);
  await p.waitForTimeout(250);
  const gone = await p.locator('[role="tooltip"]').count();
  console.log('long', JSON.stringify({ early, tip, text, gone }));
}

if (shortIdx >= 0) {
  await rows.nth(shortIdx).hover();
  await p.waitForTimeout(560);
  console.log('short', JSON.stringify({ tip: await p.locator('[role="tooltip"]').count() }));
}

// 键盘聚焦
await p.mouse.move(700, 400);
await p.evaluate(() => document.querySelector('aside [data-ai="session.row"] button')?.focus());
await p.waitForTimeout(120);
console.log('programmatic focus tooltip', await p.locator('[role="tooltip"]').count());
await b.close();
