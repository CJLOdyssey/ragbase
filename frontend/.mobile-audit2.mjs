import { chromium } from 'playwright';

const BASE = 'http://localhost:5174';

const browser = await chromium.launch();
const context = await browser.newContext({
  viewport: { width: 480, height: 864 },
  deviceScaleFactor: 1,
  isMobile: true,
  hasTouch: true,
});
const page = await context.newPage();
const login = await page.request.post('http://localhost:8081/api/auth/login', {
  data: { email: 'admin@example.com', password: 'admin123' },
});
console.log('login', login.status());

await page.goto(BASE, { waitUntil: 'networkidle' });
await page.waitForTimeout(1500);

const probe = async (label) => {
  const data = await page.evaluate(() => {
    const main = document.querySelector('main');
    const scrollable = [...document.querySelectorAll('main *')]
      .filter((el) => el.scrollHeight > el.clientHeight + 4 && el.clientHeight > 40)
      .slice(0, 3)
      .map((el) => ({ tag: el.tagName, cls: el.className?.toString().slice(0, 60), sh: el.scrollHeight, ch: el.clientHeight }));
    return {
      mainText: (main?.innerText || '').replace(/\s+/g, ' ').slice(0, 120),
      mainHeight: main?.getBoundingClientRect().height,
      scrollable,
    };
  });
  console.log(label, JSON.stringify(data));
};

await probe('home');

// 打开抽屉
const openBtn = page.getByRole('button', { name: /Open sidebar/i });
if (await openBtn.count()) await openBtn.click();
await page.waitForTimeout(400);

// 点击第一个会话
const conv = page.locator('aside button').filter({ hasText: /如何申请年假|你好/ }).first();
if (await conv.count()) {
  await conv.click();
  await page.waitForTimeout(2000);
} else {
  console.log('no conversation button');
}
await probe('after-open-conversation');
await page.screenshot({ path: 'mobile-audit-chat.png' });

const overlay = await page.evaluate(() => {
  const el = document.querySelector('[data-testid="sidebar-overlay"]');
  if (!el) return null;
  const cs = getComputedStyle(el);
  return { background: cs.backgroundColor, z: cs.zIndex };
});
console.log('overlay', JSON.stringify(overlay));

await browser.close();
