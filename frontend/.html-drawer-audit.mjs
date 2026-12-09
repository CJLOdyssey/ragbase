import { chromium } from 'playwright';

const OLD = 'file:///C:/Users/odyssey/Desktop/毕业设计/3-文档资料/修复优化方案/02b-取舍后-工作台与侧栏.优化前备份.html';
const NEW = 'file:///C:/Users/odyssey/Desktop/毕业设计/3-文档资料/修复优化方案/02b-取舍后-工作台与侧栏.html';

const browser = await chromium.launch();

async function shot(file, width, { open, out }) {
  const page = await browser.newPage({ viewport: { width, height: 844 }, deviceScaleFactor: 1 });
  await page.goto(file);
  await page.waitForTimeout(900);
  const collapsed = await page.evaluate(() => document.querySelector('#sidebar').classList.contains('is-collapsed'));
  const expandHidden = await page.evaluate(() => document.querySelector('#expandBtn').hidden);
  if (open) {
    await page.evaluate(() => document.querySelector('#expandBtn').click());
    await page.waitForTimeout(2000);
  }
  const geo = await page.evaluate(() => {
    const sb = document.querySelector('#sidebar');
    const sc = document.querySelector('#navScrim');
    const r = sb.getBoundingClientRect();
    const cs = sc ? getComputedStyle(sc) : null;
    const vw = window.innerWidth;
    return {
      vw,
      cls: sb.className,
      sidebarW: Math.round(r.width),
      sidebarX: Math.round(r.x),
      mainVisible: vw - Math.max(0, Math.round(r.right)),
      scrim: cs ? cs.backgroundColor : 'none',
      scrimOpacity: cs ? cs.opacity : 'none',
      scrimOpen: sc ? sc.classList.contains('is-open') : false,
      scrollW: document.documentElement.scrollWidth,
    };
  });
  console.log(`${out} `, JSON.stringify({ collapsed, ...geo }));
  await page.screenshot({ path: out });
  await page.close();
}

for (const [tag, w] of [['390', 390], ['480', 480]]) {
  await shot(OLD, w, { open: true, out: `before-${tag}.png` });
  await shot(NEW, w, { open: false, out: `after-${tag}-closed.png` });
  await shot(NEW, w, { open: true, out: `after-${tag}.png` });
}

await shot(NEW, 768, { open: false, out: 'after-768.png' });
await shot(NEW, 1440, { open: false, out: 'after-1440.png' });
await browser.close();
