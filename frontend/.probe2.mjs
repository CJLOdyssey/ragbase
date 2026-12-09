import { chromium } from 'playwright';
const FILE = 'file:///C:/Users/odyssey/Desktop/毕业设计/3-文档资料/修复优化方案/02b-取舍后-工作台与侧栏.html';
const b = await chromium.launch();
const p = await b.newPage({ viewport: { width: 375, height: 844 } });
p.on('pageerror', (e) => console.log('ERR', String(e)));
await p.goto(FILE);
await p.waitForTimeout(400);
console.log(JSON.stringify(await p.evaluate(() => ({
  hasExpand: !!document.querySelector('#expandBtn'),
  expandBox: (() => { const el = document.querySelector('#expandBtn'); if (!el) return null; const r = el.getBoundingClientRect(); return [Math.round(r.width), Math.round(r.height)]; })(),
  sbCls: document.querySelector('#sidebar').className,
  mq: window.matchMedia('(max-width:767px)').matches,
  mobileFn: typeof window.isMobileViewport === 'function' ? window.isMobileViewport() : 'missing',
  bodyCls: document.body.className,
}))));
await p.evaluate(() => { document.querySelector('#expandBtn').click(); });
await p.waitForTimeout(600);
console.log(JSON.stringify(await p.evaluate(() => ({
  sbCls: document.querySelector('#sidebar').className,
  sbX: Math.round(document.querySelector('#sidebar').getBoundingClientRect().left),
  bodyCls: document.body.className,
}))));
await b.close();
