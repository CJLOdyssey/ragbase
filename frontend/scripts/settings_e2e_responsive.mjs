import { chromium } from 'playwright';
import fs from 'fs';

const BASE = 'http://localhost:5188/';
const SHOT = 'C:/Users/odyssey/Desktop/毕业设计/tmp/shots/run';
fs.mkdirSync(SHOT, { recursive: true });

const results = [];
function rec(id, status, actual, shot) {
  results.push({ id, status, actual, shot: shot || '' });
  console.log(`[${status}] ${id} ${actual.replace(/\n/g, ' ').slice(0, 240)}`);
}

const browser = await chromium.launch();

async function loginIfNeeded(page) {
  await page.waitForTimeout(2200);
  const email = page.locator('input[type="email"]').first();
  if (await email.count()) {
    await email.fill('admin@example.com');
    await page.locator('input[type="password"]').first().fill('admin123');
    await page.getByRole('button', { name: /^(登录|Login)$/ }).first().click();
    await page.waitForTimeout(3500);
  }
  const close = page.locator('.ant-modal-close');
  if (await close.count()) await close.first().click().catch(() => {});
  await page.waitForTimeout(300);
}

async function makeSession({ touch = false } = {}) {
  const context = await browser.newContext({
    viewport: { width: 1440, height: 900 },
    colorScheme: 'dark',
    hasTouch: touch,
  });
  const page = await context.newPage();
  await page.goto(BASE, { waitUntil: 'domcontentloaded' });
  await loginIfNeeded(page);
  return { context, page };
}

async function reset(page, w, h) {
  await page.setViewportSize({ width: w, height: h });
  // 保留登录 token，只重置设置与语言，避免每条用例重新登录触发限流
  await page.evaluate(() => {
    localStorage.removeItem('ragbase-settings');
    localStorage.removeItem('language');
  });
  await page.goto(BASE, { waitUntil: 'domcontentloaded' });
  await page.waitForTimeout(2300);
  const close = page.locator('.ant-modal-close');
  if (await close.count()) await close.first().click().catch(() => {});
  await page.waitForTimeout(200);
}

async function openSettings(page) {
  const trigger = page.locator('[data-ai="userMenu.trigger"]');
  await page.waitForSelector('[data-ai="userMenu.trigger"]', { timeout: 15000 });
  const box = await trigger.boundingBox().catch(() => null);
  if (!box || box.x < 0) {
    // 移动端侧栏默认收起在画布外，先点汉堡展开
    const opener = page.getByRole('button', { name: /Open sidebar|打开侧边栏/ }).first();
    if (await opener.count()) {
      await opener.click();
      await page.waitForTimeout(400);
    }
  }
  await trigger.click();
  await page.waitForSelector('[data-ai="userMenu.settings"]', { timeout: 5000 });
  await page.locator('[data-ai="userMenu.settings"]').click();
  await page.waitForSelector('.settings-modal .ant-modal-container', { state: 'visible', timeout: 10000 });
  await page.waitForTimeout(450);
}

async function tab(page, name) {
  await page.getByRole('tab', { name }).click();
  await page.waitForTimeout(280);
}

const desktop = await makeSession();

/* -------- 034 桌面 1440 -------- */
{
  const { page } = desktop;
  try {
    await reset(page, 1440, 900);
    await openSettings(page);
    const info = await page.evaluate(() => {
      const m = document.querySelector('.settings-modal .ant-modal-container').getBoundingClientRect();
      const nav = document.querySelector('.settings-tabs');
      const nr = nav.getBoundingClientRect();
      const cs = getComputedStyle(document.querySelector('.settings-modal .ant-modal-container'));
      const c = document.querySelector('.settings-content');
      return {
        modal: [Math.round(m.width), Math.round(m.height)],
        navWidth: Math.round(nr.width),
        navFlex: getComputedStyle(nav).flexDirection,
        radius: cs.borderRadius,
        overflowX: c.scrollWidth - c.clientWidth,
      };
    });
    await page.screenshot({ path: `${SHOT}/TC-SET-034.png` });
    const ok = info.modal[0] === 760 && info.modal[1] === 520 && info.navWidth === 168 && info.navFlex === 'column' && info.radius === '20px' && info.overflowX <= 0;
    rec('TC-SET-034', ok ? 'pass' : 'fail', `弹窗 ${info.modal.join('x')}，Tab 栏宽 ${info.navWidth}px 方向 ${info.navFlex}，圆角 ${info.radius}，内容区横向溢出 ${info.overflowX}px`, 'TC-SET-034.png');
  } catch (e) {
    rec('TC-SET-034', 'fail', String(e).slice(0, 200));
  }
}

