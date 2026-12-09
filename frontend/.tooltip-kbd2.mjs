import { chromium } from "playwright";
const b = await chromium.launch();
const ctx = await b.newContext({ viewport: { width: 1440, height: 900 } });
const p = await ctx.newPage();
await p.request.post("http://localhost:5174/api/auth/login", { data: { email: "admin@example.com", password: "admin123" } });
await p.goto("http://localhost:5174", { waitUntil: "networkidle" });
await p.waitForTimeout(1500);
await p.evaluate(() => document.body.focus());
let done = false;
for (let i = 0; i < 40 && !done; i += 1) {
  await p.keyboard.press("Tab");
  const text = await p.evaluate(() => (document.activeElement?.textContent ?? "").trim());
  if (text.includes("RagBase 的检索")) {
    await p.waitForTimeout(520);
    const tip = await p.locator('[role="tooltip"]').count();
    const tipText = tip ? await p.locator('[role="tooltip"]').innerText() : null;
    console.log("keyboard tooltip", tip, JSON.stringify(tipText));
    done = true;
  }
}
if (!done) console.log("未聚焦到长标题行");
await b.close();
