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
  await page.request.post(`${API}/api/auth/login`, {
    data: { email: 'admin@example.com', password: 'admin123' },
  });
  await page.goto(BASE, { waitUntil: 'networkidle' });
  await page.waitForTimeout(900);

  const mobile = w < 768;
  if (mobile) {
    const openBtn = page.locator('button[aria-label="Open sidebar"]');
    if (await openBtn.count()) {
      await openBtn.first().click({ force: true });
      await page.waitForTimeout(500);
    }
  }

  const geo = await page.evaluate(() => {
    const aside = document.querySelector('aside');
    const overlay = document.querySelector('[data-testid="sidebar-overlay"]');
    const r = aside.getBoundingClientRect();
    const cs = overlay ? getComputedStyle(overlay) : null;
    return {
      vw: window.innerWidth,
      asideW: Math.round(r.width),
      asideX: Math.round(r.x),
      scrim: cs ? cs.backgroundColor : 'none',
      scrollW: document.documentElement.scrollWidth,
      clientW: document.documentElement.clientWidth,
      role: aside.getAttribute('role'),
      modal: aside.getAttribute('aria-modal'),
      bodyOverflow: document.body.style.overflow,
      closeBtn: (() => {
        const b = aside.querySelector('button[aria-label="Close sidebar"], button[aria-label="Collapse sidebar"]');
        if (!b) return null;
        const br = b.getBoundingClientRect();
        return { w: Math.round(br.width), h: Math.round(br.height) };
      })(),
      nav: (() => {
        const b = aside.querySelector('[data-ai="nav.knowledge"]');
        if (!b) return null;
        const br = b.getBoundingClientRect();
        return { w: Math.round(br.width), h: Math.round(br.height) };
      })(),
    };
  });

  await page.addScriptTag({ path: AXE });
  const axe = await page.evaluate(async () => {
    const res = await window.axe.run(document, {
      runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'] },
    });
    return {
      violations: res.violations.length,
      ids: res.violations.map((v) => `${v.id}(${v.nodes.length})`),
    };
  });

  console.log(w, JSON.stringify({ ...geo, axe }));
  await page.screenshot({ path: `proj-${w}.png`, fullPage: false });
  await ctx.close();
}

await browser.close();
