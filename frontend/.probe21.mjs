import { chromium } from 'playwright';
const FILE = 'file:///C:/Users/odyssey/Desktop/毕业设计/3-文档资料/修复优化方案/02b-取舍后-工作台与侧栏.html';
const b = await chromium.launch();
const p = await b.newPage({ viewport: { width: 375, height: 844 } });
const errs = [];
p.on('pageerror', (e) => errs.push(String(e)));
await p.goto(FILE);
await p.waitForTimeout(500);
await p.evaluate(() => document.querySelector('#newChatBtn').click());
await p.waitForTimeout(400);
await p.evaluate(() => document.querySelector('#expandBtn').click());
await p.waitForTimeout(1500);
const route0 = await p.evaluate(() => document.querySelector('#sessionList') ? document.querySelector('#sessionList').hidden : 'n/a');
await p.evaluate(() => document.querySelector('.session').click());
await p.waitForTimeout(400);
const afterClick = await p.evaluate(() => ({ drawer: document.querySelector('#sidebar').className, bodyRoute: document.querySelector('.main') ? document.querySelector('.main').getAttribute('data-route') : null, chatVisible: !!document.querySelector('#msgList') }));
console.log('session click', JSON.stringify({ route0, afterClick, errs }));

// 顶置顺序
await p.evaluate(() => document.querySelector('#newChatBtn').click());
await p.waitForTimeout(500);
const titles = () => p.evaluate(() => [...document.querySelectorAll('.session .s-name')].map((x) => x.textContent.trim()));
console.log('titles', JSON.stringify(await titles()));
await b.close();
