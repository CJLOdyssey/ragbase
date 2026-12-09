import { chromium } from 'playwright';

const BASE = 'http://localhost:5174';
const b = await chromium.launch();
const ctx = await b.newContext({ viewport: { width: 1440, height: 900 } });
const p = await ctx.newPage();
await p.request.post(`${BASE}/api/auth/login`, {
  data: { email: 'admin@example.com', password: 'admin123' },
});
await p.goto(BASE, { waitUntil: 'networkidle' });
await p.evaluate(() => {
  const raw = localStorage.getItem('ragbase-settings');
  const s = raw ? JSON.parse(raw) : { fontSize: 14, sendMode: 'enter', accent: 'indigo', reduceMotion: false };
  localStorage.setItem('ragbase-settings', JSON.stringify({ ...s, theme: 'light' }));
});
await p.reload({ waitUntil: 'networkidle' });
await p.waitForTimeout(1800);

const tip = () => p.locator('.ant-tooltip-container:visible');
const rows = p.locator('aside [data-ai="session.row"]');
const n = await rows.count();
let idx = -1;
for (let i = 0; i < n; i += 1) {
  const truncated = await rows.nth(i).evaluate((row) => {
    const t = row.querySelector('[data-session-title]');
    return t ? t.scrollWidth > t.clientWidth + 1 : false;
  });
  if (truncated) { idx = i; break; }
}
await rows.nth(idx).hover();
await p.waitForTimeout(700);
const info = await p.evaluate(() => {
  const el = document.querySelector('.ant-tooltip-container');
  const root = el?.closest('.ant-tooltip');
  const s = el ? getComputedStyle(el) : null;
  const rs = root ? getComputedStyle(root) : null;
  return {
    bg: s?.backgroundColor,
    color: s?.color,
    shadow: rs?.filter,
    theme: document.documentElement.classList.contains('dark') ? 'dark' : 'light',
    surface: getComputedStyle(document.documentElement).getPropertyValue('--color-surface').trim(),
  };
});
console.log('light', JSON.stringify(info));
const box = await rows.nth(idx).boundingBox();
await p.screenshot({ path: 'tooltip-light.png', clip: { x: 0, y: Math.max(0, box.y - 40), width: 330, height: 200 } });
await b.close();
