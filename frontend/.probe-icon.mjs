import { chromium } from "playwright";
const b = await chromium.launch();
const ctx = await b.newContext({ viewport: { width: 1440, height: 900 } });
const p = await ctx.newPage();
await p.request.post("http://localhost:5174/api/auth/login", { data: { email: "admin@example.com", password: "admin123" } });
await p.goto("http://localhost:5174", { waitUntil: "networkidle" });
await p.waitForTimeout(1400);
const r = await p.evaluate(() => {
  const btn = document.querySelector('aside [data-ai="nav.knowledge"]');
  const svg = btn?.querySelector("svg");
  return { svgColor: svg ? getComputedStyle(svg).color : null, btnColor: btn ? getComputedStyle(btn).color : null };
});
console.log(JSON.stringify(r));
await b.close();
