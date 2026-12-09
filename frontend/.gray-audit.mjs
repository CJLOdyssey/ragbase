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
// 打开用户菜单
await p.locator('[data-ai="userMenu.trigger"]').click();
await p.waitForTimeout(400);
console.log(
  'menu',
  JSON.stringify(
    await p.evaluate(() => {
      const out = [];
      const root = document.querySelector('aside');
      const walk = (el) => {
        for (const node of el.childNodes) {
          if (node.nodeType === 3 && node.textContent.trim()) {
            const s = getComputedStyle(node.parentElement);
            out.push({
              text: node.textContent.trim().slice(0, 20),
              color: s.color,
              size: s.fontSize,
              cls: node.parentElement.className.slice(0, 60),
            });
          } else if (node.nodeType === 1) walk(node);
        }
      };
      walk(root);
      return out;
    }),
  ),
);
const pop = p.locator('[data-ai="userMenu.popover"]');
const box = await pop.boundingBox();
await p.screenshot({ path: 'usermenu.png', clip: { x: box.x - 8, y: box.y - 8, width: box.width + 16, height: box.height + 16 } });
const aside = await p.locator('aside').boundingBox();
await p.screenshot({ path: 'sidebar-bottom.png', clip: { x: aside.x, y: aside.y + aside.height - 220, width: aside.width, height: 220 } });
await b.close();
