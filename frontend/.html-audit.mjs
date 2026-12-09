import { chromium } from 'playwright';

const file = 'file:///C:/Users/odyssey/Desktop/毕业设计/3-文档资料/修复优化方案/02b-取舍后-工作台与侧栏.html';

const browser = await chromium.launch();

for (const width of [552, 375]) {
  const page = await browser.newPage({ viewport: { width, height: 864 } });
  await page.goto(file);
  await page.waitForTimeout(700);
  const state = await page.evaluate(() => {
    const sb = document.querySelector('#sidebar');
    const expand = document.querySelector('#expandBtn');
    return {
      width: window.innerWidth,
      collapsed: sb.classList.contains('is-collapsed'),
      asideWidth: Math.round(sb.getBoundingClientRect().width),
      expandHidden: expand.hidden,
      scrollWidth: document.documentElement.scrollWidth,
    };
  });
  console.log(JSON.stringify(state));
  await page.screenshot({ path: `html-ref-${width}.png` });
  await page.close();
}

await browser.close();
