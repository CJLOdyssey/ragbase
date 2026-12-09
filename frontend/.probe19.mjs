import { chromium } from 'playwright';
const FILE = 'file:///C:/Users/odyssey/Desktop/毕业设计/3-文档资料/修复优化方案/02b-取舍后-工作台与侧栏.html';
const b = await chromium.launch();
const tests = ['264px', 'calc(100vw - 56px)', 'min(88vw, calc(100vw - 56px))'];
for (const v of tests) {
  const p = await b.newPage({ viewport: { width: 320, height: 844 } });
  await p.goto(FILE);
  await p.waitForTimeout(250);
  await p.evaluate((val) => {
    const s = document.querySelector('#sidebar');
    s.style.setProperty('--nav-w', val);
    s.classList.add('is-open');
  }, v);
  await p.waitForTimeout(700);
  console.log(v, await p.evaluate(() => {
    const s = document.querySelector('#sidebar');
    return getComputedStyle(s).left + ' | ' + getComputedStyle(s).transitionProperty + ' left=' + Math.round(s.getBoundingClientRect().left);
  }));
  await p.close();
}
await b.close();
