import { chromium } from 'playwright';

const BASE = 'http://localhost:5174';
const b = await chromium.launch();
const ctx = await b.newContext({ viewport: { width: 1440, height: 900 } });
const p = await ctx.newPage();
await p.request.post(`${BASE}/api/auth/login`, {
  data: { email: 'admin@example.com', password: 'admin123' },
});
await p.goto(BASE, { waitUntil: 'networkidle' });
await p.waitForTimeout(1800);
await p.screenshot({ path: 'unified-sidebar.png', clip: { x: 0, y: 0, width: 300, height: 900 } });
await p.locator('[data-ai="nav.knowledge"]').first().click();
await p.waitForTimeout(1500);
await p.screenshot({ path: 'unified-knowledge.png', clip: { x: 0, y: 0, width: 1440, height: 760 } });
await b.close();
