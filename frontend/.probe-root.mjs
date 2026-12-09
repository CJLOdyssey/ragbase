import { chromium } from "playwright";
const BASE = "http://localhost:5174";
const b = await chromium.launch();
const ctx = await b.newContext({ viewport: { width: 1440, height: 900 } });
const p = await ctx.newPage();
await p.request.post(`${BASE}/api/auth/login`, { data: { email: "admin@example.com", password: "admin123" } });
await p.goto(BASE, { waitUntil: "networkidle" });
await p.waitForTimeout(1200);
console.log(JSON.stringify(await p.evaluate(() => ({
  htmlFs: getComputedStyle(document.documentElement).fontSize,
  htmlStyleAttr: document.documentElement.getAttribute("style"),
  bodyFs: getComputedStyle(document.body).fontSize,
  dpr: window.devicePixelRatio,
  zoom: getComputedStyle(document.documentElement).zoom,
  ls: Object.keys(localStorage).filter((k) => /font|scale|dens|zoom/i.test(k)).map((k) => k + "=" + localStorage.getItem(k)),
}))));
await b.close();
