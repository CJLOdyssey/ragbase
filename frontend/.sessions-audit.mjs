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
  if (w < 768) { await page.evaluate(() => document.querySelector('#expandBtn').click()); await page.waitForTimeout(1600); }

  const geo = await page.evaluate(() => {
    const rows = [...document.querySelectorAll('.session-row')];
    const box = (el) => { const r = el.getBoundingClientRect(); return [Math.round(r.width), Math.round(r.height)]; };
    const first = rows[0];
    return {
      groups: [...document.querySelectorAll('.s-group')].map((g) => g.textContent.trim()),
      rows: rows.length,
      rowH: box(first),
      nameSize: getComputedStyle(first.querySelector('.s-name')).fontSize,
      dots: document.querySelectorAll('.s-dot').length,
      more: box(first.querySelector('.s-more')),
      nested: document.querySelectorAll('button button').length,
      ariaCurrent: first.querySelector('.session').getAttribute('aria-current'),
      hscroll: document.documentElement.scrollWidth > document.documentElement.clientWidth,
    };
  });
  await page.addScriptTag({ path: AXE });
  const axe = await page.evaluate(async () => {
    const res = await window.axe.run(document, { runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'] } });
    return res.violations.map((v) => `${v.id}(${v.nodes.length}):${v.nodes.map((n) => n.target.join(' ')).join(',')}`);
  });
  console.log(w, JSON.stringify({ ...geo, axe, errs }));
  await page.screenshot({ path: `groups-${w}.png` });

  const listBox = await page.locator('#sessionList').boundingBox();
  if (listBox && w === 375) {
    await page.screenshot({ path: 'groups-375-zoom.png', clip: { x: Math.max(0, Math.round(listBox.x) - 6), y: Math.round(listBox.y) - 4, width: Math.round(listBox.width) + 12, height: Math.min(560, Math.round(listBox.height) + 8) } });
  }
  await page.close();
}
await browser.close();
