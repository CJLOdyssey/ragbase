import { chromium } from "playwright";
const b = await chromium.launch();
const p = await b.newPage({ viewport: { width: 1440, height: 900 } });
await p.goto("file:///C:/Users/odyssey/Desktop/毕业设计/3-文档资料/修复优化方案/02b-取舍后-工作台与侧栏.html");
await p.waitForTimeout(500);
await p.evaluate(() => document.querySelector("#newChatBtn").click());
await p.waitForTimeout(400);
console.log(JSON.stringify(await p.evaluate(() => {
  const g = document.querySelector(".s-group");
  const cs = getComputedStyle(g);
  const r = g.getBoundingClientRect();
  return { fs: cs.fontSize, pad: cs.padding, h: Math.round(r.height), color: cs.color };
})));
await b.close();
