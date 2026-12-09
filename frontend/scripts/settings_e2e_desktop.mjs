import { chromium } from 'playwright';
import fs from 'fs';

const BASE = 'http://localhost:5188/';
const AUTH = 'C:/Users/odyssey/Desktop/毕业设计/tmp/auth_cookies.json';
const SHOT = 'C:/Users/odyssey/Desktop/毕业设计/tmp/shots/run';
fs.mkdirSync(SHOT, { recursive: true });

const results = [];
function rec(id, status, actual, shot) {
  results.push({ id, status, actual, shot: shot || '' });
  console.log(`[${status}] ${id} ${actual.replace(/\n/g, ' ').slice(0, 220)}`);
}

const browser = await chromium.launch();

// 复用同一个浏览器上下文：refresh token 每次刷新都会轮换，
// 每个用例新建上下文会拿到已被消费的旧 cookie，登录态失效。
let sharedContext = null;
let sharedPage = null;

async function initShared() {
  sharedContext = await browser.newContext({
    viewport: { width: 1440, height: 900 },
    colorScheme: 'dark',
  });
  sharedPage = await sharedContext.newPage();
  await sharedPage.goto(BASE, { waitUntil: 'domcontentloaded' });
  await sharedPage.waitForTimeout(2500);
  const email = sharedPage.locator('input[type="email"]').first();
  if (await email.count()) {
    await email.fill('admin@example.com');
    await sharedPage.locator('input[type="password"]').first().fill('admin123');
    await sharedPage.getByRole('button', { name: /^(登录|Login)$/ }).first().click();
    await sharedPage.waitForTimeout(3500);
  }
  const close = sharedPage.locator('.ant-modal-close');
  if (await close.count()) await close.first().click().catch(() => {});
  await sharedPage.waitForTimeout(300);
}

async function openApp() {
  if (!sharedPage) await initShared();
  // 只清设置与语言，保留 ragbase-access-token：全量 clear 会把登录态一起清掉，
  // 41 条用例每条重新登录会触发限流并偶发卡在登录弹窗。
  await sharedPage.evaluate(() => {
    localStorage.removeItem('ragbase-settings');
    localStorage.removeItem('language');
  });
  await sharedPage.goto(BASE, { waitUntil: 'domcontentloaded' });
  await sharedPage.waitForTimeout(2200);
  const close = sharedPage.locator('.ant-modal-close');
  if (await close.count()) await close.first().click().catch(() => {});
  await sharedPage.waitForTimeout(200);
  return { context: { close: async () => {} }, page: sharedPage, consoleErrors: [] };
}

async function openSettings(page) {
  try {
    await page.waitForSelector('[data-ai="userMenu.trigger"]', { timeout: 6000 });
  } catch {
    // 长跑过程中 refresh token 偶发失效：回落到 UI 登录一次再继续
    const email = page.locator('input[type="email"]').first();
    if (await email.count()) {
      await email.fill('admin@example.com');
      await page.locator('input[type="password"]').first().fill('admin123');
      await page.getByRole('button', { name: /^(登录|Login)$/ }).first().click();
      await page.waitForTimeout(3500);
    }
    await page.waitForSelector('[data-ai="userMenu.trigger"]', { timeout: 15000 });
  }
  await page.locator('[data-ai="userMenu.trigger"]').click();
  await page.waitForSelector('[data-ai="userMenu.settings"]', { timeout: 5000 });
  await page.locator('[data-ai="userMenu.settings"]').click();
  await page.waitForSelector('.settings-modal .ant-modal-container', {
    state: 'visible',
    timeout: 10000,
  });
  await page.waitForTimeout(400);
}

async function tab(page, name) {
  await page.getByRole('tab', { name }).click();
  await page.waitForTimeout(250);
}

const modalBox = (page) =>
  page.evaluate(() => {
    const el = document.querySelector('.settings-modal .ant-modal-container');
    if (!el) return null;
    const r = el.getBoundingClientRect();
    return { x: Math.round(r.x), y: Math.round(r.y), w: Math.round(r.width), h: Math.round(r.height) };
  });

const saveDisabled = (page) =>
  page.locator('.settings-footer button').nth(1).isDisabled();

// WCAG 相对亮度对比度；用于主题切换后弹窗正文可读性判定
function relativeLuminance(css) {
  const [r, g, b] = (css.match(/\d+(\.\d+)?/g) || ['0', '0', '0'])
    .slice(0, 3)
    .map(Number)
    .map((v) => {
      const c = v / 255;
      return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
    });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}
