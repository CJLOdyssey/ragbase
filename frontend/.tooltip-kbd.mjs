import { chromium } from "playwright";
const b = await chromium.launch();
const ctx = await b.newContext({ viewport: { width: 1440, height: 900 } });
const p = await ctx.newPage();
await p.request.post("http://localhost:5174/api/auth/login", { data: { email: "admin@example.com", password: "admin123" } });
await p.goto("http://localhost:5174", { waitUntil: "networkidle" });
await p.waitForTimeout(1500);
await p.evaluate(() => document.body.focus());
for (let i = 0; i < 14; i += 1) {
  await p.keyboard.press("Tab");
  const info = await p.evaluate(() => {
    const el = document.activeElement;
    return { tag: el?.tagName, title: el?.getAttribute?.("aria-current") ?? null, text: (el?.textContent ?? "").trim().slice(0, 12), isRow: !!el?.closest?.('[data-ai="session.row"]') };
  });
  if (info.isRow) {
    await p.waitForTimeout(520);
    const tip = await p.locator('[role="tooltip"]').count();
    console.log("focused row", JSON.stringify(info), "tooltip", tip);
    break;
  }
}
await b.close();
