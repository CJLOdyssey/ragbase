import { chromium } from 'playwright';
const FILE = 'file:///C:/Users/odyssey/Desktop/毕业设计/3-文档资料/修复优化方案/02b-取舍后-工作台与侧栏.html';
const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 375, height: 844 } });
await page.goto(FILE);
await page.waitForTimeout(400);
const probe = (tag) => page.evaluate((t) => {
  const sb = document.querySelector('#sidebar');
  const r = sb.getBoundingClientRect();
  return {
    tag: t,
    bodyCls: document.body.className,
    sbX: Math.round(r.left), sbW: Math.round(r.width),
    moreRight: (() => { const m = document.querySelector('.s-more'); if (!m) return null; return Math.round(m.getBoundingClientRect().right); })(),
  };
}, tag);

console.log(JSON.stringify(await probe('load')));
await page.evaluate(() => document.querySelector('#newChatBtn').click());
await page.waitForTimeout(200);
console.log(JSON.stringify(await probe('afterNewChat')));
await page.evaluate(() => document.querySelector('#expandBtn').click());
await page.waitForTimeout(900);
console.log(JSON.stringify(await probe('afterExpand')));
await page.evaluate(() => document.querySelector('.s-more').click());
await page.waitForTimeout(300);
console.log(JSON.stringify(await probe('afterMore')));
await browser.close();
