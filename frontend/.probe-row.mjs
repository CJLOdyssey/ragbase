import { chromium } from "playwright";
const b = await chromium.launch();
const ctx = await b.newContext({ viewport: { width: 1440, height: 900 } });
const p = await ctx.newPage();
await p.request.post("http://localhost:5175/api/auth/login", { data: { email: "admin@example.com", password: "admin123" } });
await p.goto("http://localhost:5175", { waitUntil: "networkidle" });
await p.waitForTimeout(1200);
const before = await p.evaluate(() => document.querySelector('aside [data-ai="session.row"] button[title]')?.outerHTML.slice(0, 220));
await p.locator('aside [data-ai="session.row"] button[title]').nth(2).click();
await p.waitForTimeout(500);
const after = await p.evaluate(() => ({
  html: document.querySelector('aside [data-ai="session.row"] button[title]')?.outerHTML.slice(0, 220),
  currents: [...document.querySelectorAll('aside [aria-current]')].map((e) => e.getAttribute("aria-current")),
}));
console.log("before:", before);
console.log("after:", JSON.stringify(after));
await b.close();
