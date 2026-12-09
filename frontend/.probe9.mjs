import { chromium } from 'playwright';
const FILE = 'file:///C:/Users/odyssey/Desktop/毕业设计/3-文档资料/修复优化方案/02b-取舍后-工作台与侧栏.html';
const b = await chromium.launch();
const p = await b.newPage({ viewport: { width: 320, height: 844 } });
await p.goto(FILE);
await p.waitForTimeout(300);
console.log(JSON.stringify(await p.evaluate(() => {
  const s = document.querySelector('#sidebar');
  const t = () => getComputedStyle(s).transform;
  const base = { sbInnerW: getComputedStyle(document.querySelector('.sb-inner')).width, shadow: getComputedStyle(s).boxShadow.slice(0, 40), t0: t() };
  s.classList.add('is-open');
  const t1 = t();
  s.style.transform = 'translateX(0)';
  const t2 = t();
  return { ...base, t1, t2 };
}), null, 1));
await b.close();
