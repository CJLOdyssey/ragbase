import { chromium } from "playwright";
const BASE = "http://localhost:5174";
const b = await chromium.launch();
const ctx = await b.newContext({ viewport: { width: 1440, height: 900 } });
const p = await ctx.newPage();
await p.request.post(`${BASE}/api/auth/login`, { data: { email: "admin@example.com", password: "admin123" } });
await p.goto(BASE, { waitUntil: "networkidle" });
await p.waitForTimeout(1400);
const r = await p.evaluate(() => {
  const nav = document.querySelector('aside [data-ai="nav.knowledge"]');
  const navSpan = nav?.querySelector("span");
  const recent = [...document.querySelectorAll("aside div")].find((d) => d.textContent?.trim() === "最近对话");
  const title = document.querySelector('aside [data-ai="session.row"] span[class*="truncate"]');
  const row = document.querySelector('aside [data-ai="session.row"]');
  const cs = (el) => (el ? { fs: getComputedStyle(el).fontSize, lh: getComputedStyle(el).lineHeight, fw: getComputedStyle(el).fontWeight } : null);
  return { navBtn: cs(nav), navSpan: cs(navSpan), recent: cs(recent), title: cs(title), rowH: row ? Math.round(row.getBoundingClientRect().height) : null };
});
console.log(JSON.stringify(r));
await b.close();
