#!/usr/bin/env node
/**
 * CSS 体检：为「断点收敛 / 重复块合并 / 结构选择器 / 主题旁路」四项改造出清单。
 *
 *   node scripts/css-inventory.mjs     出清单（写 ../output/css-inventory.json，不改源码）
 *
 * 合并动作在 scripts/css-merge.mjs，两者共用 scripts/lib/css-parse.mjs 的解析与判据。
 */
import fs from 'node:fs';
import path from 'node:path';
import { parse, lastCompounds, intersects, lineOf, normalizeBody } from './lib/css-parse.mjs';

const SRC = path.resolve('src');

function collectCss(dir, out = []) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      if (entry.name === 'node_modules' || entry.name === 'generated') continue;
      collectCss(full, out);
    } else if (entry.name.endsWith('.css')) {
      out.push(full);
    }
  }
  return out;
}

/** 合并一个同条件 media 块能省下的行数：仅省掉外层包裹（开 + 闭），内容一行不减。 */
const wrapperLines = 2;

const report = { generatedAt: new Date().toISOString(), files: [], totals: {} };
const mediaGroups = [];
const duplicateGroups = [];
const structural = [];
const themeBypass = [];

for (const file of collectCss(SRC).sort()) {
  const text = fs.readFileSync(file, 'utf8');
  const rel = path.relative(SRC, file).replace(/\\/g, '/');
  const nodes = parse(text);

  // ① 同条件 media 块
  const byCond = new Map();
  nodes.forEach((node, idx) => {
    if (node.type === 'at' && /^@media\b/.test(node.prelude)) {
      const cond = node.prelude.replace(/\s+/g, ' ').trim();
      if (!byCond.has(cond)) byCond.set(cond, []);
      byCond.get(cond).push({ idx, node });
    }
  });

  const plan = [];
  for (const [cond, blocks] of byCond) {
    if (blocks.length < 2) continue;
    let mergeable = 1;
    const blocked = [];
    for (const candidate of blocks.slice(1)) {
      const from = blocks[0].idx;
      const to = candidate.idx;
      const sel = (candidate.node.children ?? []).filter((c) => c.type === 'rule').flatMap((c) => lastCompounds(c.prelude));
      let hit = null;
      for (let k = from + 1; k < to && !hit; k++) {
        const between = nodes[k];
        const crossed =
          between.type === 'rule'
            ? [between]
            : between.type === 'at'
              ? (between.children ?? []).filter((c) => c.type === 'rule')
              : [];
        hit = crossed.find((c) => intersects(lastCompounds(c.prelude), sel)) ?? null;
      }
      if (hit) blocked.push({ line: lineOf(text, candidate.node.start), by: hit.prelude.slice(0, 50) });
      else mergeable++;
    }
    if (mergeable > 1) plan.push({ cond, blocks: mergeable, total: blocks.length, savedLines: (mergeable - 1) * wrapperLines });
    if (blocked.length) plan.push({ cond, blocked: blocked.length, firstLine: blocked[0].line, by: blocked[0].by });
  }
  if (plan.length) mediaGroups.push({ file: rel, plan });

  // ② 完全相同的声明块
  const rules = [];
  const walk = (list) => {
    for (const node of list) {
      if (node.type === 'rule') rules.push(node);
      if (node.children) walk(node.children);
    }
  };
  walk(nodes);

  const byBody = new Map();
  for (const rule of rules) {
    const body = normalizeBody(rule.body);
    if (body.length < 40) continue;
    if (!byBody.has(body)) byBody.set(body, []);
    byBody.get(body).push(rule);
  }
  for (const [body, group] of byBody) {
    if (group.length < 2) continue;
    duplicateGroups.push({
      file: rel,
      count: group.length,
      firstLine: lineOf(text, group[0].start),
      declarations: (body.match(/[a-z-]+:/g) ?? []).length,
      selectors: group.map((g) => g.prelude.replace(/\s+/g, ' ').slice(0, 48)),
    });
  }

  // ③ 结构选择器
  const hits = [];
  const re = /(nth-child|nth-of-type|:\s*not\(|>\s*(span|div|button|li|a)\b)/g;
  let m;
  while ((m = re.exec(text))) hits.push({ line: lineOf(text, m.index), snippet: text.slice(m.index, m.index + 40) });
  if (hits.length) structural.push({ file: rel, count: hits.length, hits: hits.slice(0, 10) });

  // ④ 主题旁路：.is-light/.is-dark 与裸 hex
  const bypass = [];
  const inspect = (node) => {
    if (!node.prelude) return;
    if (/\.is-(light|dark)\b/.test(node.prelude)) {
      bypass.push({ kind: 'is-light', line: lineOf(text, node.start), selector: node.prelude.replace(/\s+/g, ' ').slice(0, 64) });
    }
    for (const hex of (node.body ?? '').match(/#[0-9a-fA-F]{3,8}\b/g) ?? []) {
      bypass.push({ kind: 'hex', line: lineOf(text, node.start), value: hex, selector: node.prelude.replace(/\s+/g, ' ').slice(0, 48) });
    }
  };
  for (const node of nodes) {
    inspect(node);
    (node.children ?? []).forEach(inspect);
  }
  if (bypass.length) themeBypass.push({ file: rel, count: bypass.length, items: bypass.slice(0, 24) });

  report.files.push({ file: rel, lines: text.split('\n').length });
}

report.totals = {
  cssFiles: report.files.length,
  cssLines: report.files.reduce((s, f) => s + f.lines, 0),
  mediaMergeable: mediaGroups.reduce((s, g) => s + g.plan.filter((p) => p.blocks).length, 0),
  mediaSavableLines: mediaGroups.reduce((s, g) => s + g.plan.reduce((x, p) => x + (p.savedLines ?? 0), 0), 0),
  duplicateGroups: duplicateGroups.length,
  duplicateExtraRules: duplicateGroups.reduce((s, g) => s + g.count - 1, 0),
  structuralSelectors: structural.reduce((s, f) => s + f.count, 0),
  themeBypass: themeBypass.reduce((s, f) => s + f.count, 0),
};
report.mediaGroups = mediaGroups;
report.duplicates = duplicateGroups.sort((a, b) => b.count - a.count);
report.structural = structural.sort((a, b) => b.count - a.count);
report.themeBypass = themeBypass.sort((a, b) => b.count - a.count);

const outputDir = path.resolve('..', 'output');
fs.mkdirSync(outputDir, { recursive: true });
fs.writeFileSync(path.join(outputDir, 'css-inventory.json'), JSON.stringify(report, null, 2));

console.log(JSON.stringify(report.totals, null, 2));
console.log('\n同条件 media 块：');
for (const g of mediaGroups) {
  for (const p of g.plan) {
    if (p.blocks) console.log(`  可合并 ${g.file}  ${p.cond}  ${p.blocks}/${p.total} 块  -${p.savedLines} 行`);
    else console.log(`  受阻   ${g.file}  ${p.cond}  ${p.blocked} 块（首个 :${p.firstLine} 被 ${p.by} 挡住）`);
  }
}
console.log('\n重复声明块 Top8：');
for (const d of report.duplicates.slice(0, 8)) console.log(`  ${d.file}:${d.firstLine}  ${d.count} 处 × ${d.declarations} 声明`);
console.log('\n主题旁路：');
for (const t of report.themeBypass.slice(0, 5)) console.log(`  ${t.file}  ${t.count} 处`);
console.log('\n清单写入 ../output/css-inventory.json（未改动源码）');
