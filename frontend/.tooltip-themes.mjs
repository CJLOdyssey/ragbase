import { chromium } from 'playwright';

const BASE = 'http://localhost:5174';
const b = await chromium.launch();

const run = async (theme) => {
  const ctx = await b.newContext({ viewport: { width: 1440, height: 900 } });
  const p = await ctx.newPage();
  await p.request.post(`${BASE}/api/auth/login`, {
    data: { email: 'admin@example.com', password: 'admin123' },
  });
  await p.goto(BASE, { waitUntil: 'networkidle' });
  await p.evaluate((th) => {
    const raw = localStorage.getItem('ragbase-settings');
    const s = raw ? JSON.parse(raw) : { fontSize: 14, sendMode: 'enter', accent: 'indigo', reduceMotion: false };
    localStorage.setItem('ragbase-settings', JSON.stringify({ ...s, theme: th }));
  }, theme);
  await p.reload({ waitUntil: 'networkidle' });
  await p.waitForTimeout(1700);

  const rows = p.locator('aside [data-ai="session.row"]');
  const n = await rows.count();
  let idx = -1;
  for (let i = 0; i < n; i += 1) {
    const t = await rows.nth(i).evaluate((row) => {
      const el = row.querySelector('[data-session-title]');
      return el ? el.scrollWidth > el.clientWidth + 1 : false;
    });
    if (t) { idx = i; break; }
  }
  await rows.nth(idx).hover();
  await p.waitForTimeout(700);
  const info = await p.evaluate(() => {
    const el = document.querySelector('.ant-tooltip-container');
    const arrow = document.querySelector('.ant-tooltip-arrow-content');
    return {
      bg: el ? getComputedStyle(el).backgroundColor : null,
      arrow: arrow ? getComputedStyle(arrow).backgroundColor : null,
      color: el ? getComputedStyle(el).color : null,
    };
  });
  const box = await rows.nth(idx).boundingBox();
  await p.screenshot({
    path: theme === 'light' ? 'tooltip-light.png' : 'tooltip-dark.png',
    clip: { x: 0, y: Math.max(0, box.y - 40), width: 330, height: 200 },
  });
  await ctx.close();
  console.log(theme, JSON.stringify(info));
};

await run('light');
await run('dark');
await b.close();
