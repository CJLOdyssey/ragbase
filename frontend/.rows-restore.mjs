import { chromium } from 'playwright';

const BASE = 'http://localhost:5175';
const b = await chromium.launch();

// 还原被验证脚本改名的会话
{
  const ctx = await b.newContext({ viewport: { width: 1440, height: 900 } });
  const p = await ctx.newPage();
  await p.request.post(`${BASE}/api/auth/login`, {
    data: { email: 'admin@example.com', password: 'admin123' },
  });
  await p.goto(BASE, { waitUntil: 'networkidle' });
  await p.waitForTimeout(1200);
  const target = p.locator('aside [data-ai="session.row"]').filter({ has: p.locator('button[title="行的重命名验证"]') });
  if (await target.count()) {
    await target.first().locator('[data-ai="session.more"]').click();
    await p.waitForTimeout(250);
    await p.locator('[role="menu"] [role="menuitem"]').first().click();
    await p.waitForTimeout(250);
    const input = p.locator('aside input').first();
    await input.fill('如何申请年假?');
    await input.press('Enter');
    await p.waitForTimeout(500);
  }
  console.log('restored:', await p.evaluate(() => !!document.querySelector('aside [data-ai="session.row"] button[title="如何申请年假?"]')));
  await ctx.close();
}

// 移动端干净截图
{
  const ctx = await b.newContext({ viewport: { width: 375, height: 844 }, deviceScaleFactor: 2 });
  const p = await ctx.newPage();
  await p.request.post(`${BASE}/api/auth/login`, {
    data: { email: 'admin@example.com', password: 'admin123' },
  });
  await p.goto(BASE, { waitUntil: 'networkidle' });
  await p.waitForTimeout(1000);
  await p.locator('button[aria-label="Open sidebar"]').first().click({ force: true });
  await p.waitForTimeout(900);
  await p.screenshot({ path: 'rows-m375.png' });
  const aside = await p.locator('aside').boundingBox();
  await p.screenshot({ path: 'rows-m375-list.png', clip: { x: 0, y: 260, width: Math.round(aside.width), height: 420 } });
  await ctx.close();
}

await b.close();
