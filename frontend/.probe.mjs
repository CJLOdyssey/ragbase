import { chromium, devices } from 'playwright';

const browser = await chromium.launch();
const ctx = await browser.newContext({ ...devices['iPhone 13'], viewport: { width: 390, height: 844 }, deviceScaleFactor: 1 });
const page = await ctx.newPage();
await page.goto('http://localhost:5174', { waitUntil: 'networkidle' });
const btns = await page.evaluate(() =>
  [...document.querySelectorAll('button')].map((b) => ({
    ai: b.getAttribute('data-ai'),
    aria: b.getAttribute('aria-label'),
    title: b.getAttribute('title'),
    text: (b.textContent || '').trim().slice(0, 10),
    hidden: b.offsetParent === null,
  })).filter((b) => !b.hidden).slice(0, 25),
);
console.log(JSON.stringify(btns, null, 1));
await browser.close();
