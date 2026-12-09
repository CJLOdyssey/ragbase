import { chromium } from 'playwright';
const FILE = 'file:///C:/Users/odyssey/Desktop/毕业设计/3-文档资料/修复优化方案/02b-取舍后-工作台与侧栏.html';
const b = await chromium.launch();
const p = await b.newPage({ viewport: { width: 1440, height: 844 } });
const errs = [];
p.on('pageerror', (e) => errs.push(String(e)));
await p.goto(FILE);
await p.waitForTimeout(500);
await p.evaluate(() => document.querySelector('#newChatBtn').click());
await p.waitForTimeout(400);
const snap = () => p.evaluate(() => {
  const rows = [...document.querySelectorAll('.session-row')];
  return rows.map((r) => ({
    active: r.classList.contains('is-active'),
    cur: r.querySelector('.session').getAttribute('aria-current'),
    title: r.querySelector('.s-name').textContent,
  }));
});
console.log('init', JSON.stringify(await snap()));
await p.evaluate(() => document.querySelectorAll('.session')[1].click());
await p.waitForTimeout(300);
console.log('clickRow2', JSON.stringify(await snap()));
await p.evaluate(() => document.querySelectorAll('.s-more')[2].click());
await p.waitForTimeout(300);
console.log('afterMore', JSON.stringify(await snap()), 'menu', await p.evaluate(() => !!document.querySelector('.session-menu')));
await p.evaluate(() => document.querySelector('.session-menu [data-act="delete"]').click());
await p.waitForTimeout(300);
console.log('afterDelete', JSON.stringify(await snap()));
// 320 宽度下的截断
const p2 = await b.newPage({ viewport: { width: 320, height: 844 } });
await p2.goto(FILE);
await p2.waitForTimeout(400);
await p2.evaluate(() => { document.querySelector('#newChatBtn').click(); });
await p2.waitForTimeout(500);
await p2.evaluate(() => document.querySelector('#expandBtn').click());
await p2.waitForTimeout(1600);
console.log('320', JSON.stringify(await p2.evaluate(() => {
  const m = document.querySelectorAll('.s-meta')[2];
  return { rowW: Math.round(document.querySelector('.session-row').getBoundingClientRect().width), metaTrunc: m.scrollWidth > m.clientWidth, hscroll: document.documentElement.scrollWidth > document.documentElement.clientWidth };
})));
console.log('errs', errs);
await b.close();
