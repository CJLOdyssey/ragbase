#!/usr/bin/env node
// 从 design/tokens.json 生成：
//   src/styles/generated/tokens.css    —— 中性色阶 + 系统角色 + 过渡别名
//   src/theme/palette.generated.ts     —— antd ConfigProvider 的 6 个令牌
//
// 生成前先自校验（单调性 / 引用完整性 / 对比度），失败即不落盘。
// 同时导出 generate()，供 scripts/check-tokens.mjs 在内存里重算并比对磁盘产物。
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { contrast, isAlphaColor, lstar, mixOver } from './lib/color.mjs';

const here = dirname(fileURLToPath(import.meta.url));
export const ROOT = resolve(here, '..');
export const TOKENS_PATH = resolve(ROOT, 'design/tokens.json');
export const OUT = {
  css: resolve(ROOT, 'src/styles/generated/tokens.css'),
  ts: resolve(ROOT, 'src/theme/palette.generated.ts'),
};

const IND = '  ';
const TEXT_ROLES = ['--color-text', '--color-text-variant', '--color-text-muted', '--color-text-subtle'];
/**
 * 断言矩阵覆盖的"表面"。凡是能被当成底的角色都必须在这里，
 * 否则该角色一旦换档位就无人复核 —— 侧栏长期等于画布色、亮色徽标掉到
 * 1.96:1 都是这一类漏检。白卡 / 侧栏 / 控件底已补齐。
 */
const SURFACE_ROLES = [
  '--color-bg',
  '--color-surface',
  '--color-surface-card',
  '--color-surface-sidebar',
  '--color-surface-control',
  '--color-surface-low',
  '--color-surface-overlay',
];
/** 语义意图：每个意图必须有 text / strong / tint / border 四类角色，亮暗各一套。 */
const INTENTS = ['danger', 'success', 'warning'];
/** 徽标底色由"文字色 12% 叠表面"合成（见 StatusPill），断言必须按合成后的实际底色算。 */
const BADGE_ALPHA = 0.12;

