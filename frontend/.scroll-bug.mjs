import { chromium } from 'playwright';

const BASE = 'http://localhost:5174';
const b = await chromium.launch();
const ctx = await b.newContext({ viewport: { width: 1440, height: 900 } });
const p = await ctx.newPage();
p.on('console', (m) => { if (m.type() === 'error') console.log('console:', m.text().slice(0, 160)); });
await p.request.post(`${BASE}/api/auth/login`, {
  data: { email: 'admin@example.com', password: 'admin123' },
});
await p.goto(BASE, { waitUntil: 'networkidle' });
await p.waitForTimeout(1400);

const read = () => p.evaluate(() => {
  const scroller = document.querySelector('aside [data-testid="virtuoso-scroller"], aside [data-virtuoso-scroller], aside [data-testid="virtuoso-item-list"]')?.closest('[style*="overflow"]');
  const candidates = [...document.querySelectorAll('aside div')].filter((d) => {
    const cs = getComputedStyle(d);
    return cs.overflowY === 'auto' || cs.overflowY === 'scroll';
  });
  const s = candidates[0];
  const rowTop = document.querySelector('aside [data-ai="session.row"]')?.getBoundingClientRect().top;
  return {
    scrollers: candidates.length,
    scrollTop: s ? Math.round(s.scrollTop) : null,
    scrollH: s ? Math.round(s.scrollHeight) : null,
    clientH: s ? Math.round(s.clientHeight) : null,
    firstRowTop: rowTop ? Math.round(rowTop) : null,
    rows: document.querySelectorAll('aside [data-ai="session.row"]').length,
    active: document.querySelector('aside [aria-current="true"]')?.getAttribute('title') ?? null,
  };
});

console.log('init', JSON.stringify(await read()));
const rows = p.locator('aside [data-ai="session.row"] button[title]');
await rows.nth(2).click();
await p.waitForTimeout(700);
console.log('after click #3', JSON.stringify(await read()));
await rows.nth(0).click();
await p.waitForTimeout(700);
console.log('after click #1', JSON.stringify(await read()));
await b.close();