/* -------- 035 平板 820 -------- */
{
  const { page } = desktop;
  try {
    await reset(page, 820, 1000);
    await openSettings(page);
    const info = await page.evaluate(() => {
      const m = document.querySelector('.settings-modal .ant-modal-container').getBoundingClientRect();
      const nav = document.querySelector('.settings-tabs');
      const c = document.querySelector('.settings-content');
      return {
        x: Math.round(m.x),
        w: Math.round(m.width),
        navFlex: getComputedStyle(nav).flexDirection,
        overflowX: Math.max(c.scrollWidth - c.clientWidth, document.body.scrollWidth - window.innerWidth),
        viewport: window.innerWidth,
      };
    });
    await page.screenshot({ path: `${SHOT}/TC-SET-035.png` });
    const ok = info.navFlex === 'column' && info.overflowX <= 0 && info.x >= 16 && info.w <= 820 - 32;
    rec('TC-SET-035', ok ? 'pass' : 'fail', `弹窗左边距 ${info.x}px、宽 ${info.w}px（视口 ${info.viewport}），Tab 方向 ${info.navFlex}，横向溢出 ${info.overflowX}px`, 'TC-SET-035.png');
  } catch (e) {
    rec('TC-SET-035', 'fail', String(e).slice(0, 200));
  }
}

/* -------- 036 移动端 390 -------- */
{
  const { page } = desktop;
  try {
    await reset(page, 390, 844);
    await openSettings(page);
    const info = await page.evaluate(() => {
      const el = document.querySelector('.settings-modal .ant-modal-container');
      const r = el.getBoundingClientRect();
      const cs = getComputedStyle(el);
      const nav = document.querySelector('.settings-tabs');
      const nr = nav.getBoundingClientRect();
      const icon = nav.querySelector('svg');
      const rows = [...document.querySelectorAll('.settings-pane .settings-row')].map((row) => {
        const first = row.children[0]?.getBoundingClientRect();
        const ctrl = row.children[1]?.getBoundingClientRect();
        const rr = row.getBoundingClientRect();
        return {
          h: Math.round(rr.height),
          dy: first && ctrl ? Math.round(Math.abs((first.top + first.bottom) / 2 - (ctrl.top + ctrl.bottom) / 2)) : -1,
          sameLine: !!ctrl && ctrl.top >= first.top - 2 && ctrl.bottom <= first.bottom + 2,
        };
      });
      const btns = [...document.querySelectorAll('.settings-footer button')].map((b) => {
        const br = b.getBoundingClientRect();
        return { w: Math.round(br.width), h: Math.round(br.height) };
      });
      return {
        rect: [Math.round(r.width), Math.round(r.height)],
        radius: cs.borderRadius,
        viewport: [window.innerWidth, window.innerHeight],
        nav: [Math.round(nr.width), Math.round(nr.height), getComputedStyle(nav).flexDirection],
        iconDisplay: icon ? getComputedStyle(icon).display : 'none',
        rows,
        btns,
        overflowX: document.querySelector('.settings-content').scrollWidth - document.querySelector('.settings-content').clientWidth,
      };
    });
    await page.screenshot({ path: `${SHOT}/TC-SET-036.png` });
    const fullscreen = info.rect[0] === info.viewport[0] && parseFloat(info.radius) === 0;
    const horizontalNav = info.nav[2] === 'row';
    const iconsHidden = info.iconDisplay === 'none';
    const rowsOk = info.rows.length > 0 && info.rows.every((r) => r.sameLine && r.h <= 72);
    const footerOk = info.btns.length === 2 && Math.abs(info.btns[0].w - info.btns[1].w) <= 1 && info.btns.every((b) => b.h === 40);
    const ok = fullscreen && horizontalNav && iconsHidden && rowsOk && footerOk && info.overflowX <= 0;
    rec('TC-SET-036', ok ? 'pass' : 'fail', `弹窗 ${info.rect.join('x')}（视口 ${info.viewport.join('x')}）圆角 ${info.radius}；Tab ${info.nav[2]} 高 ${info.nav[1]}px，图标 display=${info.iconDisplay}；行高/中心偏差=${info.rows.map((r) => `${r.h}/${r.dy}`).join(',')}；页脚按钮=${JSON.stringify(info.btns)}；横向溢出=${info.overflowX}px`, 'TC-SET-036.png');
  } catch (e) {
    rec('TC-SET-036', 'fail', String(e).slice(0, 200));
  }
}

