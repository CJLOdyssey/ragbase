import { chromium } from 'playwright';
const FILE = 'file:///C:/Users/odyssey/Desktop/毕业设计/3-文档资料/修复优化方案/02b-取舍后-工作台与侧栏.html';
const b = await chromium.launch();
const p = await b.newPage({ viewport: { width: 1440, height: 900 } });
const errs = [];
p.on('pageerror', (e) => errs.push(String(e)));
await p.goto(FILE);
await p.waitForTimeout(500);
await p.evaluate(() => document.querySelector('#newChatBtn').click());
await p.waitForTimeout(400);

const state = () => p.evaluate(() => ({
  groups: [...document.querySelectorAll('.s-group')].map((g) => g.textContent.trim()),
  rows: [...document.querySelectorAll('.session-row')].map((r) => ({
    t: r.querySelector('.s-name').textContent,
    active: r.classList.contains('is-active'),
    dot: !!r.querySelector('.s-dot'),
  })),
}));
console.log('init', JSON.stringify(await state()));

// 顶置「你好」
await p.evaluate(() => {
  const rows = [...document.querySelectorAll('.session-row')];
  const target = rows.find((r) => r.querySelector('.s-name').textContent === '你好');
  target.querySelector('.s-more').click();
});
await p.waitForTimeout(250);
console.log('menuLabel', await p.evaluate(() => document.querySelector('.session-menu [data-act="pin"]').textContent));
await p.evaluate(() => document.querySelector('.session-menu [data-act="pin"]').click());
await p.waitForTimeout(300);
console.log('afterPin', JSON.stringify(await state()));

// 再点同一行取消顶置
await p.evaluate(() => {
  const rows = [...document.querySelectorAll('.session-row')];
  const target = rows.find((r) => r.querySelector('.s-name').textContent === '你好');
  target.querySelector('.s-more').click();
});
await p.waitForTimeout(250);
console.log('menuLabel2', await p.evaluate(() => document.querySelector('.session-menu [data-act="pin"]').textContent));
await p.evaluate(() => document.querySelector('.session-menu [data-act="pin"]').click());
await p.waitForTimeout(300);
console.log('afterUnpin', JSON.stringify(await state()));

// 删除当前选中
await p.evaluate(() => {
  const rows = [...document.querySelectorAll('.session-row')];
  const active = rows.find((r) => r.classList.contains('is-active'));
  active.querySelector('.s-more').click();
});
await p.waitForTimeout(250);
await p.evaluate(() => document.querySelector('.session-menu [data-act="delete"]').click());
await p.waitForTimeout(300);
console.log('afterDeleteActive', JSON.stringify(await state()), 'errs', errs);
await b.close();
