import { chromium } from 'playwright';
const FILE = 'file:///C:/Users/odyssey/Desktop/毕业设计/3-文档资料/修复优化方案/02b-取舍后-工作台与侧栏.html';
const b = await chromium.launch();
const p = await b.newPage({ viewport: { width: 320, height: 844 } });
await p.goto(FILE);
await p.waitForTimeout(250);
console.log('noTransition', await p.evaluate(() => {
  const s = document.querySelector('#sidebar');
  s.style.setProperty('transition', 'none', 'important');
  s.classList.add('is-open');
  void s.offsetWidth;
  return getComputedStyle(s).transform + ' left=' + Math.round(s.getBoundingClientRect().left);
}));
await p.waitForTimeout(300);
console.log('after', await p.evaluate(() => {
  const s = document.querySelector('#sidebar');
  return getComputedStyle(s).transform + ' left=' + Math.round(s.getBoundingClientRect().left);
}));
await b.close();
