import { chromium } from "playwright";
const BASE = "http://localhost:5174";
const b = await chromium.launch();
const ctx = await b.newContext({ viewport: { width: 1440, height: 900 } });
const p = await ctx.newPage();
await p.request.post(`${BASE}/api/auth/login`, { data: { email: "admin@example.com", password: "admin123" } });
await p.goto(BASE, { waitUntil: "networkidle" });
await p.waitForTimeout(1500);
await p.locator('aside [data-ai="session.row"] button[title]').filter({ hasText: "部署要准备什么环境" }).first().click().catch(() => {});
await p.waitForTimeout(1500);
const info = await p.evaluate(() => {
  const all = [...document.querySelectorAll("[data-virtuoso-scroller], [data-testid=virtuoso-scroller]")];
  return all.map((el) => ({
    inAside: !!el.closest("aside"),
    top: Math.round(el.scrollTop),
    max: Math.round(el.scrollHeight - el.clientHeight),
  }));
});
console.log(JSON.stringify(info));
await b.close();