/* -------- 037 极窄 320 -------- */
{
  const { page } = desktop;
  try {
    await reset(page, 320, 800);
    await openSettings(page);
    const pages = [];
    for (const name of ['通用', '外观', '安全', '关于']) {
      await tab(page, name);
      const m = await page.evaluate(() => {
        const c = document.querySelector('.settings-content');
        const sel = document.querySelector('[data-setting="sendMode"] select') || document.querySelector('[data-setting="theme"] select');
        return {
          overflow: Math.max(c.scrollWidth - c.clientWidth, document.documentElement.scrollWidth - window.innerWidth),
          selectW: sel ? Math.round(sel.getBoundingClientRect().width) : 0,
          vw: window.innerWidth,
        };
      });
      pages.push({ name, ...m });
    }
    await page.screenshot({ path: `${SHOT}/TC-SET-037.png` });
    const ok = pages.every((p) => p.overflow <= 0) && pages.every((p) => p.selectW === 0 || p.selectW <= p.vw * 0.46 + 1);
    rec('TC-SET-037', ok ? 'pass' : 'fail', pages.map((p) => `${p.name}:溢出${p.overflow}px/下拉${p.selectW}px`).join('；'), 'TC-SET-037.png');
  } catch (e) {
    rec('TC-SET-037', 'fail', String(e).slice(0, 200));
  }
}

/* -------- 038 横屏矮屏 844x390 -------- */
{
  const { page } = desktop;
  try {
    await reset(page, 844, 390);
    await openSettings(page);
    await tab(page, '安全');
    const info = await page.evaluate(() => {
      const el = document.querySelector('.settings-modal .ant-modal-container');
      const r = el.getBoundingClientRect();
      const c = document.querySelector('.settings-content');
      const f = document.querySelector('.settings-footer').getBoundingClientRect();
      return {
        h: Math.round(r.height),
        contentScroll: [c.scrollHeight, c.clientHeight],
        footer: [Math.round(f.top), Math.round(f.bottom)],
        viewportH: window.innerHeight,
      };
    });
    await page.screenshot({ path: `${SHOT}/TC-SET-038.png` });
    const ok = info.h === info.viewportH - 24 && info.footer[1] <= info.viewportH && info.contentScroll[0] >= info.contentScroll[1];
    rec('TC-SET-038', ok ? 'pass' : 'fail', `弹窗高 ${info.h}px（视口 ${info.viewportH}，高-24=${info.viewportH - 24}）；内容区 ${info.contentScroll.join('/')}；页脚 ${info.footer.join('~')}`, 'TC-SET-038.png');
  } catch (e) {
    rec('TC-SET-038', 'fail', String(e).slice(0, 200));
  }
}

await desktop.context.close();

/* -------- 033 触屏恢复默认按钮可见性 -------- */
{
  const touchSession = await makeSession({ touch: true });
  const { page, context } = touchSession;
  try {
    await reset(page, 390, 844);
    await openSettings(page);
    await tab(page, '外观');
    const info = await page.evaluate(() => {
      const btn = document.querySelector('[data-setting="fontSize"] .settings-reset');
      const row = document.querySelector('[data-setting="fontSize"]');
      row.scrollIntoView({ block: 'center' });
      return { opacity: btn ? getComputedStyle(btn).opacity : null, hoverNone: matchMedia('(hover: none)').matches };
    });
    await page.screenshot({ path: `${SHOT}/TC-SET-033-touch.png` });
    const ok = info.hoverNone ? parseFloat(info.opacity) > 0 : true;
    rec('TC-SET-033', ok ? 'pass' : 'fail', `触屏 media(hover:none)=${info.hoverNone}，恢复默认按钮 opacity=${info.opacity}`, 'TC-SET-033-touch.png');
  } catch (e) {
    rec('TC-SET-033', 'fail', String(e).slice(0, 200));
  } finally {
    await context.close();
  }
}

fs.writeFileSync('C:/Users/odyssey/Desktop/毕业设计/tmp/e2e_responsive_results.json', JSON.stringify(results, null, 2), 'utf8');
await browser.close();
console.log('\nDONE', results.length, 'cases; fail=', results.filter((r) => r.status !== 'pass').length);
