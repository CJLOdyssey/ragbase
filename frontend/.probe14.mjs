import { chromium } from 'playwright';
const FILE = 'file:///C:/Users/odyssey/Desktop/毕业设计/3-文档资料/修复优化方案/02b-取舍后-工作台与侧栏.html';
const b = await chromium.launch();
for (const w of [320, 412]) {
  const p = await b.newPage({ viewport: { width: w, height: 844 } });
  await p.goto(FILE);
  await p.waitForTimeout(300);
  await p.evaluate(() => document.querySelector('#sidebar').classList.add('is-open'));
  for (const ms of [0, 300, 900, 2000]) {
    await p.waitForTimeout(ms === 0 ? 0 : 300);
    console.log(w, ms, await p.evaluate(() => {
      const s = document.querySelector('#sidebar');
      const r = s.getBoundingClientRect();
      return getComputedStyle(s).transform + ' | left=' + Math.round(r.left) + ' w=' + Math.round(r.width);
    }));
  }
  await p.close();
}
await b.close();
