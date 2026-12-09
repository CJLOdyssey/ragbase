import { chromium } from "playwright";
const BASE = "http://localhost:5174";
const b = await chromium.launch();
for (const w of [375, 1440]) {
  const ctx = await b.newContext({ viewport: { width: w, height: 844 }, deviceScaleFactor: w === 375 ? 2 : 1 });
  const p = await ctx.newPage();
  await p.request.post(`${BASE}/api/auth/login`, { data: { email: "admin@example.com", password: "admin123" } });
  await p.goto(BASE, { waitUntil: "networkidle" });
  await p.waitForTimeout(1300);
  if (w < 768) await p.locator('button[aria-label="Open sidebar"]').first().click({ force: true });
  await p.waitForTimeout(800);
  const info = await p.evaluate(() => {
    const t = document.querySelector('aside [data-ai="session.row"] span[class*="truncate"]');
    const nav = document.querySelector('aside [data-ai="nav.knowledge"] span');
    return { titleColor: t ? getComputedStyle(t).color : null, titleFs: t ? getComputedStyle(t).fontSize : null, navFs: nav ? getComputedStyle(nav).fontSize : null };
  });
  console.log(w, JSON.stringify(info));
  if (w === 375) await p.screenshot({ path: "rows-color-375.png" });
  else {
    const box = await p.locator('aside [data-ai="session.row"]').first().boundingBox();
    await p.screenshot({ path: "rows-color-1440.png", clip: { x: 0, y: Math.max(0, Math.round(box.y) - 70), width: 280, height: 430 } });
  }
  await ctx.close();
}
await b.close();
