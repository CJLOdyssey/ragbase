import { chromium } from "playwright";
import { createRequire } from "node:module";
const require = createRequire(import.meta.url);
const AXE = require.resolve("axe-core");
const BASE = "http://localhost:5174";
const b = await chromium.launch();
for (const w of [375, 1440]) {
  const ctx = await b.newContext({ viewport: { width: w, height: 844 } });
  const p = await ctx.newPage();
  await p.request.post(`${BASE}/api/auth/login`, { data: { email: "admin@example.com", password: "admin123" } });
  await p.goto(BASE, { waitUntil: "networkidle" });
  await p.waitForTimeout(1400);
  if (w < 768) { await p.locator('button[aria-label="Open sidebar"]').first().click({ force: true }); await p.waitForTimeout(900); }
  await p.addScriptTag({ path: AXE });
  const r = await p.evaluate(async () => {
    const res = await window.axe.run(document, { runOnly: { type: "tag", values: ["wcag2a","wcag2aa","wcag21a","wcag21aa"] } });
    const row = document.querySelector('aside [data-ai="session.row"]');
    return { rows: document.querySelectorAll('aside [data-ai="session.row"]').length, rowH: row ? Math.round(row.getBoundingClientRect().height) : null, n: res.violations.length, ids: res.violations.map((v) => v.id) };
  });
  console.log(w, JSON.stringify(r));
  await ctx.close();
}
await b.close();
