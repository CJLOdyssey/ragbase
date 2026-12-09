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
import { contrast, isAlphaColor, lstar } from './lib/color.mjs';

const here = dirname(fileURLToPath(import.meta.url));
export const ROOT = resolve(here, '..');
export const TOKENS_PATH = resolve(ROOT, 'design/tokens.json');
export const OUT = {
  css: resolve(ROOT, 'src/styles/generated/tokens.css'),
  ts: resolve(ROOT, 'src/theme/palette.generated.ts'),
};

const IND = '  ';
const TEXT_ROLES = ['--color-text', '--color-text-variant', '--color-text-muted', '--color-text-subtle'];
const SURFACE_ROLES = ['--color-bg', '--color-surface', '--color-surface-low', '--color-surface-overlay'];

export function generate({ write = false } = {}) {
  const tokens = JSON.parse(readFileSync(TOKENS_PATH, 'utf8'));
  const { version, neutral, brand, semantic, system, alias, antd } = tokens;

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

  /* ── 2. 引用完整性 ─────────────────────────────────────── */
  const resolveRef = (ref) => {
    if (typeof ref !== 'string') return null;
    const m = /^n(\d+)$/.exec(ref);
    if (!m) return null;
    const stop = byTone.get(Number(m[1]));
    if (!stop) fail(`引用了不存在的档位 n${m[1]}`);
    return stop ? stop.hex : null;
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
  }

  if (errors.length) return { ok: false, errors, contrastRows };

  /* ── 4. 生成 CSS ───────────────────────────────────────── */
  const refLines = stops
    .map((s) => `${IND}--ref-neutral-${s.tone}: ${s.hex};${s.note ? ` /* ${s.note} */` : ''}`)
    .join('\n');

  const brandLines = Object.entries(brand)
    .map(([k, v]) => `${IND}${k}: ${v};`)
    .join('\n');

  const semanticLines = Object.entries(semantic)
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
      return m
        ? `${IND}${name}: var(--ref-neutral-${m[1]});`
        : `${IND}${name}: ${ref};`;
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
      '  /* 过渡别名：旧名 → 角色，新代码禁用，2027-Q1 移除 */',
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

/* Layer 0 · 品牌与语义基色（不随主题变化） */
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

  return {
    ok: true,
    css,
    ts,
    contrastRows,
    summary: { version, stops: stops.length, roles: roleNames.length, aliases: aliasNames.length },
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
  const { version, stops, roles, aliases } = result.summary;
  console.log(`✓ tokens v${version} → ${stops} 档色阶，${roles} 个角色，${aliases} 个别名`);
  console.log('\n对比度矩阵（文字 × 表面，门槛 4.5:1）');
  console.log('theme  pair                                        ratio');
  for (const row of [...result.contrastRows].sort((a, b) => a.r - b.r).slice(0, 6)) {
    const name = `${row.t.replace('--color-', '')} on ${row.s.replace('--color-', '')}`;
    console.log(`${row.theme.padEnd(6)} ${name.padEnd(44)} ${row.r.toFixed(2)}`);
  }
  const min = result.contrastRows.reduce((m, r) => Math.min(m, r.r), Infinity);
  console.log(`\n最低 ${min.toFixed(2)}:1，共 ${result.contrastRows.length} 组，全部达标。`);
}
