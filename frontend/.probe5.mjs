import { chromium } from 'playwright';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const AXE = require.resolve('axe-core');
const FILE = 'file:///C:/Users/odyssey/Desktop/毕业设计/3-文档资料/修复优化方案/02b-取舍后-工作台与侧栏.html';
const b = await chromium.launch();
const p = await b.newPage({ viewport: { width: 1440, height: 900 } });
await p.goto(FILE);
await p.waitForTimeout(500);
await p.evaluate(() => document.querySelector('#newChatBtn').click());
await p.waitForTimeout(400);
await p.addScriptTag({ path: AXE });
const out = await p.evaluate(async () => {
  const res = await window.axe.run(document, { runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'] } });
  return res.violations.map((v) => ({ id: v.id, nodes: v.nodes.map((n) => n.target.join(' ') + ' | ' + (n.failureSummary || '').split('\n')[1]) }));
});
console.log(JSON.stringify(out, null, 1));
await b.close();
