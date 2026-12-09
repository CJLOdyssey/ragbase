const { chromium } = require('playwright');

(async () => {
  const browser = await chromium.launch();
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
  const errors = [];
  page.on('pageerror', (e) => errors.push('pageerror: ' + e.message));
  const failed = [];
  page.on('response', (r) => {
    if (r.status() >= 400 && r.url().includes('/api/')) failed.push(r.status() + ' ' + r.url());
  });
  try {
    await page.goto('http://localhost:5174/', { waitUntil: 'networkidle', timeout: 45000 });
    await page.fill('input[placeholder*="邮箱"]', 'admin@example.com');
    await page.fill('input[placeholder*="密码"]', 'Admin@1234');
    await page.getByRole('button', { name: '登录', exact: true }).last().click();
    await page.waitForTimeout(4000);
    const body = (await page.locator('body').innerText()).replace(/\s+/g, ' ').slice(0, 260);
    console.log('AFTER_LOGIN_URL:', page.url());
    console.log('AFTER_LOGIN_BODY:', body);
    console.log('LOGIN_MODAL_STILL_OPEN:', await page.locator('text=登录以继续').count());
    await page.screenshot({ path: 'tmp/startup_logged_in.png' });
    console.log('SHOT: tmp/startup_logged_in.png');
  } catch (e) {
    console.log('FLOW_ERROR:', e.message);
  }
  console.log('API_FAILED:', failed.length ? JSON.stringify(failed.slice(0, 8)) : 'none');
  console.log('PAGE_ERRORS:', errors.length ? JSON.stringify(errors.slice(0, 5)) : 'none');
  await browser.close();
})();
