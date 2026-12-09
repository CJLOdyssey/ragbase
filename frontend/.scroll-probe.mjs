import { chromium } from "playwright";
const BASE = "http://localhost:5174";
const b = await chromium.launch();
const ctx = await b.newContext({ viewport: { width: 1440, height: 900 } });
const p = await ctx.newPage();
await p.request.post(`${BASE}/api/auth/login`, { data: { email: "admin@example.com", password: "admin123" } });
await p.goto(BASE, { waitUntil: "networkidle" });
await p.waitForTimeout(1400);
await p.evaluate(() => {
  const s = [...document.querySelectorAll("aside div")].find((d) => ["auto","scroll"].includes(getComputedStyle(d).overflowY));
  window.__s = s; s.__tag = "keep";
  window.__samples = [];
  const t0 = performance.now();
  const tick = () => { window.__samples.push([Math.round(performance.now() - t0), Math.round(s.scrollTop)]); if (performance.now() - t0 < 1200) requestAnimationFrame(tick); };
  tick();
});
const titlesBefore = await p.evaluate(() => [...document.querySelectorAll('aside [data-ai="session.row"] button[title]')].map((b) => b.title));
await p.locator('aside [data-ai="session.row"] button[title]').nth(2).click();
await p.waitForTimeout(1300);
const out = await p.evaluate(() => ({
  sameNode: window.__s.__tag === "keep",
  inDoc: document.contains(window.__s),
  scrollTop: Math.round(window.__s.scrollTop),
  samples: window.__samples.filter((_, i) => i % 4 === 0).slice(0, 14),
  active: document.querySelector('aside [aria-current="true"]')?.getAttribute("title") ?? null,
  titles: [...document.querySelectorAll('aside [data-ai="session.row"] button[title]')].map((b) => b.title),
}));
console.log("before", JSON.stringify(titlesBefore));
console.log("after", JSON.stringify(out));
await b.close();
