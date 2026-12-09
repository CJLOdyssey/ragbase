import { chromium } from 'playwright';
const FILE = 'file:///C:/Users/odyssey/Desktop/毕业设计/3-文档资料/修复优化方案/02b-取舍后-工作台与侧栏.html';
const b = await chromium.launch();
const cases = ['280px', 'calc(100vw - 56px)', '88vw', 'min(88vw, calc(100vw - 56px))'];
for (const w of cases) {
  const p = await b.newPage({ viewport: { width: 320, height: 844 } });
  await p.goto(FILE);
  await p.waitForTimeout(250);
  await p.evaluate((width) => {
    const s = document.querySelector('#sidebar');
    s.style.width = width;
    s.classList.add('is-open');
  }, w);
  await p.waitForTimeout(900);
  console.log(w, await p.evaluate(() => {
    const s = document.querySelector('#sidebar');
    return getComputedStyle(s).transform + ' | left=' + Math.round(s.getBoundingClientRect().left) + ' w=' + Math.round(s.getBoundingClientRect().width);
  }));
  await p.close();
}
await b.close();
