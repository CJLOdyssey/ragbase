import { chromium } from 'playwright';
const FILE = 'file:///C:/Users/odyssey/Desktop/毕业设计/3-文档资料/修复优化方案/02b-取舍后-工作台与侧栏.html';
const b = await chromium.launch();
const p = await b.newPage({ viewport: { width: 320, height: 844 } });
await p.goto(FILE);
await p.waitForTimeout(300);
console.log(JSON.stringify(await p.evaluate(() => {
  const all = [...document.querySelectorAll('.sidebar')];
  return {
    count: all.length,
    ids: all.map((e) => e.id + ':' + Math.round(e.getBoundingClientRect().left) + '/' + Math.round(e.getBoundingClientRect().width)),
    inlineStyle: document.querySelector('aside#sidebar').getAttribute('style'),
    parent: document.querySelector('aside#sidebar').parentElement.id + '.' + document.querySelector('aside#sidebar').parentElement.className,
    grand: document.querySelector('aside#sidebar').parentElement.parentElement.tagName,
    app1: document.querySelectorAll('.app').length,
    htmlLen: document.body.innerHTML.length,
  };
}), null, 1));
await b.close();
