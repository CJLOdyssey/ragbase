import { chromium } from 'playwright';
const FILE = 'file:///C:/Users/odyssey/Desktop/毕业设计/3-文档资料/修复优化方案/02b-取舍后-工作台与侧栏.html';
const browser = await chromium.launch();

for (const w of [375, 1440]) {
  const page = await browser.newPage({ viewport: { width: w, height: 844 } });
  const errs = [];
  page.on('pageerror', (e) => errs.push(String(e)));
  await page.goto(FILE);
  await page.waitForTimeout(500);
  await page.evaluate(() => document.querySelector('#newChatBtn').click());
  if (w < 768) {
    await page.evaluate(() => window.setNavDrawer(true));
  }
  await page.waitForTimeout(500);
  await page.screenshot({ path: `htmlfix-${w}.png` });

  await page.evaluate(() => document.querySelector('.s-more').click());
  await page.waitForTimeout(300);
  const info = await page.evaluate(() => {
    const m = document.querySelector('.session-menu');
    if (!m) return { open: false };
    const r = m.getBoundingClientRect();
    return {
      open: true,
      rect: [r.left, r.top, r.width, r.height].map(Math.round),
      fullyVisible: r.left >= 0 && r.top >= 0 && r.right <= innerWidth && r.bottom <= innerHeight,
      items: [...m.querySelectorAll('button')].map((b) => Math.round(b.getBoundingClientRect().height)),
    };
  });
  console.log(w, JSON.stringify({ ...info, errs }));
  if (w === 375) await page.screenshot({ path: 'htmlfix-375-menu.png' });

  await page.keyboard.press('Escape');
  await page.waitForTimeout(200);
  console.log(w, 'escClosed', await page.evaluate(() => !document.querySelector('.session-menu')));

  await page.evaluate(() => document.querySelector('.s-more').click());
  await page.waitForTimeout(200);
  await page.mouse.click(20, 700);
  await page.waitForTimeout(200);
  console.log(w, 'outsideClosed', await page.evaluate(() => !document.querySelector('.session-menu')));
  await page.close();
}
await browser.close();
