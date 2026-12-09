import { chromium } from "playwright";
const BASE = "http://localhost:5174";
const b = await chromium.launch();
const ctx = await b.newContext({ viewport: { width: 1440, height: 900 } });
const p = await ctx.newPage();
await p.request.post(`${BASE}/api/auth/login`, { data: { email: "admin@example.com", password: "admin123" } });
await p.goto(BASE, { waitUntil: "networkidle" });
await p.waitForTimeout(1400);
const nav = await p.evaluate(() => {
  const el = document.querySelector('aside [data-ai="nav.knowledge"]');
  const s = el?.querySelector("span");
  return { color: s ? getComputedStyle(s).color : null, parentColor: el ? getComputedStyle(el).color : null };
});
console.log("nav", JSON.stringify(nav));
// 打开第二个会话，检查消息区是否自动滚到底
await p.locator('aside [data-ai="session.row"] button[title]').nth(1).click();
await p.waitForTimeout(1500);
const chat = await p.evaluate(() => {
  const scrollers = [...document.querySelectorAll("main div, div")].filter((d) => {
    const cs = getComputedStyle(d);
    return cs.overflowY === "auto" && d.scrollHeight > d.clientHeight + 1 && !d.closest("aside");
  });
  const s = scrollers.sort((a, z) => z.scrollHeight - a.scrollHeight)[0];
  return s ? { top: Math.round(s.scrollTop), max: Math.round(s.scrollHeight - s.clientHeight) } : null;
});
console.log("chat", JSON.stringify(chat));
await p.screenshot({ path: "sidebar-nav-color.png", clip: { x: 0, y: 0, width: 300, height: 620 } });
await b.close();
