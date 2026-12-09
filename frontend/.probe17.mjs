import { chromium } from 'playwright';
const FILE = 'file:///C:/Users/odyssey/Desktop/毕业设计/3-文档资料/修复优化方案/02b-取舍后-工作台与侧栏.html';
const b = await chromium.launch();
const p = await b.newPage({ viewport: { width: 320, height: 844 } });
await p.goto(FILE);
await p.waitForTimeout(250);
console.log(await p.evaluate(() => {
  const s = document.querySelector('#sidebar');
  const cs = getComputedStyle(s);
  const base = { t: cs.transform, cv: cs.contentVisibility, vis: cs.visibility, will: cs.willChange, transition: cs.transitionProperty + ' ' + cs.transitionDuration };
  s.style.setProperty('transform', 'translateX(-10px)', 'important');
  void s.offsetWidth;
  const t2 = getComputedStyle(s).transform;
  return JSON.stringify({ base, t2, left: Math.round(s.getBoundingClientRect().left) });
}));
await p.waitForTimeout(600);
console.log(await p.evaluate(() => {
  const s = document.querySelector('#sidebar');
  return getComputedStyle(s).transform + ' left=' + Math.round(s.getBoundingClientRect().left);
}));
await b.close();
