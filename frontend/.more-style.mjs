import { chromium } from 'playwright';
const FILE = 'file:///C:/Users/odyssey/Desktop/毕业设计/3-文档资料/修复优化方案/02b-取舍后-工作台与侧栏.html';
const b = await chromium.launch();

const shoot = async (p, name) => {
  const row = p.locator('.session-row').first();
  const box = await row.boundingBox();
  const x = Math.max(0, Math.round(box.x) - 4);
  await p.screenshot({ path: name, clip: { x, y: Math.round(box.y) - 6, width: Math.round(box.width) + 8, height: Math.round(box.height) + 12 } });
};

for (const w of [375, 1440]) {
  const p = await b.newPage({ viewport: { width: w, height: 844 } });
  await p.goto(FILE);
  await p.waitForTimeout(500);
  await p.evaluate(() => document.querySelector('#newChatBtn').click());
  await p.waitForTimeout(500);
  if (w < 768) { await p.evaluate(() => document.querySelector('#expandBtn').click()); await p.waitForTimeout(1600); }
  const row = p.locator('.session-row').first();
  const box = await row.boundingBox();

  await shoot(p, `more-rest-${w}.png`);
  await p.mouse.move(box.x + box.width * 0.4, box.y + box.height / 2);
  await p.waitForTimeout(220);
  await shoot(p, `more-rowhover-${w}.png`);
  await p.mouse.move(box.x + box.width - 20, box.y + box.height / 2);
  await p.waitForTimeout(220);
  await shoot(p, `more-hover-${w}.png`);
  console.log(w, await p.evaluate(() => {
    const m = document.querySelector('.s-more');
    const before = getComputedStyle(m, '::before');
    return { beforeBg: before.backgroundColor, w: before.width, r: before.borderRadius, color: getComputedStyle(m).color };
  }));
  await p.close();
}
await b.close();
