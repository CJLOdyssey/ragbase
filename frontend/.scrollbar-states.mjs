import { chromium } from 'playwright';

const BASE = 'http://localhost:5174';
const b = await chromium.launch({ ignoreDefaultArgs: ['--hide-scrollbars'] });

const run = async (theme) => {
  const ctx = await b.newContext({ viewport: { width: 1440, height: 620 }, deviceScaleFactor: 4 });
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
  await scroller.evaluate((el) => { el.scrollTop = 80; });
  const box = await scroller.boundingBox();
  await p.mouse.move(700, 100);
  await p.waitForTimeout(300);
  await p.screenshot({ path: `sb-normal-${theme}.png`, clip: { x: box.x + box.width - 20, y: box.y + 10, width: 24, height: 150 } });
  await p.mouse.move(box.x + box.width - 4, box.y + 80);
  await p.waitForTimeout(400);
  await p.screenshot({ path: `sb-hover-${theme}.png`, clip: { x: box.x + box.width - 20, y: box.y + 10, width: 24, height: 150 } });
  await ctx.close();
};

await run('dark');
await run('light');
await b.close();
