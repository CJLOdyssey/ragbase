import { chromium } from 'playwright';
const FILE = 'file:///C:/Users/odyssey/Desktop/毕业设计/3-文档资料/修复优化方案/02b-取舍后-工作台与侧栏.html';
const b = await chromium.launch();
const p = await b.newPage({ viewport: { width: 320, height: 844 } });
await p.goto(FILE);
await p.waitForTimeout(300);
console.log(JSON.stringify(await p.evaluate(() => {
  const s = document.querySelector('#sidebar');
  const cs = getComputedStyle(s);
  return {
    animation: cs.animationName + ' / ' + cs.animationDuration,
    translate: cs.translate, rotate: cs.rotate, scale: cs.scale,
    transformOrigin: cs.transformOrigin,
    parentTransform: getComputedStyle(s.parentElement).transform,
    parentOverflow: getComputedStyle(s.parentElement).overflow,
    margin: cs.margin, right: cs.right, insetInlineStart: cs.insetInlineStart,
    offsetLeft: s.offsetLeft, scrollLeftOfBody: document.scrollingElement.scrollLeft,
  };
}), null, 1));
await b.close();
