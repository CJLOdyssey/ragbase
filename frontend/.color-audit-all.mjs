import { chromium } from 'playwright';

const BASE = 'http://localhost:5174';
const b = await chromium.launch();
const ctx = await b.newContext({ viewport: { width: 1440, height: 900 } });
const p = await ctx.newPage();
await p.request.post(`${BASE}/api/auth/login`, {
  data: { email: 'admin@example.com', password: 'admin123' },
});
await p.goto(BASE, { waitUntil: 'networkidle' });
await p.waitForTimeout(1800);

const collect = () =>
  p.evaluate(() => {
    const out = {};
    const walk = (el) => {
      for (const node of el.childNodes) {
        if (node.nodeType === 3 && node.textContent.trim()) {
          const s = getComputedStyle(node.parentElement);
          const c = s.color;
          out[c] = (out[c] || 0) + 1;
        } else if (node.nodeType === 1) walk(node);
      }
    };
    walk(document.body);
    return out;
  });

const gray = (rgb) => {
  const m = rgb.match(/(\d+), (\d+), (\d+)/);
  if (!m) return false;
  const [r, g, bl] = [+m[1], +m[2], +m[3]];
  const max = Math.max(r, g, bl);
  const min = Math.min(r, g, bl);
  return max - min < 10 && max < 235;
};

const report = async (label) => {
  const colors = await collect();
  const grays = Object.entries(colors).filter(([c]) => gray(c));
  console.log(label, JSON.stringify({ total: Object.keys(colors).length, grays }));
};

await report('workstation');

for (const [name, sel] of [
  ['知识库', '[data-ai="nav.knowledge"]'],
  ['检索记录', '[data-ai="nav.logs"]'],
  ['质量监控', '[data-ai="nav.monitoring"]'],
  ['用户管理', '[data-ai="nav.users"]'],
]) {
  const btn = p.locator(sel);
  if (await btn.count()) {
    await btn.first().click();
    await p.waitForTimeout(1400);
    await report(name);
  }
}

// 回工作台，检查最近对话/分组/思考的弱化色
await p.locator('[data-ai="nav.knowledge"]').first().click();
await p.waitForTimeout(500);
await p.goto(BASE, { waitUntil: 'networkidle' });
await p.waitForTimeout(1500);
const dim = await p.evaluate(() => {
  const recent = [...document.querySelectorAll('aside div')].find(
    (d) => d.textContent.trim() === '最近对话',
  );
  const group = document.querySelector('aside [data-ai="session.group"]');
  return {
    recent: recent ? getComputedStyle(recent).color : null,
    group: group ? getComputedStyle(group).color : null,
    title: (() => {
      const t = document.querySelector('aside [data-session-title]');
      return t ? getComputedStyle(t).color : null;
    })(),
  };
});
console.log('sidebar dims', JSON.stringify(dim));

await b.close();
