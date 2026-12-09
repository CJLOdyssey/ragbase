import { chromium } from 'playwright';
const FILE = 'file:///C:/Users/odyssey/Desktop/毕业设计/3-文档资料/修复优化方案/02b-取舍后-工作台与侧栏.html';
const b = await chromium.launch();
const p = await b.newPage({ viewport: { width: 320, height: 844 } });
await p.goto(FILE);
await p.waitForTimeout(300);
console.log(JSON.stringify(await p.evaluate(() => {
  const s = document.querySelector('#sidebar');
  s.classList.add('is-open');
  const cs = getComputedStyle(s);
  const before = { pe: cs.pointerEvents, t: cs.transform, w: cs.width };
  const sheets = [...document.styleSheets].map((x) => { try { return x.cssRules.length; } catch (e) { return 'blocked'; } });
  document.styleSheets[0].insertRule('.sidebar.is-open{transform:none !important}', document.styleSheets[0].cssRules.length);
  const cs2 = getComputedStyle(s);
  return { before, sheets, after: { t: cs2.transform, pe: cs2.pointerEvents } };
}), null, 1));
await b.close();
