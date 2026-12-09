import { chromium } from "playwright";
const b = await chromium.launch();
const ctx = await b.newContext({ viewport: { width: 1440, height: 900 } });
const p = await ctx.newPage();
await p.request.post("http://localhost:5174/api/auth/login", { data: { email: "admin@example.com", password: "admin123" } });
await p.goto("http://localhost:5174", { waitUntil: "networkidle" });
await p.waitForTimeout(1500);
await p.evaluate(() => document.body.focus());
for (let i = 0; i < 40; i += 1) {
  await p.keyboard.press("Tab");
  const info = await p.evaluate(() => {
    const el = document.activeElement;
    return { tag: el?.tagName, cls: (el?.getAttribute?.("class") ?? "").slice(0, 40), text: (el?.textContent ?? "").trim().slice(0, 16), inRow: !!el?.closest?.('[data-ai="session.row"]') };
  });
  if (info.text.includes("RagBase 的检索")) {
    await p.waitForTimeout(800);
    const tip = await p.locator('[role="tooltip"]').count();
    console.log("hit", JSON.stringify(info), "tip", tip);
    break;
  }
}
await b.close();
