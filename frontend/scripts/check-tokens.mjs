#!/usr/bin/env node
// 令牌层四项断言，挂在 npm run ui:guard 后面。任一失败即退出 1。
//
//   1. 生成物同步 —— 磁盘上的 generated/* 必须等于 tokens.json 重算结果
//   2. 色阶与对比度 —— 由 generate() 内联校验（单调性 + 32 组对比度）
//   3. 裸 hex ratchet —— 不允许新增硬编码色值，只允许单调递减
//   4. 别名不重复定义 —— 别名必须指向存在的角色（避免悬空 var）
//
// ratchet 说明：全项目尚有 240+ 处历史裸 hex（model-center、知识库详情等 CSS）。
// 企业惯例不是"禁止"而是"冻结基线 + 只许降"，否则迁移会变成一次性大爆炸。
// 基线文件：design/token-baseline.json；用 --update-baseline 在数量下降后刷新。
import { readFileSync, writeFileSync, readdirSync } from 'node:fs';
import { join, resolve, relative } from 'node:path';
import { generate, ROOT, OUT } from './build-tokens.mjs';

const BASELINE = resolve(ROOT, 'design/token-baseline.json');
const SRC = resolve(ROOT, 'src');
const HEX = /#[0-9a-fA-F]{6}\b/g;

const problems = [];
const notes = [];

/* ── 1 & 2. 生成物同步 + 色阶/对比度 ────────────────────────── */
const result = generate({ write: false });
if (!result.ok) {
  for (const e of result.errors) problems.push(`tokens.json: ${e}`);
} else {
  for (const [label, path, expected] of [
    ['tokens.css', OUT.css, result.css],
    ['palette.generated.ts', OUT.ts, result.ts],
  ]) {
    let actual = '';
    try {
      actual = readFileSync(path, 'utf8');
    } catch {
      problems.push(`${label} 不存在，请运行 npm run tokens:build`);
      continue;
    }
    if (actual !== expected) {
      problems.push(`${label} 与 tokens.json 不一致 —— 改了令牌没重新生成？`);
    }
  }
  const min = result.contrastRows.reduce((m, r) => Math.min(m, r.r), Infinity);
  notes.push(`色阶 ${result.summary.stops} 档 · 角色 ${result.summary.roles} 个 · 对比度 ${result.contrastRows.length} 组最低 ${min.toFixed(2)}:1`);
}

/* ── 3. 裸 hex ratchet ─────────────────────────────────────── */
function walk(dir, out = []) {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const p = join(dir, entry.name);
    if (entry.isDirectory()) {
      if (['node_modules', 'generated', '__tests__', 'dist', 'dist-cascade-check'].includes(entry.name)) continue;
      walk(p, out);
    } else if (/\.(tsx?|css)$/.test(entry.name)) out.push(p);
  }
  return out;
}

const counts = {};
let total = 0;
for (const file of walk(SRC)) {
  const found = readFileSync(file, 'utf8').match(HEX);
  if (!found) continue;
  const key = relative(ROOT, file).replace(/\\/g, '/');
  counts[key] = found.length;
  total += found.length;
}

const updateBaseline = process.argv.includes('--update-baseline');
if (updateBaseline) {
  writeFileSync(
    BASELINE,
    `${JSON.stringify(
      {
        $comment: '裸 hex 冻结基线。只允许下调：删掉硬编码后跑 npm run tokens:check -- --update-baseline 刷新。',
        total,
        perFile: Object.fromEntries(Object.entries(counts).sort((a, b) => b[1] - a[1])),
      },
      null,
      2,
    )}\n`,
    'utf8',
  );
  console.log(`✓ 已刷新基线：${total} 处 / ${Object.keys(counts).length} 个文件`);
  process.exit(0);
}

let baseline;
try {
  baseline = JSON.parse(readFileSync(BASELINE, 'utf8'));
} catch {
  problems.push('缺少 design/token-baseline.json —— 首次运行请执行 npm run tokens:check -- --update-baseline');
  baseline = { total: 0, perFile: {} };
}

if (total > baseline.total) {
  const offenders = Object.entries(counts)
    .filter(([f, n]) => n > (baseline.perFile[f] ?? 0))
    .map(([f, n]) => `${f} +${n - (baseline.perFile[f] ?? 0)}（${baseline.perFile[f] ?? 0} → ${n}）`);
  problems.push(
    `新增硬编码色值 ${total - baseline.total} 处（基线 ${baseline.total} → 现在 ${total}）：\n    ` +
      offenders.join('\n    ') +
      '\n    新颜色请挂到 design/tokens.json 的 system 角色，不要在组件里写 hex。',
  );
} else if (total < baseline.total) {
  notes.push(`裸 hex 已降至 ${total} 处（基线 ${baseline.total}），可执行 npm run tokens:check -- --update-baseline 收紧基线`);
}

/* ── 输出 ─────────────────────────────────────────────────── */
console.log('令牌校验');
for (const n of notes) console.log(`  · ${n}`);
console.log(`  · 裸 hex ${total} 处 / 基线 ${baseline.total} 处`);

if (problems.length) {
  console.error('\n✗ 令牌校验未通过：\n');
  for (const p of problems) console.error(`  - ${p}`);
  process.exit(1);
}
console.log('\n✓ 全部通过');
