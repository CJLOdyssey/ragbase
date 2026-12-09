import { chromium } from "playwright";
const b = await chromium.launch();
const ctx = await b.newContext({ viewport: { width: 1440, height: 900 } });
const p = await ctx.newPage();
p.on("pageerror", (e) => console.log("pageerror", String(e).slice(0, 200)));
await p.request.post("http://localhost:5174/api/auth/login", { data: { email: "admin@example.com", password: "admin123" } });
await p.goto("http://localhost:5174", { waitUntil: "networkidle" });
await p.waitForTimeout(1500);
const r = await p.evaluate(async () => {
  const row = [...document.querySelectorAll('aside [data-ai="session.row"] button')].find((b) => (b.textContent ?? "").includes("RagBase 的检索"));
  row.focus();
  await new Promise((res) => setTimeout(res, 700));
  return {
    focused: document.activeElement === row,
    tip: document.querySelectorAll('[role="tooltip"]').length,
    truncated: (() => { const t = row.querySelector("[data-session-title]"); return t.scrollWidth > t.clientWidth + 1; })(),
  };
});
console.log(JSON.stringify(r));
await b.close();
