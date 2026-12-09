import { chromium } from 'playwright';
const FILE = 'file:///C:/Users/odyssey/Desktop/毕业设计/3-文档资料/修复优化方案/02b-取舍后-工作台与侧栏.html';
const b = await chromium.launch();
const p = await b.newPage({ viewport: { width: 375, height: 844 } });
await p.goto(FILE);
await p.waitForTimeout(400);
await p.evaluate(() => { document.querySelector('#newChatBtn').click(); window.setNavDrawer(true); });
await p.waitForTimeout(500);
await p.evaluate(() => document.querySelector('.s-more').click());
await p.waitForTimeout(400);
console.log(JSON.stringify(await p.evaluate(() => {
  const m = document.querySelector('.session-menu');
  const r = m.getBoundingClientRect();
  const cx = r.left + r.width / 2, cy = r.top + r.height / 2;
  const top = document.elementFromPoint(cx, cy);
  const cs = getComputedStyle(m);
  return {
    rect: [r.left, r.top, r.width, r.height].map(Math.round),
    hit: top ? (top.className || top.tagName) : null,
    hitInMenu: top ? !!top.closest('.session-menu') : false,
    menuZ: cs.zIndex, menuPos: cs.position, opacity: cs.opacity, bg: cs.backgroundColor,
    parentTag: m.parentElement.tagName,
    sidebarZ: getComputedStyle(document.querySelector('#sidebar')).zIndex,
    sidebarPos: getComputedStyle(document.querySelector('#sidebar')).position,
  };
})));
await p.screenshot({ path: 'menu-debug.png' });
await b.close();
