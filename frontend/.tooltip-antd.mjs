import { chromium } from 'playwright';

const BASE = 'http://localhost:5174';
const b = await chromium.launch();
const ctx = await b.newContext({ viewport: { width: 1440, height: 900 } });
const p = await ctx.newPage();
await p.request.post(`${BASE}/api/auth/login`, {
  data: { email: 'admin@example.com', password: 'admin123' },
});
await p.goto(BASE, { waitUntil: 'networkidle' });
await p.waitForTimeout(1500);

const tip = () => p.locator('.ant-tooltip-container:visible');
const rows = p.locator('aside [data-ai="session.row"]');
const count = await rows.count();

const info = [];
for (let i = 0; i < count; i += 1) {
  info.push(
    await rows.nth(i).evaluate((row) => {
      const t = row.querySelector('[data-session-title]');
      return {
        title: t?.textContent,
        truncated: t ? t.scrollWidth > t.clientWidth + 1 : null,
      };
    }),
  );
}

const longIdx = info.findIndex((r) => r.truncated);
const shortIdx = info.findIndex((r) => r.truncated === false);

const row = rows.nth(longIdx);
await row.hover();
const early = await tip().count();
await p.waitForTimeout(620);
const appeared = await tip();
const style = await appeared.first().evaluate((el) => {
  const root = el.closest('.ant-tooltip');
  const s = getComputedStyle(el);
  return {
    bg: s.backgroundColor,
    color: s.color,
    radius: s.borderRadius,
    fontSize: s.fontSize,
    padding: s.padding,
    rootMaxWidth: root ? getComputedStyle(root).maxWidth : null,
    z: root ? getComputedStyle(root).zIndex : null,
  };
});
console.log(
  'long',
  JSON.stringify({ early, tip: await appeared.count(), text: await appeared.first().innerText(), style }),
);
const box = await row.boundingBox();
await p.screenshot({
  path: 'tooltip-row.png',
  clip: { x: 0, y: Math.max(0, box.y - 30), width: 330, height: 200 },
});
await p.mouse.move(700, 420);
await p.waitForTimeout(900);
console.log('after leave', await tip().count());

await rows.nth(shortIdx).hover();
await p.waitForTimeout(700);
console.log('short', await tip().count());

// 键盘聚焦到「被截断」的行
await p.mouse.move(700, 420);
await p.waitForTimeout(300);
await p.evaluate(
  (idx) =>
    document
      .querySelectorAll('aside [data-ai="session.row"]')
      [idx]?.querySelector('button')
      ?.focus(),
  longIdx,
);
await p.waitForTimeout(700);
console.log('focus truncated', await tip().count());

// 与输入区增强按钮工具提示做同款对比
await p.mouse.move(700, 420);
await p.waitForTimeout(500);
const enhance = p.locator('[data-ai="composer.enhance"]');
if (await enhance.count()) {
  await enhance.first().hover();
  await p.waitForTimeout(700);
  const t = tip();
  if (await t.count()) {
    const st = await t.first().evaluate((el) => {
      const s = getComputedStyle(el);
      return { bg: s.backgroundColor, color: s.color, radius: s.borderRadius, fontSize: s.fontSize, padding: s.padding };
    });
    console.log('enhance', JSON.stringify({ text: await t.first().innerText(), style: st }));
    const ebox = await enhance.first().boundingBox();
    await p.screenshot({
      path: 'tooltip-composer.png',
      clip: { x: Math.max(0, ebox.x - 260), y: Math.max(0, ebox.y - 80), width: 360, height: 150 },
    });
  }
}

await b.close();
