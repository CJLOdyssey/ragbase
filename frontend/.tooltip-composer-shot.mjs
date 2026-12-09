import { chromium } from 'playwright';

const BASE = 'http://localhost:5174';
const b = await chromium.launch();
const ctx = await b.newContext({ viewport: { width: 1440, height: 900 } });
const p = await ctx.newPage();
await p.request.post(`${BASE}/api/auth/login`, {
  data: { email: 'admin@example.com', password: 'admin123' },
});
await p.goto(BASE, { waitUntil: 'networkidle' });
await p.waitForTimeout(1600);
const enhance = p.locator('[data-ai="composer.enhance"]');
await enhance.first().hover();
await p.waitForTimeout(500);
const box = await enhance.first().boundingBox();
await p.screenshot({
  path: 'tooltip-composer.png',
  clip: { x: Math.max(0, box.x - 300), y: Math.max(0, box.y - 70), width: 420, height: 130 },
});
await b.close();
