import { chromium } from 'playwright';

const BASE = 'http://localhost:5174';
const b = await chromium.launch();
const ctx = await b.newContext({ viewport: { width: 1440, height: 900 } });
const p = await ctx.newPage();
await p.request.post(`${BASE}/api/auth/login`, {
  data: { email: 'admin@example.com', password: 'admin123' },
});
await p.goto(BASE, { waitUntil: 'networkidle' });
await p.waitForTimeout(1600);

const collect = () =>
  p.evaluate(() => {
    const out = new Map();
    const walk = (el) => {
      for (const node of el.childNodes) {
        if (node.nodeType === 3 && node.textContent.trim()) {
          const s = getComputedStyle(node.parentElement);
          const key = `${s.color}|${s.opacity}`;
          const prev = out.get(key) || { n: 0, sample: node.textContent.trim().slice(0, 18) };
          out.set(key, { n: prev.n + 1, sample: prev.sample });
        } else if (node.nodeType === 1) walk(node);
      }
    };
    walk(document.body);
    return [...out.entries()].map(([k, v]) => ({ key: k, ...v }));
  });

const isGray = (c) => {
  const m = c.match(/(\d+),\s*(\d+),\s*(\d+)/);
  if (!m) return false;
  const [r, g, bl] = [+m[1], +m[2], +m[3]];
  return Math.max(r, g, bl) - Math.min(r, g, bl) < 10 && Math.max(r, g, bl) < 235;
};

const report = async (label) => {
  const rows = await collect();
  const grays = rows.filter((r) => isGray(r.key.split('|')[0]));
  console.log(label, JSON.stringify({ distinct: rows.length, grays }));
};

await p.locator('[data-ai="userMenu.trigger"]').click();
await p.waitForTimeout(300);
await p.locator('[data-ai="userMenu.settings"]').click();
await p.waitForTimeout(1300);
await report('settings');

// 关闭设置并打开模型中心
await p.keyboard.press('Escape');
await p.waitForTimeout(500);
await p.locator('[data-ai="userMenu.trigger"]').click();
await p.waitForTimeout(300);
await p.locator('[data-ai="userMenu.modelCenter"]').click();
await p.waitForTimeout(1300);
await report('modelCenter');
await b.close();
