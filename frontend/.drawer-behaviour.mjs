import { chromium } from 'playwright';
const FILE = 'file:///C:/Users/odyssey/Desktop/毕业设计/3-文档资料/修复优化方案/02b-取舍后-工作台与侧栏.html';
const b = await chromium.launch();
for (const w of [320, 375, 390, 480]) {
  const p = await b.newPage({ viewport: { width: w, height: 844 } });
  const errs = [];
  p.on('pageerror', (e) => errs.push(String(e)));
  await p.goto(FILE);
  await p.waitForTimeout(600);
  await p.evaluate(() => document.querySelector('#newChatBtn').click());
  await p.waitForTimeout(600);
  await p.evaluate(() => document.querySelector('#expandBtn').click());
  await p.waitForTimeout(1800);
  const info = await p.evaluate(() => {
    const s = document.querySelector('#sidebar');
    const r = s.getBoundingClientRect();
    const scrim = getComputedStyle(document.querySelector('#navScrim'));
    return {
      cls: s.className, left: Math.round(r.left), w: Math.round(r.width), main: Math.round(document.querySelector('.main').getBoundingClientRect().left),
      scrimOpacity: scrim.opacity, scrimBg: scrim.backgroundColor,
      more: (() => { const m = document.querySelector('.s-more'); if (!m) return null; const b = m.getBoundingClientRect(); return [Math.round(b.width), Math.round(b.height)]; })(),
      hscroll: document.documentElement.scrollWidth > document.documentElement.clientWidth,
    };
  });
  console.log(w, JSON.stringify({ ...info, errs }));
  await p.screenshot({ path: `htmlfix-${w}.png` });
  await p.close();
}
await b.close();
