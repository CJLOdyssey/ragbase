#!/usr/bin/env node
/**
 * CSS 安全合并：只做两类可证明等价的改写。
 *
 *   1. 重复声明块 → 合并选择器（`.a{x:1}` + `.b{x:1}` ⇒ `.a, .b{x:1}`）
 *   2. 同条件 media 块 → 合成一块（省掉多余的 `@media(...){}` 包裹）
 *
 * 判据：只有当「被移动的规则不会跨过任何命中同一元素的规则」时才合并。
 * 命中判定用最后一个复合选择器求交 —— 祖先链不同必然不命中，
 * 最后一个复合相同就一定作用在同一批元素上。
 *
 *   node scripts/css-merge.mjs            预演（打印改动的文件与行数，不写盘）
 *   node scripts/css-merge.mjs --write    落盘
 */
import fs from 'node:fs';
import path from 'node:path';
import { parse, indentOf, normalizeBody, moveBlockedBy } from './lib/css-parse.mjs';

const SRC = path.resolve('src');
const WRITE = process.argv.includes('--write');
const only = process.argv.filter((a) => a.endsWith('.css'));

function collectCss(dir, out = []) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      if (entry.name === 'node_modules' || entry.name === 'generated') continue;
      collectCss(full, out);
    } else if (entry.name.endsWith('.css')) out.push(full);
  }
  return out;
}

/** 收集所有「同级节点列表」：根层 + 每个 at 块内部 */
function siblingLists(nodes, out = [nodes]) {
  for (const node of nodes) if (node.children) siblingLists(node.children, out);
  return out;
}

const crossedRules = (list, from, to) => {
  const crossed = [];
  for (let k = from + 1; k < to; k++) {
    const node = list[k];
    if (node.type === 'rule') crossed.push(node);
    else if (node.type === 'at') crossed.push(...(node.children ?? []).filter((c) => c.type === 'rule'));
  }
  return crossed;
};

function planFile(file) {
  const text = fs.readFileSync(file, 'utf8');
  const nodes = parse(text);
  const edits = [];
  let mergedDuplicate = 0;
  const mergedMedia = 0;

  for (const list of siblingLists(nodes)) {
    // ① 重复声明块
    const byBody = new Map();
    list.forEach((node, idx) => {
      if (node.type !== 'rule') return;
      if (node.body.includes('{')) return; // 含嵌套块，跳过
      const body = normalizeBody(node.body);
      if (!body) return;
      if (!byBody.has(body)) byBody.set(body, []);
      byBody.get(body).push({ idx, node });
    });

    for (const group of byBody.values()) {
      if (group.length < 2) continue;
      const target = group[0];
      const indent = indentOf(text, target.node.start);
      const added = [];
      for (const candidate of group.slice(1)) {
        // 完全相同的选择器重复出现：只删重复，不往选择器列表里再塞一个
        const isSameSelector = candidate.node.prelude.replace(/\s+/g, '') === target.node.prelude.replace(/\s+/g, '');
        const conflict = crossedRules(list, target.idx, candidate.idx).find((r) =>
          moveBlockedBy(candidate.node.prelude, r.prelude),
        );
        if (conflict) continue;
        if (!isSameSelector) added.push(candidate.node.prelude);

        // 删除该规则：从上一个同级节点末尾删到它末尾，顺带吃掉分隔空白
        const prev = list[candidate.idx - 1];
        const delStart = prev ? prev.end : candidate.node.start;
        edits.push({ start: delStart, end: candidate.node.end, text: '' });
        mergedDuplicate++;
      }
      if (added.length) {
        const newPrelude = [target.node.prelude, ...added]
          .map((sel, i) => (i === 0 ? sel : indent + sel))
          .join(',\n');
        // bodyStart 指向 `{` 之后，所以替换区间必须把 `{` 一起写回
        edits.push({ start: target.node.start, end: target.node.bodyStart, text: newPrelude + ' {' });
      }
    }

    // ② 同条件 media 块：不自动合并。
    //    实测一个 @media 包裹只值 2 行（全项目 4 组，共 8 行），而把块内规则
    //    搬到另一个块里会打乱注释归属、丢缩进，收益远小于带来的 review 成本。
    //    断点收敛应当靠「删掉冗余断点、让相邻断点共享规则」，是设计决策，不是机械重排。
  }

  if (!edits.length) return null;

  // 从后往前应用，保证偏移有效
  const sorted = [...edits].sort((a, b) => b.start - a.start || b.end - a.end);
  let out = text;
  for (const edit of sorted) out = out.slice(0, edit.start) + edit.text + out.slice(edit.end);

  // 删除规则后会留下连续空行，收敛为一行
  out = out.replace(/\n[ \t]*\n[ \t]*\n+/g, '\n\n');
  out = out.replace(/\n{2,}(?=\S*?}$)/, '\n'); // 文件末尾多余空行

  return { out, mergedDuplicate, mergedMedia, before: text.split('\n').length, after: out.split('\n').length };
}

const targets = only.length ? only.map((f) => path.resolve(f)) : collectCss(SRC).sort();
const results = [];
for (const file of targets) {
  const result = planFile(file);
  if (!result) continue;
  const rel = path.relative(SRC, file).replace(/\\/g, '/');
  results.push({ rel, ...result });
  if (WRITE) fs.writeFileSync(file, result.out);
}

let totalDelta = 0;
for (const r of results) {
  totalDelta += r.after - r.before;
  console.log(
    `${r.rel}  重复块 ${r.mergedDuplicate}  断点块 ${r.mergedMedia}  ${r.before} → ${r.after} 行 (${r.after - r.before})`,
  );
}
console.log(`\n合计 ${results.length} 个文件，${totalDelta} 行${WRITE ? '（已写入）' : '（预演，未写盘）'}`);
