import { chromium } from 'playwright';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const AXE = require.resolve('axe-core');

const browser = await chromium.launch();
const ctx = await browser.newContext({ viewport: { width: 375, height: 844 } });
const page = await ctx.newPage();
await page.request.post('http://localhost:8081/api/auth/login', {
  data: { email: 'admin@example.com', password: 'admin123' },
});
await page.goto('http://localhost:5174', { waitUntil: 'networkidle' });
await page.waitForTimeout(900);
const openBtn = page.locator('button[aria-label="Open sidebar"]');
if (await openBtn.count()) {
  await openBtn.first().click({ force: true });
  await page.waitForTimeout(400);
}
await page.addScriptTag({ path: AXE });
const out = await page.evaluate(async () => {
  const res = await window.axe.run(document, {
    runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'] },
  });
  return res.violations.map((v) => ({
    id: v.id,
    impact: v.impact,
    nodes: v.nodes.map((n) => n.target.join(' ')),
  }));
});
console.log(JSON.stringify(out, null, 1));
await browser.close();
