const { chromium } = require('playwright');

(async () => {
  const browser = await chromium.launch();
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
  const errors = [];
  page.on('console', (m) => {
    if (m.type() === 'error') errors.push(m.text());
  });
  page.on('pageerror', (e) => errors.push('pageerror: ' + e.message));
  try {
    await page.goto('http://localhost:5174/', { waitUntil: 'networkidle', timeout: 45000 });
    await page.waitForTimeout(1500);
    console.log('URL:', page.url());
    console.log('TITLE:', await page.title());
    const text = (await page.locator('body').innerText()).replace(/\s+/g, ' ').slice(0, 300);
    console.log('BODY:', text);
    await page.screenshot({ path: 'tmp/startup_check.png', fullPage: false });
    console.log('SHOT: tmp/startup_check.png');
  } catch (e) {
    console.log('NAV_ERROR:', e.message);
  }
  console.log('CONSOLE_ERRORS:', errors.length ? JSON.stringify(errors.slice(0, 6)) : 'none');
  await browser.close();
})();
