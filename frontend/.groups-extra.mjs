import { chromium } from 'playwright';
const FILE = 'file:///C:/Users/odyssey/Desktop/毕业设计/3-文档资料/修复优化方案/02b-取舍后-工作台与侧栏.html';
const b = await chromium.launch();

const p = await b.newPage({ viewport: { width: 320, height: 844 } });
await p.goto(FILE);
await p.waitForTimeout(500);
await p.evaluate(() => document.querySelector('#newChatBtn').click());
await p.waitForTimeout(400);
await p.evaluate(() => document.querySelector('#expandBtn').click());
await p.waitForTimeout(1700);
console.log('320', JSON.stringify(await p.evaluate(() => {
  const row = document.querySelector('.session-row');
  return {
    rowW: Math.round(row.getBoundingClientRect().width),
    rowH: Math.round(row.getBoundingClientRect().height),
    nameTrunc: document.querySelector('.s-name').scrollWidth > document.querySelector('.s-name').clientWidth,
    hscroll: document.documentElement.scrollWidth > document.documentElement.clientWidth,
    groups: document.querySelectorAll('.s-group').length,
  };
})));
await p.screenshot({ path: 'groups-320.png' });
await p.close();

// 1440 悬停态
const q = await b.newPage({ viewport: { width: 1440, height: 900 } });
await q.goto(FILE);
await q.waitForTimeout(500);
await q.evaluate(() => document.querySelector('#newChatBtn').click());
await q.waitForTimeout(400);
const box = await q.locator('.session-row').nth(1).boundingBox();
await q.mouse.move(box.x + box.width * 0.5, box.y + box.height / 2);
await q.waitForTimeout(300);
await q.screenshot({ path: 'groups-1440-hover.png', clip: { x: 0, y: Math.round(box.y) - 60, width: 280, height: 260 } });
await q.close();
await b.close();
