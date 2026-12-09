import { chromium } from "playwright";
const b = await chromium.launch();
for (const w of [640, 1024, 1920]) {
  const ctx = await b.newContext({ viewport: { width: w, height: 900 } });
  const p = await ctx.newPage();
  await p.request.post("http://localhost:5175/api/auth/login", { data: { email: "admin@example.com", password: "admin123" } });
  await p.goto("http://localhost:5175", { waitUntil: "networkidle" });
  await p.waitForTimeout(1000);
  const r = await p.evaluate(() => {
    const row = document.querySelector('aside [data-ai="session.row"]');
    const t = row?.querySelector('span[class*="truncate"]');
    const bb = row?.getBoundingClientRect();
    return {
      rowH: bb ? Math.round(bb.height) : null,
      titleFont: t ? getComputedStyle(t).fontSize : null,
      hscroll: document.documentElement.scrollWidth > document.documentElement.clientWidth,
      asideW: Math.round(document.querySelector("aside").getBoundingClientRect().width),
    };
  });
  console.log(w, JSON.stringify(r));
  await ctx.close();
}
await b.close();
