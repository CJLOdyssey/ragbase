import { chromium } from 'playwright';
const FILE = 'file:///C:/Users/odyssey/Desktop/毕业设计/3-文档资料/修复优化方案/02b-取舍后-工作台与侧栏.html';
const b = await chromium.launch();
for (const w of [320, 375]) {
  const p = await b.newPage({ viewport: { width: w, height: 844 } });
  await p.goto(FILE);
  await p.waitForTimeout(300);
  await p.evaluate(() => document.querySelector('#sidebar').classList.add('is-open'));
  await p.waitForTimeout(600);
  console.log(w, 'classOpen', JSON.stringify(await p.evaluate(() => {
    const s = document.querySelector('#sidebar');
    return { t: getComputedStyle(s).transform, rectLeft: Math.round(s.getBoundingClientRect().left) };
  })));
  await p.evaluate(() => {
    const st = document.createElement('style');
    st.textContent = '.sidebar.is-open{transform:none !important}';
    document.head.appendChild(st);
  });
  await p.waitForTimeout(500);
  console.log(w, 'withImportant', JSON.stringify(await p.evaluate(() => {
    const s = document.querySelector('#sidebar');
    return { t: getComputedStyle(s).transform, rectLeft: Math.round(s.getBoundingClientRect().left) };
  })));
  await p.close();
}
await b.close();
