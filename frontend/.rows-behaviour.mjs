import { chromium } from 'playwright';

const BASE = 'http://localhost:5175';
const b = await chromium.launch();
const ctx = await b.newContext({ viewport: { width: 1440, height: 900 } });
const p = await ctx.newPage();
const errs = [];
p.on('pageerror', (e) => errs.push(String(e)));
await p.request.post(`${BASE}/api/auth/login`, {
  data: { email: 'admin@example.com', password: 'admin123' },
});
await p.goto(BASE, { waitUntil: 'networkidle' });
await p.waitForTimeout(1200);

const row = p.locator('aside [data-ai="session.row"]').first();
const more = row.locator('[data-ai="session.more"]');

// ⋯ 悬停态
await more.hover();
await p.waitForTimeout(300);
const box = await row.boundingBox();
await p.screenshot({ path: 'rows-more-hover.png', clip: { x: 0, y: Math.round(box.y) - 8, width: 280, height: Math.round(box.height) + 16 } });
const before = row.locator('button[title]').getAttribute('title');

// 菜单
await more.click();
await p.waitForTimeout(300);
const menu = await p.evaluate(() => {
  const m = document.querySelector('[role="menu"]');
  if (!m) return null;
  const r = m.getBoundingClientRect();
  return {
    w: Math.round(r.width),
    itemH: [...m.querySelectorAll('[role="menuitem"]')].map((i) => Math.round(i.getBoundingClientRect().height)),
    items: [...m.querySelectorAll('[role="menuitem"]')].map((i) => i.textContent?.trim()),
  };
});
await p.screenshot({ path: 'rows-menu.png', clip: { x: 0, y: Math.round(box.y) - 10, width: 280, height: 300 } });

// 重命名
await p.locator('[role="menu"] [role="menuitem"]').first().click();
await p.waitForTimeout(300);
const input = p.locator('aside input').first();
await input.fill('行的重命名验证');
await input.press('Enter');
await p.waitForTimeout(600);
const after = await p.evaluate(() => document.querySelector('aside [data-ai="session.row"] button[title]')?.getAttribute('title'));

// 键盘焦点可见性
await p.keyboard.press('Tab');
await p.waitForTimeout(200);
const focus = await p.evaluate(() => {
  const el = document.activeElement;
  if (!el) return null;
  const cs = getComputedStyle(el);
  return { tag: el.tagName, outline: `${cs.outlineWidth} ${cs.outlineStyle}`, label: el.getAttribute('aria-label') || el.textContent?.trim().slice(0, 8) };
});

console.log(JSON.stringify({ menu, before, after, focus, errs }));
await b.close();
