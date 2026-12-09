import { chromium } from "playwright";
const BASE = "http://localhost:5174";
const b = await chromium.launch();
const ctx = await b.newContext({ viewport: { width: 1440, height: 900 } });
const p = await ctx.newPage();
await p.request.post(`${BASE}/api/auth/login`, { data: { email: "admin@example.com", password: "admin123" } });
await p.goto(BASE, { waitUntil: "networkidle" });
await p.waitForTimeout(1500);
for (const name of ["RagBase 的检索流程", "如何申请年假"]) {
  await p.locator('aside [data-ai="session.row"] button[title]').filter({ hasText: name }).first().click().catch(() => {});
  await p.waitForTimeout(1600);
  const r = await p.evaluate(() => {
    const el = [...document.querySelectorAll("[data-virtuoso-scroller], [data-testid=virtuoso-scroller]")].find((e) => !e.closest("aside"));
    const side = [...document.querySelectorAll("[data-virtuoso-scroller], [data-testid=virtuoso-scroller]")].find((e) => e.closest("aside"));
    return { chatTop: el ? Math.round(el.scrollTop) : null, chatMax: el ? Math.round(el.scrollHeight - el.clientHeight) : null, sideTop: side ? Math.round(side.scrollTop) : null };
  });
  console.log(name, JSON.stringify(r));
}
await b.close();
