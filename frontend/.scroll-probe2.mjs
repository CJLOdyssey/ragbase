import { chromium } from "playwright";
const BASE = "http://localhost:5174";
const b = await chromium.launch();

async function run(w, label) {
  const ctx = await b.newContext({ viewport: { width: w, height: 844 } });
  const p = await ctx.newPage();
  await p.request.post(`${BASE}/api/auth/login`, { data: { email: "admin@example.com", password: "admin123" } });
  await p.goto(BASE, { waitUntil: "networkidle" });
  await p.waitForTimeout(1400);
  if (w < 768) { await p.locator('button[aria-label="Open sidebar"]').first().click({ force: true }); await p.waitForTimeout(900); }
  const st = await p.evaluate(() => {
    const s = [...document.querySelectorAll("aside div")].find((d) => ["auto","scroll"].includes(getComputedStyle(d).overflowY));
    window.__s = s; s.scrollTop = 160;
    return { before: Math.round(s.scrollTop), max: Math.round(s.scrollHeight - s.clientHeight), rows: document.querySelectorAll('aside [data-ai="session.row"]').length };
  });
  await p.locator('aside [data-ai="session.row"] button[title]').nth(3).click();
  await p.waitForTimeout(900);
  const after = await p.evaluate(() => ({ after: Math.round(window.__s.scrollTop), max: Math.round(window.__s.scrollHeight - window.__s.clientHeight) }));
  console.log(label, JSON.stringify({ ...st, ...after }));
  await ctx.close();
}
await run(1440, "1440");
await run(375, "375");
await b.close();
