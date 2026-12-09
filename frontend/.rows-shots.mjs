import { chromium } from "playwright";
const BASE = "http://localhost:5174";
const b = await chromium.launch();

{
  const ctx = await b.newContext({ viewport: { width: 375, height: 844 }, deviceScaleFactor: 2 });
  const p = await ctx.newPage();
  await p.request.post(`${BASE}/api/auth/login`, { data: { email: "admin@example.com", password: "admin123" } });
  await p.goto(BASE, { waitUntil: "networkidle" });
  await p.waitForTimeout(1000);
  await p.locator('button[aria-label="Open sidebar"]').first().click({ force: true });
  await p.waitForTimeout(900);
  await p.screenshot({ path: "rows-m375.png" });
  const a = await p.locator("aside").boundingBox();
  await p.screenshot({ path: "rows-m375-list.png", clip: { x: 0, y: 700, width: Math.round(a.width), height: 700 } });
  await ctx.close();
}

{
  const ctx = await b.newContext({ viewport: { width: 1440, height: 900 } });
  const p = await ctx.newPage();
  await p.request.post(`${BASE}/api/auth/login`, { data: { email: "admin@example.com", password: "admin123" } });
  await p.goto(BASE, { waitUntil: "networkidle" });
  await p.waitForTimeout(1200);
  const rows = p.locator('aside [data-ai="session.row"]');
  const box = await rows.nth(1).boundingBox();
  await p.mouse.move(box.x + box.width * 0.5, box.y + box.height / 2);
  await p.waitForTimeout(300);
  await p.screenshot({ path: "rows-1440-list.png", clip: { x: 0, y: Math.max(0, Math.round(box.y) - 100), width: 280, height: 520 } });
  await ctx.close();
}
await b.close();
