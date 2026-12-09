import { chromium } from 'playwright';
const FILE = 'file:///C:/Users/odyssey/Desktop/毕业设计/3-文档资料/修复优化方案/02b-取舍后-工作台与侧栏.html';
const b = await chromium.launch();
const p = await b.newPage({ viewport: { width: 375, height: 844 } });
await p.goto(FILE);
await p.waitForTimeout(400);
const snap = async (t) => console.log(t, JSON.stringify(await p.evaluate(() => ({
  cls: document.querySelector('#sidebar').className,
  left: Math.round(document.querySelector('#sidebar').getBoundingClientRect().left),
  moreRight: (() => { const m = document.querySelector('.s-more'); return m ? Math.round(m.getBoundingClientRect().right) : null; })(),
}))));
await p.evaluate(() => document.querySelector('#newChatBtn').click());
await p.waitForTimeout(800);
await snap('afterNewChat');
await p.evaluate(() => window.setNavDrawer(true));
await p.waitForTimeout(800);
await snap('afterOpen');
await b.close();
