import { chromium, devices } from 'playwright';

const BASE = 'http://localhost:5174';
const API = 'http://localhost:8081';

const browser = await chromium.launch();
const context = await browser.newContext({
  ...devices['iPhone 13'],
  storageState: undefined,
});
const page = await context.newPage();

const login = await page.request.post(`${API}/api/auth/login`, {
  data: { email: 'e2e@test.com', password: 'Test@1234' },
});
console.log('login', login.status());

await page.goto(BASE, { waitUntil: 'networkidle' });
await page.waitForTimeout(1200);

const metrics = async (label) => {
  const m = await page.evaluate(() => {
    const de = document.documentElement;
    return {
      innerWidth: window.innerWidth,
      scrollWidth: de.scrollWidth,
      clientWidth: de.clientWidth,
      bodyScrollWidth: document.body.scrollWidth,
    };
  });
  console.log(label, JSON.stringify(m), m.scrollWidth > m.clientWidth + 1 ? 'HORIZONTAL_OVERFLOW' : 'ok');
  return m;
};

await metrics('closed');
await page.screenshot({ path: 'mobile-audit-closed.png' });

const openBtn = page.getByRole('button', { name: /Open sidebar/i });
if (await openBtn.count()) {
  await openBtn.click();
} else {
  console.log('no open button found');
}
await page.waitForTimeout(500);
await metrics('drawer-open');
await page.screenshot({ path: 'mobile-audit-drawer.png' });

const box = await page.locator('aside').first().boundingBox();
console.log('aside box', JSON.stringify(box));

const touch = await page.evaluate(() => {
  const result = [];
  for (const el of document.querySelectorAll('button, a[href], [role="button"]')) {
    const r = el.getBoundingClientRect();
    if (r.width === 0 || r.height === 0) continue;
    if (r.width < 40 || r.height < 40) {
      result.push({
        label: (el.getAttribute('aria-label') || el.textContent || '').trim().slice(0, 24),
        w: Math.round(r.width),
        h: Math.round(r.height),
      });
    }
  }
  return result;
});
console.log('touch targets < 40px:', JSON.stringify(touch.slice(0, 12)), 'count=', touch.length);

const font = await page.evaluate(() => {
  const el = document.querySelector('textarea');
  if (!el) return null;
  const cs = getComputedStyle(el);
  return { fontSize: cs.fontSize, lineHeight: cs.lineHeight };
});
console.log('textarea font', JSON.stringify(font));

// 打开用户菜单，复现截图里的状态
const userTrigger = page.getByRole('button', { name: /在线状态/ });
if (await userTrigger.count()) {
  await userTrigger.first().click();
  await page.waitForTimeout(500);
  await page.screenshot({ path: 'mobile-audit-usermenu.png' });
  await metrics('drawer+usermenu');
}

await browser.close();
