import { chromium } from 'playwright';
const FILE = 'file:///C:/Users/odyssey/Desktop/毕业设计/3-文档资料/修复优化方案/02b-取舍后-工作台与侧栏.html';
const b = await chromium.launch();
const p = await b.newPage({ viewport: { width: 320, height: 844 } });
await p.goto(FILE);
await p.waitForTimeout(300);
console.log(JSON.stringify(await p.evaluate(() => {
  const out = [];
  const walk = (rules, media) => {
    for (const r of rules) {
      if (r.cssRules) walk(r.cssRules, r.conditionText || media);
      else if (r.selectorText && /sidebar/.test(r.selectorText)) out.push({ media: media || '-', sel: r.selectorText, css: r.style.cssText.slice(0, 90) });
    }
  };
  for (const sh of document.styleSheets) walk(sh.cssRules, '');
  return out;
}), null, 1));
await b.close();
