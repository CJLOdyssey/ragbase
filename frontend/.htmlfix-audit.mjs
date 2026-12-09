import { chromium } from 'playwright';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const AXE = require.resolve('axe-core');
const FILE = 'file:///C:/Users/odyssey/Desktop/毕业设计/3-文档资料/修复优化方案/02b-取舍后-工作台与侧栏.html';
const browser = await chromium.launch();

for (const w of [375, 1440]) {
  const page = await browser.newPage({ viewport: { width: w, height: 844 } });
  const errs = [];
  page.on('pageerror', (e) => errs.push(String(e)));
  await page.goto(FILE);
  await page.waitForTimeout(600);
  await page.evaluate(() => document.querySelector('#newChatBtn').click());
  await page.waitForTimeout(600);
  if (w < 768) {
    await page.evaluate(() => document.querySelector('#expandBtn').click());
    await page.waitForTimeout(1600);
  }
  await page.addScriptTag({ path: AXE });
  const axe = await page.evaluate(async () => {
    const res = await window.axe.run(document, { runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'] } });
    return res.violations.map((v) => `${v.id}(${v.nodes.length}): ${v.nodes.map((n) => n.target.join(' ')).join(',')}`);
  });
  const geo = await page.evaluate(() => {
    const box = (sel) => { const el = document.querySelector(sel); if (!el) return null; const r = el.getBoundingClientRect(); return [Math.round(r.width), Math.round(r.height)]; };
    return {
      sideW: Math.round(document.querySelector('#sidebar').getBoundingClientRect().width),
      session: box('.session'), more: box('.s-more'), send: box('.send-btn'), sel: box('.sel-btn'), cIcon: box('.toolbar-right .icon-btn'),
      nested: document.querySelectorAll('button button').length,
      hscroll: document.documentElement.scrollWidth > document.documentElement.clientWidth,
    };
  });
  console.log(w, JSON.stringify({ ...geo, axe, errs }));
  await page.evaluate(() => document.querySelector('.s-more').click());
  await page.waitForTimeout(400);
  const menu = await page.evaluate(() => {
    const m = document.querySelector('.session-menu');
    if (!m) return { open: false };
    const r = m.getBoundingClientRect();
    const hit = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
    return { open: true, rect: [r.left, r.top, r.width, r.height].map(Math.round), topmost: !!(hit && hit.closest('.session-menu')), items: [...m.querySelectorAll('button')].map((b) => Math.round(b.getBoundingClientRect().height)) };
  });
  console.log(w, 'menu', JSON.stringify(menu));
  await page.screenshot({ path: w === 1440 ? 'htmlfix-1440-menu.png' : 'htmlfix-375-menu.png' });
  await page.close();
}
await browser.close();
