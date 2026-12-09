import { chromium } from 'playwright';

const BASE = 'http://localhost:5174';
const widths = [320, 375, 640, 768, 1024, 1440];

const browser = await chromium.launch();
const results = [];

for (const width of widths) {
  const context = await browser.newContext({
    viewport: { width, height: 800 },
    isMobile: width < 768,
    hasTouch: width < 768,
  });
  const page = await context.newPage();
  await page.request.post('http://localhost:8081/api/auth/login', {
    data: { email: 'e2e@test.com', password: 'Test@1234' },
  });
  await page.goto(BASE, { waitUntil: 'networkidle' });
  await page.waitForTimeout(900);

  const closed = await page.evaluate(() => ({
    sw: document.documentElement.scrollWidth,
    cw: document.documentElement.clientWidth,
  }));

  let open = null;
  const toggle = page.getByRole('button', { name: /Open sidebar/i });
  if (await toggle.count()) {
    await toggle.click();
    await page.waitForTimeout(400);
    open = await page.evaluate(() => ({
      sw: document.documentElement.scrollWidth,
      cw: document.documentElement.clientWidth,
      asideW: Math.round(document.querySelector('aside')?.getBoundingClientRect().width ?? 0),
      scrim: getComputedStyle(document.querySelector('[data-testid="sidebar-overlay"]')).backgroundColor,
    }));
  }

  const smallTouch = await page.evaluate(() => {
    let n = 0;
    for (const el of document.querySelectorAll('button, a[href], [role="button"]')) {
      const r = el.getBoundingClientRect();
      if (r.width === 0 || r.height === 0 || r.width >= 40 && r.height >= 40) continue;
      n += 1;
    }
    return n;
  });

  results.push({ width, closed, open, smallTouch });
  console.log(JSON.stringify(results.at(-1)));
  await context.close();
}

await browser.close();
