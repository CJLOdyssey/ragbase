import { chromium } from 'playwright';
const FILE = 'file:///C:/Users/odyssey/Desktop/毕业设计/3-文档资料/修复优化方案/02b-取舍后-工作台与侧栏.html';
const b = await chromium.launch();
for (const w of [320, 375, 480]) {
  const p = await b.newPage({ viewport: { width: w, height: 844 } });
  const errs = [];
  p.on('pageerror', (e) => errs.push(String(e)));
  await p.goto(FILE);
  await p.waitForTimeout(450);
  const r = await p.evaluate(() => {
    const b = document.querySelector('#expandBtn');
    const rect = b.getBoundingClientRect();
    b.click();
    return { box: [Math.round(rect.width), Math.round(rect.height)], hidden: b.hidden };
  });
  await p.waitForTimeout(800);
  const s = await p.evaluate(() => {
    const sb = document.querySelector('#sidebar').getBoundingClientRect();
    return { cls: document.querySelector('#sidebar').className, left: Math.round(sb.left), w: Math.round(sb.width) };
  });
  console.log(w, JSON.stringify({ ...r, ...s, errs }));
  await p.screenshot({ path: `htmlfix-${w}.png` });
  await p.close();
}
await b.close();
