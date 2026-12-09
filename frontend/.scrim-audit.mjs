import { chromium, devices } from 'playwright';

const browser = await chromium.launch();
for (const [label, vp] of [
  ['480', { width: 480, height: 864 }],
  ['390', { width: 390, height: 844 }],
]) {
  const ctx = await browser.newContext({ ...devices['iPhone 13'], viewport: vp, deviceScaleFactor: 1 });
  const page = await ctx.newPage();
  await page.request.post('http://localhost:8081/api/auth/login', {
    data: { email: 'admin@example.com', password: 'admin123' },
  });
  await page.goto('http://localhost:5174', { waitUntil: 'networkidle' });
  await page.waitForTimeout(500);
  const inView = await page.evaluate(() => {
    const el = document.querySelector('[data-ai="userMenu.trigger"]');
    const r = el?.getBoundingClientRect();
    return !!r && r.left >= 0 && r.right <= window.innerWidth;
  });
  if (!inView) {
    await page.getByRole('button', { name: /open sidebar/i }).first().click();
    await page.waitForTimeout(500);
  }
  await page.locator('[data-ai="userMenu.trigger"]').first().click();
  await page.waitForTimeout(350);
  const bg = await page.evaluate(() => {
    const o = document.querySelector('[data-testid="sidebar-overlay"]');
    return o ? getComputedStyle(o).backgroundColor : 'none';
  });
  console.log(label, 'overlay =', bg);
  await page.screenshot({ path: `scrim-045-${label}.png` });
  await ctx.close();
}
await browser.close();
