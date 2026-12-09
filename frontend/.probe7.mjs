import { chromium } from 'playwright';
const FILE = 'file:///C:/Users/odyssey/Desktop/毕业设计/3-文档资料/修复优化方案/02b-取舍后-工作台与侧栏.html';
const b = await chromium.launch();
const p = await b.newPage({ viewport: { width: 320, height: 844 } });
await p.goto(FILE);
await p.waitForTimeout(400);
await p.evaluate(() => document.querySelector('#expandBtn').click());
await p.waitForTimeout(800);
console.log(JSON.stringify(await p.evaluate(() => {
  const s = document.querySelector('#sidebar');
  const cs = getComputedStyle(s);
  return {
    cls: s.className,
    mq767: window.matchMedia('(max-width:767px)').matches,
    mq399: window.matchMedia('(max-width:399px)').matches,
    pos: cs.position, transform: cs.transform, width: cs.width, left: cs.left, zIndex: cs.zIndex,
    rectLeft: Math.round(s.getBoundingClientRect().left),
    appCls: document.querySelector('.app').className,
    bodyCls: document.body.className,
    display: cs.display,
  };
}), null, 1));
await b.close();