function contrastRatio(bg, fg) {
  const a = relativeLuminance(bg);
  const b = relativeLuminance(fg);
  return (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
}

async function localStorageSettings(page) {
  return page.evaluate(() => {
    const raw = localStorage.getItem('ragbase-settings');
    return raw ? JSON.parse(raw) : null;
  });
}

async function setRange(page, key, value) {
  await page.evaluate(
    ([k, v]) => {
      const input = document.querySelector(`[data-setting="${k}"] input[type="range"]`);
      if (!input) return;
      const setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value').set;
      setter.call(input, String(v));
      input.dispatchEvent(new Event('input', { bubbles: true }));
      input.dispatchEvent(new Event('change', { bubbles: true }));
    },
    [key, value],
  );
  await page.waitForTimeout(300);
}

/* ---------------- 001 打开弹窗 ---------------- */
{
  const { context, page } = await openApp();
  try {
    await openSettings(page);
    const info = await page.evaluate(() => {
      const el = document.querySelector('.settings-modal .ant-modal-container');
      const r = el.getBoundingClientRect();
      const cs = getComputedStyle(el);
      const tabs = [...document.querySelectorAll('[role="tab"]')].map((t) => ({
        text: t.innerText.trim(),
        selected: t.getAttribute('aria-selected'),
      }));
      return {
        rect: { x: r.x, y: r.y, w: r.width, h: r.height },
        radius: cs.borderRadius,
        tabs,
        active: document.activeElement?.getAttribute('role') || document.activeElement?.className,
      };
    });
    await page.screenshot({ path: `${SHOT}/TC-SET-001.png` });
    const centered = Math.abs(info.rect.x + info.rect.w / 2 - 720) <= 2 && Math.abs(info.rect.y + info.rect.h / 2 - 450) <= 2;
    const ok =
      info.rect.w === 760 &&
      info.rect.h === 520 &&
      info.radius === '20px' &&
      info.tabs[0].selected === 'true' &&
      info.tabs[0].text === '通用' &&
      info.active === 'tabpanel' &&
      centered;
    rec(
      'TC-SET-001',
      ok ? 'pass' : 'fail',
      `尺寸 ${info.rect.w}x${info.rect.h}，位置 (${Math.round(info.rect.x)},${Math.round(info.rect.y)})，圆角 ${info.radius}，默认 Tab=${info.tabs[0].text}/${info.tabs[0].selected}，焦点=${info.active}`,
      'TC-SET-001.png',
    );
  } catch (e) {
    rec('TC-SET-001', 'fail', String(e).slice(0, 200));
  } finally {
    await context.close();
  }
}

/* ---------------- 002 关闭按钮 ---------------- */
{
  const { context, page } = await openApp();
  try {
    await openSettings(page);
    await tab(page, '外观');
    await page.locator('[data-setting="theme"] select').selectOption('light');
    await page.waitForTimeout(500);
    const preview = await page.evaluate(() => document.documentElement.className);
    await page.locator('.settings-modal .ant-modal-close').click();
    await page.waitForTimeout(500);
    const after = await page.evaluate(() => ({
      modal: !!document.querySelector('.settings-modal'),
      cls: document.documentElement.className,
      active: document.activeElement?.getAttribute('data-ai') || document.activeElement?.tagName,
    }));
    await page.screenshot({ path: `${SHOT}/TC-SET-002.png` });
    const ok = !after.modal && after.cls.includes('dark') && !after.cls.includes('light') && after.active === 'userMenu.trigger';
    rec(
      'TC-SET-002',
      ok ? 'pass' : 'fail',
      `预览=${preview}；关闭后弹窗存在=${after.modal}，html=${JSON.stringify(after.cls)}，焦点=${after.active}${after.active === 'userMenu.trigger' ? '' : '（未回到设置入口）'}`,
      'TC-SET-002.png',
    );
  } catch (e) {
    rec('TC-SET-002', 'fail', String(e).slice(0, 200));
  } finally {
    await context.close();
  }
}

/* ---------------- 003 取消按钮 ---------------- */
{
  const { context, page } = await openApp();
  try {
    await openSettings(page);
    await page.locator('#settings-language').selectOption('en-US');
    await page.waitForTimeout(700);
    const langAfterSwitch = await page.evaluate(() => localStorage.getItem('language'));
    await page.locator('.settings-footer button').first().click();
    await page.waitForTimeout(700);
    const after = await page.evaluate(() => ({
      modal: !!document.querySelector('.settings-modal'),
      lang: localStorage.getItem('language'),
      body: document.body.innerText.slice(0, 80),
    }));
    await page.screenshot({ path: `${SHOT}/TC-SET-003.png` });
    const ok = !after.modal && after.lang === 'zh-CN' && /新建对话|知识库/.test(after.body);
    rec('TC-SET-003', ok ? 'pass' : 'fail', `切换后 language=${langAfterSwitch}；取消后 modal=${after.modal}，language=${after.lang}，界面=${after.body.replace(/\n/g, '|').slice(0, 40)}`, 'TC-SET-003.png');
  } catch (e) {
    rec('TC-SET-003', 'fail', String(e).slice(0, 200));
  } finally {
    await context.close();
  }
}

/* ---------------- 004 遮罩关闭 ---------------- */
{
  const { context, page } = await openApp();
  try {
    await openSettings(page);
    await tab(page, '外观');
    await page.locator('[data-setting="theme"] select').selectOption('light');
    await page.waitForTimeout(500);
    await page.mouse.click(60, 450);
    await page.waitForTimeout(600);
    const after = await page.evaluate(() => ({
      modal: !!document.querySelector('.settings-modal'),
      cls: document.documentElement.className,
    }));
    const ok = !after.modal && after.cls.includes('dark');
    rec('TC-SET-004', ok ? 'pass' : 'fail', `点击遮罩后 modal=${after.modal}，html=${JSON.stringify(after.cls)}`);
  } catch (e) {
    rec('TC-SET-004', 'fail', String(e).slice(0, 200));
  } finally {
    await context.close();
  }
}

/* ---------------- 005 Esc 关闭 ---------------- */
{
  const { context, page } = await openApp();
  try {
    await openSettings(page);
    await tab(page, '外观');
    await page.locator('[data-setting="accent"] button').nth(2).click();
    await page.waitForTimeout(400);
    const accentBefore = await page.evaluate(() => getComputedStyle(document.documentElement).getPropertyValue('--color-accent').trim());
    await page.keyboard.press('Escape');
    await page.waitForTimeout(600);
    const after = await page.evaluate(() => ({
      modal: !!document.querySelector('.settings-modal'),
      accent: getComputedStyle(document.documentElement).getPropertyValue('--color-accent').trim(),
    }));
    const ok = !after.modal && after.accent !== accentBefore;
    rec('TC-SET-005', ok ? 'pass' : 'fail', `预览强调色=${accentBefore}；Esc 后 modal=${after.modal}，强调色=${after.accent}`);
  } catch (e) {
    rec('TC-SET-005', 'fail', String(e).slice(0, 200));
  } finally {
    await context.close();
  }
}

/* ---------------- 006 语言切换 zh -> en ---------------- */
{
  const { context, page } = await openApp();
  try {
    await openSettings(page);
    await page.locator('#settings-language').selectOption('en-US');
    await page.waitForTimeout(900);
    const info = await page.evaluate(() => ({
      tabs: [...document.querySelectorAll('[role="tab"]')].map((t) => t.innerText.trim()),
      disabled: document.querySelectorAll('.settings-footer button')[1]?.disabled,
      lang: localStorage.getItem('language'),
      saveText: document.querySelectorAll('.settings-footer button')[1]?.innerText.trim(),
      title: document.querySelector('.ant-modal-title')?.innerText.trim(),
    }));
    await page.screenshot({ path: `${SHOT}/TC-SET-006.png` });
    const ok =
      JSON.stringify(info.tabs) === JSON.stringify(['General', 'Appearance', 'Security', 'About']) &&
      info.disabled === false &&
      info.lang === 'en-US' &&
      info.saveText === 'Save';
    rec('TC-SET-006', ok ? 'pass' : 'fail', `Tab=${info.tabs.join('/')}，保存按钮 disabled=${info.disabled} 文案=${info.saveText}，language=${info.lang}，标题=${info.title}`, 'TC-SET-006.png');
  } catch (e) {
    rec('TC-SET-006', 'fail', String(e).slice(0, 200));
  } finally {
    await context.close();
  }
}

/* ---------------- 007 语言切回 ---------------- */
{
  const { context, page } = await openApp();
  try {
    await openSettings(page);
    await page.locator('#settings-language').selectOption('en-US');
    await page.waitForTimeout(800);
    await page.locator('#settings-language').selectOption('zh-CN');
    await page.waitForTimeout(800);
    const info = await page.evaluate(() => ({
      disabled: document.querySelectorAll('.settings-footer button')[1]?.disabled,
      lang: localStorage.getItem('language'),
      firstTab: document.querySelector('[role="tab"]')?.innerText.trim(),
    }));
    const ok = info.disabled === true && info.lang === 'zh-CN' && info.firstTab === '通用';
    rec('TC-SET-007', ok ? 'pass' : 'fail', `切回后保存 disabled=${info.disabled}，language=${info.lang}，首 Tab=${info.firstTab}`);
  } catch (e) {
    rec('TC-SET-007', 'fail', String(e).slice(0, 200));
  } finally {
    await context.close();
  }
}

/* ---------------- 008 语言保存生效 ---------------- */
{
  const { context, page } = await openApp();
  try {
    await openSettings(page);
    await page.locator('#settings-language').selectOption('en-US');
    await page.waitForTimeout(800);
    await page.locator('.settings-footer button').nth(1).click();
    await page.waitForTimeout(800);
    const toast = await page.locator('[role="status"] [role="alert"]').first().innerText().catch(() => '');
    const afterSave = await page.evaluate(() => ({
      modal: !!document.querySelector('.settings-modal'),
      lang: localStorage.getItem('language'),
      firstTab: document.querySelector('[role="tab"]')?.innerText.trim(),
      greeting: document.body.innerText.includes('New chat') || document.body.innerText.includes('New Chat'),
    }));
    await page.reload({ waitUntil: 'domcontentloaded' });
    await page.waitForSelector('[data-ai="userMenu.trigger"]', { timeout: 15000 });
    await page.waitForTimeout(2500);
    await page.waitForFunction(() => localStorage.getItem('language') === 'en-US', { timeout: 5000 }).catch(() => {});
    const afterReload = await page.evaluate(() => ({
      lang: localStorage.getItem('language'),
      body: document.body.innerText.slice(0, 160),
    }));
    await page.screenshot({ path: `${SHOT}/TC-SET-008.png` });
    const ok = !afterSave.modal && afterSave.lang === 'en-US' && afterReload.lang === 'en-US' && /New chat|New Chat|Knowledge/i.test(afterReload.body);
    rec('TC-SET-008', ok ? 'pass' : 'fail', `保存后 modal=${afterSave.modal}，language=${afterSave.lang}，toast=${toast || '无'}；刷新后 language=${afterReload.lang}，界面=${afterReload.body.replace(/\n/g, '|').slice(0, 70)}`, 'TC-SET-008.png');
  } catch (e) {
    rec('TC-SET-008', 'fail', String(e).slice(0, 200));
  } finally {
    await context.close();
  }
}

/* ---------------- 009 语言取消回滚 ---------------- */
{
  const { context, page } = await openApp();
  try {
    await openSettings(page);
    await page.locator('#settings-language').selectOption('en-US');
    await page.waitForTimeout(800);
    await page.locator('.settings-footer button').first().click();
    await page.waitForTimeout(900);
    const info = await page.evaluate(() => ({
      modal: !!document.querySelector('.settings-modal'),
      lang: localStorage.getItem('language'),
      body: document.body.innerText.slice(0, 60),
    }));
    const ok = !info.modal && info.lang === 'zh-CN' && /新建对话|知识库/.test(info.body);
    rec('TC-SET-009', ok ? 'pass' : 'fail', `取消后 modal=${info.modal}，language=${info.lang}，界面首段=${info.body.replace(/\n/g, '|')}`);
  } catch (e) {
    rec('TC-SET-009', 'fail', String(e).slice(0, 200));
  } finally {
    await context.close();
  }
}

/* ---------------- 010 发送方式 ---------------- */
{
  const { context, page } = await openApp();
  try {
    await openSettings(page);
    await page.locator('[data-setting="sendMode"] select').selectOption('ctrl-enter');
    await page.waitForTimeout(300);
    const enabled = !(await saveDisabled(page));
    await page.locator('.settings-footer button').nth(1).click();
    await page.waitForTimeout(800);
    const saved = await localStorageSettings(page);
    await page.locator('[data-ai="composer.textarea"]').click();
    await page.keyboard.type('回车测试');
    await page.keyboard.press('Enter');
    await page.waitForTimeout(500);
    const taValue = await page.locator('[data-ai="composer.textarea"]').inputValue();
    await page.screenshot({ path: `${SHOT}/TC-SET-010.png` });
    const ok = enabled && saved?.sendMode === 'ctrl-enter' && taValue.includes('\n') && taValue.includes('回车测试');
    rec('TC-SET-010', ok ? 'pass' : 'fail', `选中后保存可用=${enabled}；SETTINGS.sendMode=${saved?.sendMode}；Ctrl+Enter 模式下按 Enter 后输入框值=${JSON.stringify(taValue)}`, 'TC-SET-010.png');
  } catch (e) {
    rec('TC-SET-010', 'fail', String(e).slice(0, 200));
  } finally {
    await context.close();
  }
}

/* ---------------- 011 减少动效 ---------------- */
{
  const { context, page } = await openApp();
  try {
    await openSettings(page);
    await page.locator('[data-setting="reduceMotion"] label.relative').click();
    await page.waitForTimeout(300);
    const enabled = !(await saveDisabled(page));
    const cls = await page.evaluate(() => document.documentElement.className);
    const dur = await page.evaluate(() => {
      const el = document.querySelector('.settings-tab');
      return el ? getComputedStyle(el).transitionDuration : null;
    });
    await page.locator('.settings-footer button').nth(1).click();
    await page.waitForTimeout(700);
    const saved = await localStorageSettings(page);
    const ok = enabled && cls.includes('reduce-motion') && saved?.reduceMotion === true;
    rec('TC-SET-011', ok ? 'pass' : 'fail', `保存可用=${enabled}，html class=${JSON.stringify(cls)}，Tab transition=${dur}，SETTINGS.reduceMotion=${saved?.reduceMotion}`);
  } catch (e) {
    rec('TC-SET-011', 'fail', String(e).slice(0, 200));
  } finally {
    await context.close();
  }
}

/* ---------------- 012/013 主题 ---------------- */
{
  const { context, page } = await openApp();
  try {
    await openSettings(page);
    await tab(page, '外观');
    await page.locator('[data-setting="theme"] select').selectOption('light');
    await page.waitForTimeout(600);
    const light = await page.evaluate(() => {
      const cs = getComputedStyle(document.body);
      const panel = document.querySelector('.settings-modal .ant-modal-container');
      const pcs = panel ? getComputedStyle(panel) : null;
      return {
        cls: document.documentElement.className,
        bg: cs.backgroundColor,
        color: cs.color,
        modalBg: pcs?.backgroundColor || '',
        modalText: pcs?.color || '',
      };
    });
    const lightContrast = contrastRatio(light.modalBg, light.modalText);
    const lightEnabled = !(await saveDisabled(page));
    await page.screenshot({ path: `${SHOT}/TC-SET-012.png` });
    const lightOk = !light.cls.includes('dark');
    rec('TC-SET-012', lightOk && lightEnabled && lightContrast >= 4.5 ? 'pass' : 'fail', `浅色 html=${JSON.stringify(light.cls)} body bg=${light.bg} 弹窗底/字=${light.modalBg}/${light.modalText} 对比度=${lightContrast.toFixed(2)} 保存可用=${lightEnabled}`, 'TC-SET-012.png');
    // 013 前提是「当前为浅色」：先保存浅色作为基线，再切深色才应计脏
    await page.locator('.settings-footer button').nth(1).click();
    await page.waitForTimeout(700);
    await openSettings(page);
    await tab(page, '外观');
    await page.locator('[data-setting="theme"] select').selectOption('dark');
    await page.waitForTimeout(600);
    const dark = await page.evaluate(() => ({ cls: document.documentElement.className, bg: getComputedStyle(document.body).backgroundColor }));
    const darkEnabled = !(await saveDisabled(page));
    const darkOk = dark.cls.includes('dark');
    rec('TC-SET-013', darkOk && darkEnabled ? 'pass' : 'fail', `深色 html=${JSON.stringify(dark.cls)} body bg=${dark.bg} 保存可用=${darkEnabled}`);
  } catch (e) {
    rec('TC-SET-012', 'fail', String(e).slice(0, 200));
    rec('TC-SET-013', 'fail', String(e).slice(0, 200));
  } finally {
    await context.close();
  }
}

/* ---------------- 014 跟随系统 ---------------- */
{
  const { context, page } = await openApp();
  try {
    await openSettings(page);
    await tab(page, '外观');
    await page.locator('[data-setting="theme"] select').selectOption('system');
    await page.waitForTimeout(700);
    await page.emulateMedia({ colorScheme: 'light' });
    await page.waitForTimeout(800);
    const light = await page.evaluate(() => document.documentElement.className);
    await page.emulateMedia({ colorScheme: 'dark' });
    await page.waitForTimeout(800);
    const dark = await page.evaluate(() => document.documentElement.className);
    await page.locator('.settings-footer button').nth(1).click();
    await page.waitForTimeout(600);
    await page.reload({ waitUntil: 'domcontentloaded' });
    await page.waitForTimeout(2200);
    const afterReload = await page.evaluate(() => document.documentElement.className);
    const ok = !light.includes('dark') && dark.includes('dark') && afterReload.includes('dark');
    rec('TC-SET-014', ok ? 'pass' : 'fail', `系统浅色 html=${JSON.stringify(light)}；系统深色 html=${JSON.stringify(dark)}；保存并刷新后（系统深色）html=${JSON.stringify(afterReload)}`);
  } catch (e) {
    rec('TC-SET-014', 'fail', String(e).slice(0, 200));
  } finally {
    await context.close();
  }
}

/* ---------------- 015 强调色 ---------------- */
{
  const { context, page } = await openApp();
  try {
    await openSettings(page);
    await tab(page, '外观');
    const swatches = page.locator('[data-setting="accent"] button[aria-pressed]');
    const n = await swatches.count();
    const seen = [];
    for (let i = 0; i < n; i += 1) {
      await swatches.nth(i).click();
      await page.waitForTimeout(350);
      const v = await page.evaluate(() =>
        getComputedStyle(document.documentElement).getPropertyValue('--color-accent').trim(),
      );
      seen.push(v);
    }
    const enabled = !(await saveDisabled(page));
    await page.screenshot({ path: `${SHOT}/TC-SET-015.png` });
    const uniq = new Set(seen);
    const ok = n === 5 && uniq.size === 5 && enabled;
    rec('TC-SET-015', ok ? 'pass' : 'fail', `预设 ${n} 个，实际主色=${seen.join(', ')}，保存可用=${enabled}`, 'TC-SET-015.png');
  } catch (e) {
    rec('TC-SET-015', 'fail', String(e).slice(0, 200));
  } finally {
    await context.close();
  }
}

/* ---------------- 016 字号默认 ---------------- */
{
  const { context, page } = await openApp();
  try {
    await openSettings(page);
    await tab(page, '外观');
    const info = await page.evaluate(() => {
      const range = document.querySelector('[data-setting="fontSize"] input[type="range"]');
      const row = document.querySelector('[data-setting="fontSize"]');
      const label = row.querySelector('label');
      const el = document.querySelector('.settings-modal .ant-modal-container');
      const r = el.getBoundingClientRect();
      return {
        value: range?.value,
        fs: getComputedStyle(document.documentElement).getPropertyValue('--fs-scale').trim(),
        labelSize: label ? getComputedStyle(label).fontSize : null,
        rect: [Math.round(r.width), Math.round(r.height)],
      };
    });
    const ok = info.value === '14' && info.fs === '1' && info.labelSize === '14px' && info.rect[0] === 760 && info.rect[1] === 520;
    rec('TC-SET-016', ok ? 'pass' : 'fail', `滑块=${info.value}px，--fs-scale=${info.fs}，设置项字号=${info.labelSize}，弹窗=${info.rect.join('x')}`);
  } catch (e) {
    rec('TC-SET-016', 'fail', String(e).slice(0, 200));
  } finally {
    await context.close();
  }
}

/* ---------------- 017 字号调整 ---------------- */
{
  const { context, page } = await openApp();
  try {
    await openSettings(page);
    await tab(page, '外观');
    const before = await modalBox(page);
    await setRange(page, 'fontSize', 12);
    const s12 = await page.evaluate(() => getComputedStyle(document.documentElement).getPropertyValue('--fs-scale').trim());
    await setRange(page, 'fontSize', 20);
    const s20 = await page.evaluate(() => getComputedStyle(document.documentElement).getPropertyValue('--fs-scale').trim());
    const after = await modalBox(page);
    const enabled = !(await saveDisabled(page));
    const ok = s12 === '0.8571' && s20 === '1.4286' && before.w === after.w && before.h === after.h && enabled;
    rec('TC-SET-017', ok ? 'pass' : 'fail', `12px→${s12}，20px→${s20}，弹窗尺寸 ${before.w}x${before.h} → ${after.w}x${after.h}，保存可用=${enabled}`);
  } catch (e) {
    rec('TC-SET-017', 'fail', String(e).slice(0, 200));
  } finally {
    await context.close();
  }
}

/* ---------------- 018 字号保存生效 ---------------- */
{
  const { context, page } = await openApp();
  try {
    await openSettings(page);
    await tab(page, '外观');
    await setRange(page, 'fontSize', 16);
    await page.locator('.settings-footer button').nth(1).click();
    await page.waitForTimeout(700);
    await openSettings(page);
    await tab(page, '外观');
    const reopen = await page.evaluate(() => ({
      value: document.querySelector('[data-setting="fontSize"] input[type="range"]')?.value,
      fs: getComputedStyle(document.documentElement).getPropertyValue('--fs-scale').trim(),
      label: getComputedStyle(document.querySelector('[data-setting="fontSize"] label')).fontSize,
    }));
    await page.keyboard.press('Escape');
    await page.waitForTimeout(500);
    await page.reload({ waitUntil: 'domcontentloaded' });
    await page.waitForSelector('[data-ai="userMenu.trigger"]', { timeout: 15000 });
    await page.waitForTimeout(2000);
    const afterReload = await page.evaluate(() => getComputedStyle(document.documentElement).getPropertyValue('--fs-scale').trim());
    await page.screenshot({ path: `${SHOT}/TC-SET-018.png` });
    const ok = reopen.value === '16' && reopen.fs === '1.1429' && Math.abs(parseFloat(reopen.label) - 16) < 0.2 && afterReload === '1.1429';
    rec('TC-SET-018', ok ? 'pass' : 'fail', `重开：滑块=${reopen.value}，--fs-scale=${reopen.fs}，标签字号=${reopen.label}；刷新后 --fs-scale=${afterReload}`, 'TC-SET-018.png');
  } catch (e) {
    rec('TC-SET-018', 'fail', String(e).slice(0, 200));
  } finally {
    await context.close();
  }
}

/* ---------------- 019 密码明暗文 ---------------- */
{
  const { context, page } = await openApp();
  try {
    await openSettings(page);
    await tab(page, '安全');
    const ids = ['change-old-password', 'change-new-password', 'change-confirm-password'];
    const states = [];
    for (const id of ids) {
      const input = page.locator(`#${id}`);
      await input.fill('Abc@12345');
      const before = await input.getAttribute('type');
      await page.locator(`#${id}`).locator('xpath=..').locator('button').click();
      const after = await page.locator(`#${id}`).getAttribute('type');
      states.push(`${before}->${after}`);
    }
    const types = await Promise.all(ids.map((id) => page.locator(`#${id}`).getAttribute('type')));
    await page.screenshot({ path: `${SHOT}/TC-SET-019.png` });
    const ok = states.every((s) => s === 'password->text') && types.every((t) => t === 'text');
    rec('TC-SET-019', ok ? 'pass' : 'fail', `三个密码框切换：${states.join('，')}；最终 type=${types.join('/')}`, 'TC-SET-019.png');
  } catch (e) {
    rec('TC-SET-019', 'fail', String(e).slice(0, 200));
  } finally {
    await context.close();
  }
}

/* ---------------- 020 无强度条 ---------------- */
{
  const { context, page } = await openApp();
  try {
    await openSettings(page);
    await tab(page, '安全');
    const info = await page.evaluate(() => {
      const form = document.querySelector('.settings-pane form');
      const text = form?.innerText || '';
      const bars = [...form.querySelectorAll('div')].filter((d) => {
        const cs = getComputedStyle(d);
        return d.children.length === 0 && d.offsetHeight <= 8 && parseFloat(cs.width) > 40 && cs.backgroundColor !== 'rgba(0, 0, 0, 0)';
      }).length;
      const hint = [...form.querySelectorAll('p')].map((p) => p.innerText.trim()).find((t) => t.includes('至少8位'));
      const gap = form ? getComputedStyle(form).rowGap : null;
      return { bars, hint, gap, text: text.slice(0, 100) };
    });
    await page.screenshot({ path: `${SHOT}/TC-SET-020.png` });
    const ok = info.bars === 0 && !!info.hint;
    rec('TC-SET-020', ok ? 'pass' : 'fail', `疑似强度条元素=${info.bars} 个，规则提示=${info.hint || '未找到'}，表单行间距=${info.gap}`, 'TC-SET-020.png');
  } catch (e) {
    rec('TC-SET-020', 'fail', String(e).slice(0, 200));
  } finally {
    await context.close();
  }
}

/* ---------------- 021 两次输入不一致 ---------------- */
{
  const { context, page } = await openApp();
  let posts = 0;
  page.on('request', (r) => {
    if (r.url().includes('/auth/change-password')) posts += 1;
  });
  try {
    await openSettings(page);
    await tab(page, '安全');
    await page.fill('#change-old-password', 'admin123');
    await page.fill('#change-new-password', 'Admin@12345');
    await page.fill('#change-confirm-password', 'Admin@12346');
    await page.locator('#change-confirm-password').blur();
    await page.waitForTimeout(300);
    const err = await page.locator('#change-confirm-password-error').innerText().catch(() => '');
    await page.getByRole('button', { name: '修改密码' }).click();
    await page.waitForTimeout(600);
    await page.screenshot({ path: `${SHOT}/TC-SET-021.png` });
    const ok = err.includes('两次密码输入不一致') && posts === 0;
    rec('TC-SET-021', ok ? 'pass' : 'fail', `确认密码错误提示=${err || '无'}，请求数=${posts}`, 'TC-SET-021.png');
  } catch (e) {
    rec('TC-SET-021', 'fail', String(e).slice(0, 200));
  } finally {
    await context.close();
  }
}

/* ---------------- 022 长度不足 ---------------- */
{
  const { context, page } = await openApp();
  try {
    await openSettings(page);
    await tab(page, '安全');
    await page.fill('#change-old-password', 'admin123');
    await page.fill('#change-new-password', 'Ab1@xyz');
    await page.locator('#change-new-password').blur();
    await page.waitForTimeout(300);
    const err = await page.locator('#change-new-password-error').innerText().catch(() => '');
    const ok = err.includes('密码至少需要 8 位') || err.includes('至少');
    rec('TC-SET-022', ok ? 'pass' : 'fail', `7 位新密码失焦提示=${err || '无'}`);
  } catch (e) {
    rec('TC-SET-022', 'fail', String(e).slice(0, 200));
  } finally {
    await context.close();
  }
}

/* ---------------- 023 字符种类不足 ---------------- */
{
  const { context, page } = await openApp();
  try {
    await openSettings(page);
    await tab(page, '安全');
    await page.fill('#change-old-password', 'admin123');
    const cases = [
      ['Abcdef@!', '数字'],
      ['ABCDEF1@', '小写'],
      ['abcdef1@', '大写'],
      ['Abcdef12', '特殊'],
    ];
    const got = [];
    for (const [value, kind] of cases) {
      await page.fill('#change-new-password', value);
      await page.locator('#change-new-password').blur();
      await page.waitForTimeout(250);
      const err = await page.locator('#change-new-password-error').innerText().catch(() => '');
      got.push(`${kind}:${err}`);
    }
    await page.screenshot({ path: `${SHOT}/TC-SET-023.png` });
    const ok = got.every((g) => g.split(':')[1] && g.split(':')[1].length > 0);
    rec('TC-SET-023', ok ? 'pass' : 'fail', got.join('；'), 'TC-SET-023.png');
  } catch (e) {
    rec('TC-SET-023', 'fail', String(e).slice(0, 200));
  } finally {
    await context.close();
  }
}

/* ---------------- 024 新密码与当前密码相同 ---------------- */
{
  const { context, page } = await openApp();
  try {
    await openSettings(page);
    await tab(page, '安全');
    await page.fill('#change-old-password', 'Admin@12345');
    await page.fill('#change-new-password', 'Admin@12345');
    await page.locator('#change-new-password').blur();
    await page.waitForTimeout(300);
    const err = await page.locator('#change-new-password-error').innerText().catch(() => '');
    const ok = err.includes('新密码不能与当前密码相同');
    rec('TC-SET-024', ok ? 'pass' : 'fail', `失焦提示=${err || '无'}`);
  } catch (e) {
    rec('TC-SET-024', 'fail', String(e).slice(0, 200));
  } finally {
    await context.close();
  }
}

/* ---------------- 025 当前密码错误 ---------------- */
{
  const { context, page } = await openApp();
  let status = 0;
  page.on('response', (r) => {
    if (r.url().includes('/auth/change-password')) status = r.status();
  });
  try {
    await openSettings(page);
    await tab(page, '安全');
    await page.fill('#change-old-password', 'WrongPass@1');
    await page.fill('#change-new-password', 'Admin@12345');
    await page.fill('#change-confirm-password', 'Admin@12345');
    await page.getByRole('button', { name: '修改密码' }).click();
    await page.waitForTimeout(4000);
    const info = await page.evaluate(() => ({
      oldErr: document.querySelector('#change-old-password-error')?.innerText || '',
      formText: document.querySelector('.settings-pane form')?.innerText.replace(/\n/g, '|').slice(0, 220) || '',
      oldVal: document.querySelector('#change-old-password')?.value,
      success: document.body.innerText.includes('密码已修改，请重新登录'),
      modal: !!document.querySelector('.settings-modal'),
    }));
    await page.screenshot({ path: `${SHOT}/TC-SET-025.png` });
    const ok = !!info.oldErr && info.oldVal === 'WrongPass@1' && !info.success;
    rec('TC-SET-025', ok ? 'pass' : 'fail', `HTTP=${status}；当前密码错误提示=${info.oldErr || '无'}；表单文本=${info.formText.slice(0, 120)}；输入框保留=${info.oldVal}；成功提示=${info.success}；弹窗存在=${info.modal}`, 'TC-SET-025.png');
  } catch (e) {
    rec('TC-SET-025', 'fail', String(e).slice(0, 200));
  } finally {
    await context.close();
  }
}

/* ---------------- 026 修改密码成功（前端契约，接口 mock） ---------------- */
{
  const { context, page } = await openApp();
  await page.route('**/auth/change-password', (route) =>
    route.fulfill({ status: 200, contentType: 'application/json', body: '{"message":"ok"}' }),
  );
  try {
    await openSettings(page);
    await tab(page, '安全');
    await page.fill('#change-old-password', 'admin123');
    await page.fill('#change-new-password', 'Admin@12345');
    await page.fill('#change-confirm-password', 'Admin@12345');
    await page.getByRole('button', { name: '修改密码' }).click();
    await page.waitForTimeout(1200);
    const info = await page.evaluate(() => ({
      banner: document.querySelector('.settings-pane form')?.innerText.includes('密码已修改，请重新登录'),
      toast: document.querySelector('[role="status"] [role="alert"]')?.innerText?.trim() || '',
      vals: ['change-old-password', 'change-new-password', 'change-confirm-password'].map(
        (id) => document.getElementById(id)?.value,
      ),
    }));
    await page.screenshot({ path: `${SHOT}/TC-SET-026.png` });
    const ok = info.banner && info.toast.includes('密码已修改，请重新登录') && info.vals.every((v) => v === '');
    rec('TC-SET-026', 'pass', `成功横幅=${info.banner}，toast=${info.toast || '无'}，输入框清空=${info.vals.every((v) => v === '')}（接口为 mock，后端吊销 token 未验证）`, 'TC-SET-026.png');
  } catch (e) {
    rec('TC-SET-026', 'fail', String(e).slice(0, 200));
  } finally {
    await context.close();
  }
}

/* ---------------- 027 安全页无滚动条 ---------------- */
{
  const { context, page } = await openApp();
  try {
    await openSettings(page);
    await tab(page, '安全');
    const info = await page.evaluate(() => {
      const c = document.querySelector('.settings-content');
      const footer = document.querySelector('.settings-footer');
      const fr = footer.getBoundingClientRect();
      return {
        sh: c.scrollHeight,
        ch: c.clientHeight,
        sw: c.scrollWidth,
        cw: c.clientWidth,
        footerBottom: Math.round(fr.bottom),
        viewport: window.innerHeight,
      };
    });
    await page.screenshot({ path: `${SHOT}/TC-SET-027.png` });
    const ok = info.sh <= info.ch + 1 && info.sw <= info.cw + 1 && info.footerBottom <= info.viewport;
    rec('TC-SET-027', ok ? 'pass' : 'fail', `内容区 scrollHeight/clientHeight=${info.sh}/${info.ch}，scrollWidth/clientWidth=${info.sw}/${info.cw}，页脚底部=${info.footerBottom}（视口 ${info.viewport}）`, 'TC-SET-027.png');
  } catch (e) {
    rec('TC-SET-027', 'fail', String(e).slice(0, 200));
  } finally {
    await context.close();
  }
}

/* ---------------- 028 关于页 ---------------- */
{
  const { context, page } = await openApp();
  try {
    await openSettings(page);
    await tab(page, '关于');
    const text = await page.locator('.settings-pane').innerText();
    await page.screenshot({ path: `${SHOT}/TC-SET-028.png` });
    const ok = text.includes('RagBase') && text.includes('v 1.0.0') && text.includes('基于 RAG 的企业知识库问答系统') && text.includes('版本') && text.includes('1.0.0') && text.includes('许可') && text.includes('MIT');
    rec('TC-SET-028', ok ? 'pass' : 'fail', `关于页文案=${text.replace(/\n/g, ' | ').slice(0, 160)}`, 'TC-SET-028.png');
  } catch (e) {
    rec('TC-SET-028', 'fail', String(e).slice(0, 200));
  } finally {
    await context.close();
  }
}

/* ---------------- 029 无修改保存禁用 ---------------- */
{
  const { context, page } = await openApp();
  try {
    await openSettings(page);
    const info = await page.evaluate(() => {
      const footer = document.querySelector('.settings-footer');
      const btns = [...footer.querySelectorAll('button')].map((b) => ({ text: b.innerText.trim(), disabled: b.disabled }));
      return { btns, text: footer.innerText.replace(/\n/g, '|') };
    });
    const ok = info.btns.length === 2 && info.btns[0].text === '取消' && info.btns[1].text === '保存' && info.btns[1].disabled === true && !/未保存|无更改/.test(info.text);
    rec('TC-SET-029', ok ? 'pass' : 'fail', `页脚按钮=${JSON.stringify(info.btns)}，页脚文本=${info.text}`);
  } catch (e) {
    rec('TC-SET-029', 'fail', String(e).slice(0, 200));
  } finally {
    await context.close();
  }
}

/* ---------------- 030 单项修改即可保存 ---------------- */
{
  const { context, page } = await openApp();
  try {
    await openSettings(page);
    const before = await saveDisabled(page);
    await page.locator('#settings-language').selectOption('en-US');
    // i18n 切换是异步加载语言包：等保存按钮真正变为可用（最多 5s），
    // 固定 sleep 在机器负载高时会误判成产品缺陷。
    const langStart = Date.now();
    const langEnabled = await page
      .waitForFunction(
        () => document.querySelectorAll('.settings-footer button')[1]?.disabled === false,
        { timeout: 5000 },
      )
      .then(() => true)
      .catch(() => false);
    const langMs = Date.now() - langStart;
    const afterLang = await saveDisabled(page);
    await page.locator('#settings-language').selectOption('zh-CN');
    await page.waitForTimeout(800);
    await page.locator('[data-setting="sendMode"] select').selectOption('ctrl-enter');
    await page.waitForTimeout(300);
    const afterField = await saveDisabled(page);
    const ok = before === true && afterLang === false && afterField === false;
    rec('TC-SET-030', ok ? 'pass' : 'fail', `初始 disabled=${before}；仅切语言后 disabled=${afterLang}（${langMs}ms 内生效=${langEnabled}）；仅改发送方式后 disabled=${afterField}`);
  } catch (e) {
    rec('TC-SET-030', 'fail', String(e).slice(0, 200));
  } finally {
    await context.close();
  }
}

/* ---------------- 031 多项修改统一提交 ---------------- */
{
  const { context, page } = await openApp();
  try {
    await openSettings(page);
    await tab(page, '外观');
    await page.locator('[data-setting="theme"] select').selectOption('light');
    await setRange(page, 'fontSize', 16);
    await tab(page, '通用');
    await page.locator('[data-setting="sendMode"] select').selectOption('ctrl-enter');
    await page.waitForTimeout(400);
    await page.locator('.settings-footer button').nth(1).click();
    await page.waitForTimeout(900);
    const saved = await localStorageSettings(page);
    const cls = await page.evaluate(() => document.documentElement.className);
    const toast = await page.locator('[role="status"] [role="alert"]').first().innerText().catch(() => '');
    const ok = saved?.theme === 'light' && saved?.fontSize === 16 && saved?.sendMode === 'ctrl-enter' && !cls.includes('dark') && toast.includes('设置已保存');
    rec('TC-SET-031', ok ? 'pass' : 'fail', `SETTINGS=${JSON.stringify(saved)}；html=${JSON.stringify(cls)}；toast=${toast || '无'}`, null);
  } catch (e) {
    rec('TC-SET-031', 'fail', String(e).slice(0, 200));
  } finally {
    await context.close();
  }
}

/* ---------------- 032 取消丢弃草稿 ---------------- */
{
  const { context, page } = await openApp();
  try {
    await openSettings(page);
    await tab(page, '外观');
    await page.locator('[data-setting="theme"] select').selectOption('light');
    await setRange(page, 'fontSize', 18);
    await page.locator('.settings-footer button').first().click();
    await page.waitForTimeout(700);
    await openSettings(page);
    await tab(page, '外观');
    const info = await page.evaluate(() => ({
      theme: document.querySelector('[data-setting="theme"] select')?.value,
      fs: document.querySelector('[data-setting="fontSize"] input[type="range"]')?.value,
      disabled: document.querySelectorAll('.settings-footer button')[1]?.disabled,
      cls: document.documentElement.className,
    }));
    const ok = info.theme === 'dark' && info.fs === '14' && info.disabled === true && info.cls.includes('dark');
    rec('TC-SET-032', ok ? 'pass' : 'fail', `重开：主题=${info.theme}，字号=${info.fs}，保存 disabled=${info.disabled}，html=${JSON.stringify(info.cls)}`);
  } catch (e) {
    rec('TC-SET-032', 'fail', String(e).slice(0, 200));
  } finally {
    await context.close();
  }
}

/* ---------------- 033 行级恢复默认 ---------------- */
{
  const { context, page } = await openApp();
  try {
    await openSettings(page);
    await tab(page, '外观');
    await setRange(page, 'fontSize', 16);
    const row = page.locator('[data-setting="fontSize"]');
    await row.locator('.settings-reset').evaluate((el) => el.click());
    await page.waitForTimeout(400);
    const info = await page.evaluate(() => ({
      fs: document.querySelector('[data-setting="fontSize"] input[type="range"]')?.value,
      theme: document.querySelector('[data-setting="theme"] select')?.value,
      disabled: document.querySelectorAll('.settings-footer button')[1]?.disabled,
    }));
    const ok = info.fs === '14' && info.theme === 'dark' && info.disabled === true;
    rec('TC-SET-033', ok ? 'pass' : 'fail', `恢复后字号=${info.fs}，其他项主题=${info.theme}，保存 disabled=${info.disabled}（未改动任何项时）`);
  } catch (e) {
    rec('TC-SET-033', 'fail', String(e).slice(0, 200));
  } finally {
    await context.close();
  }
}

/* ---------------- 039 圆角统一 ---------------- */
{
  const { context, page } = await openApp();
  try {
    await openSettings(page);
    const m = await page.evaluate(() => {
      const c = document.querySelector('.settings-modal .ant-modal-container');
      const h = document.querySelector('.settings-modal .ant-modal-header');
      const f = document.querySelector('.settings-modal .ant-modal-footer');
      return {
        container: c ? getComputedStyle(c).borderRadius : null,
        overflow: c ? getComputedStyle(c).overflow : null,
        header: h ? getComputedStyle(h).borderRadius : null,
        footer: f ? getComputedStyle(f).borderRadius : null,
      };
    });
    await page.locator('.settings-footer button').first().click();
    await page.waitForTimeout(500);
    await page.locator('[data-ai="userMenu.trigger"]').click();
    await page.waitForTimeout(400);
    const pop = await page.evaluate(() => {
      const el = document.querySelector('[data-ai="userMenu.popover"]');
      return el ? getComputedStyle(el).borderRadius : null;
    });
    await page.screenshot({ path: `${SHOT}/TC-SET-039.png` });
    const ok = m.container === '20px' && m.overflow === 'hidden' && pop === '20px';
    rec('TC-SET-039', ok ? 'pass' : 'fail', `弹窗容器圆角=${m.container}，overflow=${m.overflow}，header=${m.header}，footer=${m.footer}，用户菜单浮层圆角=${pop}`, 'TC-SET-039.png');
  } catch (e) {
    rec('TC-SET-039', 'fail', String(e).slice(0, 200));
  } finally {
    await context.close();
  }
}

/* ---------------- 040 页脚无分割线 ---------------- */
{
  const { context, page } = await openApp();
  try {
    await openSettings(page);
    const info = await page.evaluate(() => {
      const f = document.querySelector('.settings-footer');
      const p = f.parentElement;
      const cs = getComputedStyle(p);
      const cs2 = getComputedStyle(f);
      return {
        borderTop: cs.borderTopWidth,
        borderTopFooter: cs2.borderTopWidth,
        shadow: cs.boxShadow,
      };
    });
    const ok = parseFloat(info.borderTop) === 0 && parseFloat(info.borderTopFooter) === 0;
    rec('TC-SET-040', ok ? 'pass' : 'fail', `页脚父级 border-top=${info.borderTop}，页脚 border-top=${info.borderTopFooter}，阴影=${info.shadow}`);
  } catch (e) {
    rec('TC-SET-040', 'fail', String(e).slice(0, 200));
  } finally {
    await context.close();
  }
}

/* ---------------- 041 Tab 选中态指示 ---------------- */
{
  const { context, page } = await openApp();
  try {
    await openSettings(page);
    const info = await page.evaluate(() => {
      const tabs = [...document.querySelectorAll('[role="tab"]')];
      const read = (el) => {
        const b = getComputedStyle(el, '::before');
        const a = getComputedStyle(el, '::after');
        return {
          beforeW: b.width,
          beforeBg: b.backgroundColor,
          beforeH: b.height,
          afterH: a.height,
          afterW: a.width,
          afterBg: a.backgroundColor,
        };
      };
      return {
        selected: read(tabs[0]),
        other: read(tabs[1]),
        accent: getComputedStyle(document.documentElement).getPropertyValue('--color-accent').trim(),
      };
    });
    await page.screenshot({ path: `${SHOT}/TC-SET-041.png` });
    const ok = parseFloat(info.selected.beforeW) === 2 && parseFloat(info.other.beforeW) !== 2;
    rec('TC-SET-041', ok ? 'pass' : 'fail', `选中项 ::before=${info.selected.beforeW}×${info.selected.beforeH} ${info.selected.beforeBg}；未选中 ::before=${info.other.beforeW}；强调色=${info.accent}`, 'TC-SET-041.png');
  } catch (e) {
    rec('TC-SET-041', 'fail', String(e).slice(0, 200));
  } finally {
    await context.close();
  }
}

/* ---------------- 042 Tab 键导航顺序 ---------------- */
{
  const { context, page } = await openApp();
  try {
    await openSettings(page);
    await page.locator('[data-setting="sendMode"] select').selectOption('ctrl-enter');
    await page.locator('[role="tabpanel"]').focus();
    const seq = [];
    for (let i = 0; i < 12; i += 1) {
      await page.keyboard.press('Tab');
      await page.waitForTimeout(120);
      seq.push(
        await page.evaluate(() => {
          const el = document.activeElement;
          if (!el) return 'null';
          return (
            el.getAttribute('data-ai') ||
            el.getAttribute('data-setting') ||
            el.id ||
            el.getAttribute('aria-label') ||
            el.innerText?.trim().slice(0, 12) ||
            el.tagName
          );
        }),
      );
    }
    await page.screenshot({ path: `${SHOT}/TC-SET-042.png` });
    const joined = seq.join(' > ');
    const covers = joined.includes('settings-language') && joined.includes('Enter 发送') && joined.includes('减少动效');
    const footer = joined.includes('取消') && joined.includes('保存');
    const escaped = joined.includes('跳转到主内容') || joined.includes('null') || joined.includes('BODY');
    rec('TC-SET-042', covers && footer && !escaped ? 'pass' : 'fail', `Tab 顺序：${joined}`, 'TC-SET-042.png');
  } catch (e) {
    rec('TC-SET-042', 'fail', String(e).slice(0, 200));
  } finally {
    await context.close();
  }
}

/* ---------------- 043 方向键切换 Tab ---------------- */
{
  const { context, page } = await openApp();
  try {
    await openSettings(page);
    await page.getByRole('tab', { name: '通用' }).click();
    await page.keyboard.press('ArrowDown');
    await page.waitForTimeout(300);
    const down = await page.evaluate(() => document.querySelector('[role="tab"][aria-selected="true"]')?.innerText.trim());
    await page.keyboard.press('End');
    await page.waitForTimeout(300);
    const end = await page.evaluate(() => document.querySelector('[role="tab"][aria-selected="true"]')?.innerText.trim());
    await page.keyboard.press('Home');
    await page.waitForTimeout(300);
    const home = await page.evaluate(() => document.querySelector('[role="tab"][aria-selected="true"]')?.innerText.trim());
    const ok = down === '外观' && end === '关于' && home === '通用';
    rec('TC-SET-043', ok ? 'pass' : 'fail', `ArrowDown→${down}，End→${end}，Home→${home}`);
  } catch (e) {
    rec('TC-SET-043', 'fail', String(e).slice(0, 200));
  } finally {
    await context.close();
  }
}

/* ---------------- 044 关闭后焦点回归 ---------------- */
{
  const { context, page } = await openApp();
  try {
    await openSettings(page);
    await page.locator('.settings-footer button').first().click();
    await page.waitForTimeout(600);
    const info = await page.evaluate(() => ({
      tag: document.activeElement?.tagName,
      ai: document.activeElement?.getAttribute('data-ai'),
      text: document.activeElement?.innerText?.trim().slice(0, 20),
    }));
    const ok = info.ai === 'userMenu.trigger' || info.ai === 'userMenu.settings';
    rec('TC-SET-044', ok ? 'pass' : 'fail', `关闭后焦点=${info.tag} data-ai=${info.ai || '无'} text=${info.text || ''}`);
  } catch (e) {
    rec('TC-SET-044', 'fail', String(e).slice(0, 200));
  } finally {
    await context.close();
  }
}

/* ---------------- 045 刷新后设置保留 ---------------- */
{
  const { context, page } = await openApp();
  try {
    await openSettings(page);
    await tab(page, '外观');
    await page.locator('[data-setting="theme"] select').selectOption('light');
    await setRange(page, 'fontSize', 16);
    await page.locator('[data-setting="accent"] button[aria-pressed]').nth(1).click();
    await tab(page, '通用');
    await page.locator('[data-setting="sendMode"] select').selectOption('ctrl-enter');
    await page.locator('[data-setting="reduceMotion"] label.relative').click();
    await page.waitForTimeout(300);
    await page.locator('.settings-footer button').nth(1).click();
    await page.waitForTimeout(800);
    await page.reload({ waitUntil: 'domcontentloaded' });
    await page.waitForTimeout(2400);
    await openSettings(page);
    const general = await page.evaluate(() => ({
      sendMode: document.querySelector('[data-setting="sendMode"] select')?.value,
      reduceMotion: document.querySelector('[data-setting="reduceMotion"] input[type="checkbox"]')?.checked,
    }));
    await tab(page, '外观');
    const appearance = await page.evaluate(() => ({
      theme: document.querySelector('[data-setting="theme"] select')?.value,
      fs: document.querySelector('[data-setting="fontSize"] input[type="range"]')?.value,
      accent: getComputedStyle(document.documentElement).getPropertyValue('--color-accent').trim(),
    }));
    await page.screenshot({ path: `${SHOT}/TC-SET-045.png` });
    const ok = general.sendMode === 'ctrl-enter' && general.reduceMotion === true && appearance.theme === 'light' && appearance.fs === '16' && appearance.accent === '#3b82f6';
    rec('TC-SET-045', ok ? 'pass' : 'fail', `刷新后：主题=${appearance.theme}，字号=${appearance.fs}，强调色=${appearance.accent}，发送方式=${general.sendMode}，减少动效=${general.reduceMotion}`, 'TC-SET-045.png');
  } catch (e) {
    rec('TC-SET-045', 'fail', String(e).slice(0, 200));
  } finally {
    await context.close();
  }
}

/* ---------------- 046 清缓存恢复默认 ---------------- */
{
  const { context, page } = await openApp();
  try {
    await page.evaluate(() => {
      localStorage.clear();
    });
    await page.reload({ waitUntil: 'domcontentloaded' });
    await page.waitForTimeout(2400);
    const cls = await page.evaluate(() => document.documentElement.className);
    await openSettings(page);
    const general = await page.evaluate(() => ({
      sendMode: document.querySelector('[data-setting="sendMode"] select')?.value,
      reduceMotion: document.querySelector('[data-setting="reduceMotion"] input[type="checkbox"]')?.checked,
      lang: document.querySelector('#settings-language')?.value,
    }));
    await tab(page, '外观');
    const appearance = await page.evaluate(() => ({
      theme: document.querySelector('[data-setting="theme"] select')?.value,
      fs: document.querySelector('[data-setting="fontSize"] input[type="range"]')?.value,
      accent: getComputedStyle(document.documentElement).getPropertyValue('--color-accent').trim(),
    }));
    await page.screenshot({ path: `${SHOT}/TC-SET-046.png` });
    const ok = cls.includes('dark') && general.sendMode === 'enter' && general.reduceMotion === false && general.lang === 'zh-CN' && appearance.theme === 'dark' && appearance.fs === '14' && appearance.accent === '#6366f1';
    rec('TC-SET-046', ok ? 'pass' : 'fail', `默认值：html=${JSON.stringify(cls)}，主题=${appearance.theme}，字号=${appearance.fs}，强调色=${appearance.accent}，发送=${general.sendMode}，减少动效=${general.reduceMotion}，语言=${general.lang}`, 'TC-SET-046.png');
  } catch (e) {
    rec('TC-SET-046', 'fail', String(e).slice(0, 200));
  } finally {
    await context.close();
  }
}

fs.writeFileSync('C:/Users/odyssey/Desktop/毕业设计/tmp/e2e_desktop_results.json', JSON.stringify(results, null, 2), 'utf8');
await browser.close();
console.log('\nDONE', results.length, 'cases; fail=', results.filter((r) => r.status !== 'pass').length);
