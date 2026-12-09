import { chromium } from 'playwright';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const AXE = require.resolve('axe-core');

const BASE = 'http://localhost:5174';
const API = 'http://localhost:8081';

const browser = await chromium.launch();

for (const w of [320, 375, 768, 1440]) {
  const ctx = await browser.newContext({ viewport: { width: w, height: 844 }, deviceScaleFactor: 1 });
  const page = await ctx.newPage();
  await page.request.post(`${BASE}/api/auth/login`, {
    data: { email: 'admin@example.com', password: 'admin123' },
  });
  await page.goto(BASE, { waitUntil: 'networkidle' });
  await page.waitForTimeout(1200);

  if (w < 768) {
    const openBtn = page.locator('button[aria-label="Open sidebar"]');
    if (await openBtn.count()) {
      await openBtn.first().click({ force: true });
      await page.waitForTimeout(600);
    }
  }

  const rowBtn = page.locator('aside [data-ai="session.row"] button[title]').first();
  if (await rowBtn.count()) {
    await rowBtn.click();
    await page.waitForTimeout(400);
  }

  const geo = await page.evaluate(() => {
    const aside = document.querySelector('aside');
    const rows = [...(aside?.querySelectorAll('[data-ai="session.row"]') ?? [])];
    const first = rows[0];
    const title = first?.querySelector('span[class*="truncate"]');
    const more = first?.querySelector('[data-ai="session.more"]');
    const groups = [...(aside?.querySelectorAll('[data-ai="session.group"]') ?? [])].map((g) => g.textContent?.trim());
    const r = first?.getBoundingClientRect();
    const m = more?.getBoundingClientRect();
    return {
      vw: window.innerWidth,
      asideW: Math.round(aside.getBoundingClientRect().width),
      groups,
      rows: rows.length,
      rowH: r ? Math.round(r.height) : null,
      titleFont: title ? getComputedStyle(title).fontSize : null,
      titleColor: title ? getComputedStyle(title).color : null,
      dots: aside.querySelectorAll('[data-dot]').length,
      moreBox: m ? [Math.round(m.width), Math.round(m.height)] : null,
      moreOpacity: more ? getComputedStyle(more).opacity : null,
      ariaCurrent: first?.querySelector('[aria-current]')?.getAttribute('aria-current') ?? null,
      nestedInteractive: aside.querySelectorAll('button button, button [role="button"], a button').length,
      hscroll: document.documentElement.scrollWidth > document.documentElement.clientWidth,
    };
  });

  await page.addScriptTag({ path: AXE });
  const axe = await page.evaluate(async () => {
    const res = await window.axe.run(document, {
      runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'] },
    });
    return { n: res.violations.length, ids: res.violations.map((v) => `${v.id}(${v.nodes.length})`) };
  });

  console.log(w, JSON.stringify({ ...geo, axe }));
  await page.screenshot({ path: `rows-${w}.png` });

  if (w === 1440) {
    const box = await page.locator('aside [data-ai="session.row"]').nth(1).boundingBox();
    if (box) {
      await page.mouse.move(box.x + box.width * 0.5, box.y + box.height / 2);
      await page.waitForTimeout(300);
      await page.screenshot({ path: 'rows-1440-hover.png', clip: { x: 0, y: Math.max(0, Math.round(box.y) - 70), width: 300, height: 260 } });
      const aside = await page.locator('aside').boundingBox();
      await page.screenshot({ path: 'rows-1440-list.png', clip: { x: 0, y: Math.max(0, Math.round(box.y) - 90), width: Math.round(aside.width), height: 300 } });
    }
  }
  await ctx.close();
}

await browser.close();

