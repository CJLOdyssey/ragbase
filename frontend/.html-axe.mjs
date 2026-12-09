import { chromium } from 'playwright';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const AXE = require.resolve('axe-core');
const FILE = 'file:///C:/Users/odyssey/Desktop/毕业设计/3-文档资料/修复优化方案/02b-取舍后-工作台与侧栏.html';

const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 375, height: 844 } });
await page.goto(FILE);
await page.waitForTimeout(600);
await page.evaluate(() => document.querySelector('#newChatBtn').click());
await page.evaluate(() => document.querySelector('#expandBtn').click());
await page.waitForTimeout(800);
await page.addScriptTag({ path: AXE });
const out = await page.evaluate(async () => {
  const res = await window.axe.run(document, {
    runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'] },
  });
  return res.violations.map((v) => ({ id: v.id, nodes: v.nodes.map((n) => n.target.join(' ') + ' | ' + (n.failureSummary || '').split('\n')[1]) }));
});
console.log(JSON.stringify(out, null, 1));
await browser.close();
