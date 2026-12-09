import { chromium } from 'playwright';
const FILE = 'file:///C:/Users/odyssey/Desktop/毕业设计/3-文档资料/修复优化方案/02b-取舍后-工作台与侧栏.html';
const b = await chromium.launch();
const p = await b.newPage({ viewport: { width: 320, height: 844 } });
await p.goto(FILE);
await p.waitForTimeout(250);
console.log('vis', await p.evaluate(() => document.visibilityState + ' hidden=' + document.hidden));
await p.evaluate(() => document.querySelector('#expandBtn').click());
for (const t of [100, 400, 800, 1500]) {
  await p.waitForTimeout(t);
  console.log(t, await p.evaluate(() => {
    const s = document.querySelector('#sidebar');
    return getComputedStyle(s).left + ' | left=' + Math.round(s.getBoundingClientRect().left);
  }));
}
console.log('vis2', await p.evaluate(() => document.visibilityState));
await b.close();