export function generate({ write = false } = {}) {
  const tokens = JSON.parse(readFileSync(TOKENS_PATH, 'utf8'));
  const { version, neutral, brand, semanticStops, system, alias, antd } = tokens;

  const errors = [];
  const fail = (msg) => errors.push(msg);

  /* ── 1. 色阶自校验 ─────────────────────────────────────── */
  const stops = [...neutral.stops].sort((a, b) => b.tone - a.tone);
  const byTone = new Map();
  const seenHex = new Map();

  for (const s of stops) {
    if (byTone.has(s.tone)) fail(`tone ${s.tone} 重复`);
    byTone.set(s.tone, s);
    const key = s.hex.toLowerCase();
    if (seenHex.has(key)) fail(`hex ${s.hex} 在 tone ${seenHex.get(key)} 与 ${s.tone} 重复`);
    seenHex.set(key, s.tone);
  }

  // 档号越大 ⇒ L* 越大。这条不变量是"防止手滑改错档"的核心防线。
  for (let i = 1; i < stops.length; i += 1) {
    const prev = stops[i - 1];
    const cur = stops[i];
    const lp = lstar(prev.hex);
    const lc = lstar(cur.hex);
    if (lc >= lp) {
      fail(
        `单调性破坏：tone ${cur.tone}(${cur.hex}, L*=${lc.toFixed(1)}) 应比 ` +
          `tone ${prev.tone}(${prev.hex}, L*=${lp.toFixed(1)}) 暗`,
      );
    }
  }

  /* ── 1b. 品牌色阶（与中性同构，只放选中容器等"品牌派生面"） ── */
  const brandStops = [...(tokens.brandStops?.stops ?? [])].sort((a, b) => b.tone - a.tone);
  const brandByTone = new Map();
  for (const s of brandStops) {
    if (brandByTone.has(s.tone)) fail(`brandStops tone ${s.tone} 重复`);
    brandByTone.set(s.tone, s);
  }
  for (let i = 1; i < brandStops.length; i += 1) {
    const lp = lstar(brandStops[i - 1].hex);
    const lc = lstar(brandStops[i].hex);
    if (lc >= lp) fail(`品牌色阶单调性破坏：tone ${brandStops[i].tone} 不比上一档暗`);
  }

  /* ── 1c. 语义色阶（danger / success / warning，亮暗同构） ── */
  // 与中性/品牌同构：tone = 实测 L*，档位只能被角色引用。
  // 与它们不同的是"一个意图横跨两套主题"：tone 40 是亮色文字、tone 75 是暗色文字，
  // 所以单调性只在单个意图内部成立，不能跨意图比较 L*。
  const intentStops = new Map();
  for (const intent of INTENTS) {
    const raw = semanticStops?.[intent]?.stops;
    if (!Array.isArray(raw)) {
      fail(`semanticStops.${intent}.stops 缺失`);
      continue;
    }
    const list = [...raw].sort((a, b) => b.tone - a.tone);
    const byTone = new Map();
    for (const s of list) {
      if (byTone.has(s.tone)) fail(`semanticStops.${intent} tone ${s.tone} 重复`);
      byTone.set(s.tone, s);
    }
    for (let i = 1; i < list.length; i += 1) {
      const lp = lstar(list[i - 1].hex);
      const lc = lstar(list[i].hex);
      if (lc >= lp) {
        fail(
          `语义色阶单调性破坏（${intent}）：tone ${list[i].tone}(${list[i].hex}, L*=${lc.toFixed(1)}) ` +
            `应比 tone ${list[i - 1].tone}(${list[i - 1].hex}, L*=${lp.toFixed(1)}) 暗`,
        );
      }
    }
    intentStops.set(intent, { list, byTone });
  }

  /* ── 2. 引用完整性 ─────────────────────────────────────── */
  // 支持三种取值：n<tone> 中性档位、b<tone> 品牌档位、@brandKey 品牌/语义色、以及直接的颜色字面量。
  // @ 引用是为了让「同一品牌色派生多个角色」时不必把 hex 抄第二遍。
  const resolveBrand = (key) => {
    const name = `--color-${key}`;
    const hex = brand[name];
    if (!hex) fail(`引用了不存在的品牌色 @${key}`);
    return hex;
  };

  const INTENT_REF = new RegExp(`^(${INTENTS.join('|')})-(\\d+)$`);
  const resolveRef = (ref) => {
    if (typeof ref !== 'string') return null;
    const m = /^n(\d+)$/.exec(ref);
    if (m) {
      const stop = byTone.get(Number(m[1]));
      if (!stop) fail(`引用了不存在的档位 n${m[1]}`);
      return stop ? stop.hex : null;
    }
    const bm = /^b(\d+)$/.exec(ref);
    if (bm) {
      const stop = brandByTone.get(Number(bm[1]));
      if (!stop) fail(`引用了不存在的品牌档位 b${bm[1]}（不在这里编新色，先在 brandStops 立档）`);
      return stop ? stop.hex : null;
    }
    const sm = INTENT_REF.exec(ref);
    if (sm) {
      const [, intent, tone] = sm;
      const stop = intentStops.get(intent)?.byTone.get(Number(tone));
      if (!stop) fail(`引用了不存在的语义档位 ${intent}-${tone}（先在该意图的 stops 里立档）`);
      return stop ? stop.hex : null;
    }
    const b = /^@([a-z0-9-]+)$/.exec(ref);
    if (b) return resolveBrand(b[1]);
    return null;
  };

  for (const theme of ['dark', 'light']) {
    for (const [varName, ref] of Object.entries(system[theme] ?? {})) {
      if (!varName.startsWith('--')) fail(`${theme}: 变量名必须以 -- 开头：${varName}`);
      if (!resolveRef(ref) && !isAlphaColor(ref)) {
        fail(`${theme}: ${varName} 的值既不是 n<tone> 也不是颜色：${ref}`);
      }
    }
  }

  const aliasNames = Object.keys(alias).filter((k) => !k.startsWith('$'));
  for (const oldName of aliasNames) {
    const target = alias[oldName].startsWith('--') ? alias[oldName] : `--${alias[oldName]}`;
    if (!(target in system.dark) || !(target in system.light)) {
      fail(`别名 ${oldName} 指向不存在的角色：${alias[oldName]}`);
    }
  }

  /* ── 2b. 死档位检测 ───────────────────────────────────── */
  // 每个档位都必须被至少一个角色引用。留"备用档"是色阶膨胀的起点：
  // 上一版 n93 / n6 因侧栏合并与按下态改 alpha 失去引用，靠这条断言自动暴露。
  {
    const used = new Set();
    for (const theme of ['dark', 'light']) {
      for (const ref of Object.values(system[theme] ?? {})) {
        if (typeof ref !== 'string') continue;
        const m = /^([nb])(\d+)$/.exec(ref);
        if (m) used.add(`${m[1]}${m[2]}`);
        const sm = INTENT_REF.exec(ref);
        if (sm) used.add(`${sm[1]}-${sm[2]}`);
      }
    }
    for (const s of stops) if (!used.has(`n${s.tone}`)) fail(`中性档位 n${s.tone} 没有任何角色引用（死档位）`);
    for (const s of brandStops) if (!used.has(`b${s.tone}`)) fail(`品牌档位 b${s.tone} 没有任何角色引用（死档位）`);
    for (const [intent, { list }] of intentStops) {
      for (const s of list) {
        if (!used.has(`${intent}-${s.tone}`)) fail(`语义档位 ${intent}-${s.tone} 没有任何角色引用（死档位）`);
      }
    }
  }

  /* ── 3. 对比度矩阵 ─────────────────────────────────────── */
  const contrastRows = [];
  for (const theme of ['dark', 'light']) {
    const val = (name) => {
      const ref = system[theme][name];
      return resolveRef(ref) ?? ref;
    };
    for (const t of TEXT_ROLES) {
      for (const s of SURFACE_ROLES) {
        const fg = val(t);
        const bg = val(s);
        if (isAlphaColor(fg) || isAlphaColor(bg)) continue;
        const r = contrast(fg, bg);
        contrastRows.push({ theme, t, s, r });
        if (r < 4.5) fail(`对比度不足：${theme} ${t} on ${s} = ${r.toFixed(2)} < 4.5`);
      }
    }

    /* 选中态：品牌字落在品牌容器底上（不是灰底），必须单独校验。
     * 这一对不在「文字 × 表面」矩阵里，漏检会让选中项文字掉到 AA 以下。 */
    const tintFg = val('--color-accent-on-tint');
    const tintBg = val('--color-accent-container');
    if (!isAlphaColor(tintFg) && !isAlphaColor(tintBg)) {
      const r = contrast(tintFg, tintBg);
      contrastRows.push({ theme, t: '--color-accent-on-tint', s: '--color-accent-container', r });
      if (r < 4.5) fail(`对比度不足：${theme} accent-on-tint on accent-container = ${r.toFixed(2)} < 4.5`);
    }

    /* 语义色：文字档/强调档必须同时活在「四个中性表面」和「自己的容器」上。
     * 这是上一版漏掉的整类：语义色只按暗色验，亮色主题下状态文字全部掉到 AA 以下。 */
    for (const intent of INTENTS) {
      const textRole = `--color-${intent}`;
      const strongRole = `--color-${intent}-strong`;
      const tintRole = `--color-${intent}-tint`;
      if (!(textRole in system[theme]) || !(strongRole in system[theme]) || !(tintRole in system[theme])) {
        fail(`${theme}: 语义意图 ${intent} 缺少 text/strong/tint 角色`);
        continue;
      }
      for (const role of [textRole, strongRole]) {
        for (const s of SURFACE_ROLES) {
          const fg = val(role);
          const bg = val(s);
          if (isAlphaColor(fg) || isAlphaColor(bg)) continue;
          const r = contrast(fg, bg);
          contrastRows.push({ theme, t: role, s, r });
          if (r < 4.5) fail(`对比度不足：${theme} ${role} on ${s} = ${r.toFixed(2)} < 4.5`);
        }
        const fg = val(role);
        const bg = val(tintRole);
        if (isAlphaColor(fg) || isAlphaColor(bg)) continue;
        const r = contrast(fg, bg);
        contrastRows.push({ theme, t: role, s: tintRole, r });
        if (r < 4.5) fail(`对比度不足：${theme} ${role} on ${tintRole} = ${r.toFixed(2)} < 4.5`);
      }

      /* 徽标：StatusPill 的底色是"文字色 12% 叠在表面上"，不是 tint 角色。
       * 验 tint 会漏掉这条真实路径 —— 亮色下绿徽标就是这么掉到 4.1 的。 */
      for (const s of SURFACE_ROLES) {
        const fg = val(textRole);
        const bg = val(s);
        if (isAlphaColor(fg) || isAlphaColor(bg)) continue;
        const badgeBg = mixOver(fg, BADGE_ALPHA, bg);
        const r = contrast(fg, badgeBg);
        contrastRows.push({ theme, t: `${textRole}(badge12%)`, s, r });
        if (r < 4.5) fail(`对比度不足：${theme} ${textRole} on 12%-tint over ${s} = ${r.toFixed(2)} < 4.5`);
      }
    }
  }

  if (errors.length) return { ok: false, errors, contrastRows };

  /* ── 4. 生成 CSS ───────────────────────────────────────── */
  const refLines = stops
    .map((s) => `${IND}--ref-neutral-${s.tone}: ${s.hex};${s.note ? ` /* ${s.note} */` : ''}`)
    .join('\n');

  const brandRefLines = brandStops
    .map((s) => `${IND}--ref-brand-${s.tone}: ${s.hex};${s.note ? ` /* ${s.note} */` : ''}`)
    .join('\n');

  // 语义色阶单独成块：一个意图一套，tone 语义与中性/品牌不同（横跨两套主题）。
  const intentRefBlocks = INTENTS.map((intent) => {
    const block = intentStops.get(intent);
    if (!block) return '';
    const lines = block.list
      .map((s) => `${IND}--ref-${intent}-${s.tone}: ${s.hex};${s.note ? ` /* ${s.note} */` : ''}`)
      .join('\n');
    return `/* 语义色阶 · ${intent}（文字 text/strong、容器 tint、边框 border，亮暗各一套） */\n@theme {\n${lines}\n}`;
  })
    .filter(Boolean)
    .join('\n\n');

  const brandLines = Object.entries(brand)
    .map(([k, v]) => `${IND}${k}: ${v};`)
    .join('\n');

  const semanticLines = Object.entries(tokens.semantic ?? {})
    .map(([k, v]) => `${IND}${k}: ${v};`)
    .join('\n');

  // 角色在 @theme 里注册成"变量自引用"，实际值由 :root 覆盖 ——
  // Tailwind v4 让 utility 与运行时主题共存的标准写法（与改造前一致）。
  const roleNames = Object.keys(system.dark);
  const themeMapping = [...roleNames, ...aliasNames]
    .filter((name) => name.startsWith('--color-'))
    .map((name) => `${IND}${name}: var(${name});`)
    .join('\n');

  const themeBlock = (theme) => {
    const lines = Object.entries(system[theme]).map(([name, ref]) => {
      const m = /^n(\d+)$/.exec(ref);
      if (m) return `${IND}${name}: var(--ref-neutral-${m[1]});`;
      const bm = /^b(\d+)$/.exec(ref);
      if (bm) return `${IND}${name}: var(--ref-brand-${bm[1]});`;
      const sm = INTENT_REF.exec(ref);
      if (sm) return `${IND}${name}: var(--ref-${sm[1]}-${sm[2]});`;
      const b = /^@([a-z0-9-]+)$/.exec(ref);
      if (b) return `${IND}${name}: var(--color-${b[1]});`;
      return `${IND}${name}: ${ref};`;
    });
    const aliasLines = aliasNames.map((name) => {
      const target = alias[name].startsWith('--') ? alias[name] : `--${alias[name]}`;
      return `${IND}${name}: var(${target});`;
    });
    return [
      theme === 'dark' ? ':root {' : ':root:not(.dark) {',
      `  color-scheme: ${theme};`,
      '',
      '  /* 系统角色（引用色阶） */',
      ...lines,
      '',
      '  /* 过渡别名：别名 → 角色，新代码禁用，2027-Q1 移除 */',
      ...aliasLines,
      '}',
    ].join('\n');
  };

  const css = `/* ─────────────────────────────────────────────────────────────
 * 自动生成，请勿手改。
 * 源：design/tokens.json v${version}
 * 重新生成：npm run tokens:build    校验：npm run tokens:check
 * ───────────────────────────────────────────────────────────── */

/* Layer 1 · reference：唯一色阶。tone = 实测 CIE L*，越大越亮。 */
@theme {
${refLines}
}

/* Layer 1b · 品牌色阶：只用于"品牌派生面"（选中容器等），与中性同构 */
@theme {
${brandRefLines}
}

${intentRefBlocks}

/* Layer 0 · 品牌基色（不随主题变化；语义色已下沉到角色层，随主题翻转） */
@theme {
${brandLines}
${semanticLines}
}

/* Layer 2 · 系统角色：此处只注册 Tailwind 工具类，值由下方 :root 提供 */
@theme {
${themeMapping}
}

${themeBlock('dark')}

${themeBlock('light')}
`;

  /* ── 5. 生成 antd 调色板 ───────────────────────────────── */
  const paletteOf = (theme) => {
    const out = {};
    for (const [slot, roleName] of Object.entries(antd[theme])) {
      if (slot.startsWith('$')) continue;
      const ref = system[theme][`--${roleName}`];
      if (ref === undefined) {
        fail(`antd.${theme}.${slot} 指向不存在的角色：${roleName}`);
        continue;
      }
      out[slot] = resolveRef(ref) ?? ref;
    }
    return out;
  };

  const darkPalette = paletteOf('dark');
  const lightPalette = paletteOf('light');
  if (errors.length) return { ok: false, errors, contrastRows };

  const ts = `// 自动生成，请勿手改。源：design/tokens.json v${version}
// 与 src/styles/generated/tokens.css 同源：改色只改 tokens.json 后重跑 npm run tokens:build。

export type ThemeMode = 'dark' | 'light';

export interface ThemePalette {
  surface: string;
  surfaceRaised: string;
  textPrimary: string;
  textSecondary: string;
  border: string;
  surfaceHover: string;
  danger: string;
  success: string;
  warning: string;
}

export const palette: Record<ThemeMode, ThemePalette> = ${JSON.stringify(
    { dark: darkPalette, light: lightPalette },
    null,
    2,
  )};
`;

  if (write) {
    mkdirSync(dirname(OUT.css), { recursive: true });
    writeFileSync(OUT.css, css, 'utf8');
    writeFileSync(OUT.ts, ts, 'utf8');
  }

  const semanticStopCount = [...intentStops.values()].reduce((n, s) => n + s.list.length, 0);

  return {
    ok: true,
    css,
    ts,
    contrastRows,
    summary: {
      version,
      stops: stops.length,
      intentStops: semanticStopCount,
      intents: intentStops.size,
      roles: roleNames.length,
      aliases: aliasNames.length,
    },
  };
}

/* ── CLI ─────────────────────────────────────────────────── */
const isMain = process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  const result = generate({ write: true });
  if (!result.ok) {
    console.error('\n✗ tokens.json 校验失败：\n');
    for (const e of result.errors) console.error(`  - ${e}`);
    process.exit(1);
  }
  const { version, stops, intentStops, intents, roles, aliases } = result.summary;
  console.log(`✓ tokens v${version} → ${stops} 档中性色阶 + ${intentStops} 档语义色阶（${intents} 意图），${roles} 个角色，${aliases} 个别名`);
  console.log('\n对比度矩阵（文字 × 表面，门槛 4.5:1）');
  console.log('theme  pair                                        ratio');
  for (const row of [...result.contrastRows].sort((a, b) => a.r - b.r).slice(0, 6)) {
    const name = `${row.t.replace('--color-', '')} on ${row.s.replace('--color-', '')}`;
    console.log(`${row.theme.padEnd(6)} ${name.padEnd(44)} ${row.r.toFixed(2)}`);
  }
  const min = result.contrastRows.reduce((m, r) => Math.min(m, r.r), Infinity);
  console.log(`\n最低 ${min.toFixed(2)}:1，共 ${result.contrastRows.length} 组，全部达标。`);
}
