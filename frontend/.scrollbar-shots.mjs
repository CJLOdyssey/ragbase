import { chromium } from 'playwright';

const BASE = 'http://localhost:5174';
const b = await chromium.launch();

const run = async (theme) => {
  const ctx = await b.newContext({ viewport: { width: 1440, height: 620 } });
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

  const tok = await p.evaluate(() => {
    const s = getComputedStyle(document.documentElement);
    return {
      size: s.getPropertyValue('--scrollbar-size').trim(),
      thumb: s.getPropertyValue('--scrollbar-thumb').trim(),
      hover: s.getPropertyValue('--scrollbar-thumb-hover').trim(),
    };
  });
  const aside = await p.locator('aside').boundingBox();
  await p.screenshot({
    path: `scrollbar-${theme}.png`,
    clip: { x: Math.max(0, aside.x + aside.width - 60), y: aside.y + 240, width: 70, height: 330 },
  });
  console.log(theme, JSON.stringify(tok));
  await ctx.close();
};

await run('dark');
await run('light');
await b.close();
