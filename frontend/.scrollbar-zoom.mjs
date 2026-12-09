import { chromium } from 'playwright';

const BASE = 'http://localhost:5174';
const b = await chromium.launch({ ignoreDefaultArgs: ['--hide-scrollbars'] });

const run = async (theme) => {
  const ctx = await b.newContext({
    viewport: { width: 1440, height: 620 },
    deviceScaleFactor: 4,
  });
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

  const scroller = p.locator('aside [data-virtuoso-scroller]').first();
  const has = await scroller.count();
  if (has) {
    await scroller.evaluate((el) => { el.scrollTop = 80; });
    await p.waitForTimeout(300);
  }
  const box = await scroller.boundingBox();
  await p.mouse.move(box.x + box.width - 4, box.y + 120);
  await p.waitForTimeout(400);
  await p.screenshot({
    path: `scrollbar-${theme}.png`,
    clip: { x: box.x + box.width - 26, y: box.y, width: 30, height: Math.min(360, box.height) },
  });
  console.log(theme, JSON.stringify({ has, box }));
  await ctx.close();
};

await run('dark');
await run('light');
await b.close();
