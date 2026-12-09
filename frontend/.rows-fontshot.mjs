import { chromium } from "playwright";
const BASE = "http://localhost:5174";
const b = await chromium.launch();
for (const [w, out] of [[375, "rows-fs-375.png"], [1440, "rows-fs-1440.png"]]) {
  const ctx = await b.newContext({ viewport: { width: w, height: 844 }, deviceScaleFactor: w === 375 ? 2 : 1 });
  const p = await ctx.newPage();
  await p.request.post(`${BASE}/api/auth/login`, { data: { email: "admin@example.com", password: "admin123" } });
  await p.goto(BASE, { waitUntil: "networkidle" });
  await p.waitForTimeout(1100);
  if (w < 768) await p.locator('button[aria-label="Open sidebar"]').first().click({ force: true });
  await p.waitForTimeout(800);
  const m = await p.evaluate(() => {
    const row = document.querySelector('aside [data-ai="session.row"]');
    const t = row?.querySelector('span[class*="truncate"]');
    const g = document.querySelector('aside [data-ai="session.group"]');
    const r = row?.getBoundingClientRect();
    return {
      rowH: r ? Math.round(r.height) : null, titleFont: t ? getComputedStyle(t).fontSize : null,
      titleBox: t ? Math.round(t.getBoundingClientRect().height) : null,
      groupFont: g ? getComputedStyle(g).fontSize : null,
      clip: t ? t.scrollHeight > t.clientHeight + 1 : null,
      hscroll: document.documentElement.scrollWidth > document.documentElement.clientWidth,
    };
  });
  console.log(w, JSON.stringify(m));
  if (w === 375) { await p.screenshot({ path: out }); }
  else {
    const box = await p.locator('aside [data-ai="session.row"]').first().boundingBox();
    await p.screenshot({ path: out, clip: { x: 0, y: Math.max(0, Math.round(box.y) - 80), width: 280, height: 460 } });
  }
  await ctx.close();
}
await b.close();
