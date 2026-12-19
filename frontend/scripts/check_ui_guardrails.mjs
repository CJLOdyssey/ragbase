import fs from 'node:fs';
import path from 'node:path';

const root = path.resolve('src');
const componentsRoot = path.join(root, 'components');

function walk(dir, predicate) {
  const out = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      if (entry.name === '__tests__' || entry.name === 'node_modules') continue;
      // generated/ 由 scripts/build-tokens.mjs 产出，不占手写 CSS 预算
      if (entry.name === 'generated') continue;
      out.push(...walk(full, predicate));
    } else if (predicate(full)) {
      out.push(full);
    }
  }
  return out;
}

const tsxFiles = walk(componentsRoot, (file) => file.endsWith('.tsx'));
const cssFiles = walk(root, (file) => file.endsWith('.css'));

const rawTags = { button: 0, input: 0, select: 0, textarea: 0 };
const rawTagFiles = [];
for (const file of tsxFiles) {
  const source = fs.readFileSync(file, 'utf8');
  let hit = false;
  for (const tag of Object.keys(rawTags)) {
    const count = (source.match(new RegExp(`<${tag}(?=[\\s/>])`, 'g')) ?? [])
      .length;
    rawTags[tag] += count;
    if (count > 0) hit = true;
  }
  if (hit) rawTagFiles.push(path.relative(root, file));
}

const allSource = [...tsxFiles, ...cssFiles]
  .map((file) => fs.readFileSync(file, 'utf8'))
  .join('\n');

const forbiddenColors = ['#3370ff', '#6366f1'];
const forbiddenColorHits = Object.fromEntries(
  forbiddenColors.map((color) => [
    color,
    (allSource.match(new RegExp(color, 'gi')) ?? []).length,
  ]),
);

const cssMetrics = cssFiles.map((file) => {
  const lines = fs.readFileSync(file, 'utf8').split('\n').length;
  const important = (fs.readFileSync(file, 'utf8').match(/!important/g) ?? [])
    .length;
  return { file: path.relative(root, file), lines, important };
});
const cssTotal = cssMetrics.reduce((sum, item) => sum + item.lines, 0);
const cssImportant = cssMetrics.reduce((sum, item) => sum + item.important, 0);
const cssMax = cssMetrics.sort((a, b) => b.lines - a.lines)[0];

const toPosix = (value) => value.split(path.sep).join('/');
const tsxMetrics = walk(root, (file) => file.endsWith('.tsx')).map((file) => ({
  file: toPosix(path.relative(root, file)),
  lines: fs.readFileSync(file, 'utf8').split('\n').length,
}));
const largeTsx = tsxMetrics
  .filter((item) => item.lines > 500)
  .sort((a, b) => b.lines - a.lines);

// large TSX 采用文件级棘轮：只允许既有文件被拆分或保持不变。
// 仅收紧数量不够——拆掉一个再新增一个会保持数量不变，但债务已被置换。
const baselinePath = path.resolve('design/ui-guard-baseline.json');
const updateBaseline = process.argv.includes('--update-baseline');
let baseline;
try {
  baseline = JSON.parse(fs.readFileSync(baselinePath, 'utf8'));
} catch (error) {
  console.error(
    `无法读取 large TSX 基线 ${baselinePath}；请恢复该文件后再运行门禁。`,
  );
  console.error(error instanceof Error ? error.message : String(error));
  process.exit(1);
}
if (
  !Number.isInteger(baseline.largeTsxCount) ||
  baseline.largeTsxCount < 0 ||
  !baseline.files ||
  typeof baseline.files !== 'object' ||
  Array.isArray(baseline.files)
) {
  console.error(`large TSX 基线格式无效：${baselinePath}`);
  process.exit(1);
}

const baselineFiles = new Map(Object.entries(baseline.files));
const baselineFileCount = Object.keys(baseline.files).length;
if (baselineFileCount !== baseline.largeTsxCount) {
  console.error(
    `large TSX 基线自检失败：largeTsxCount=${baseline.largeTsxCount}，files=${baselineFileCount}`,
  );
  process.exit(1);
}
for (const [file, lines] of baselineFiles) {
  if (!Number.isInteger(lines) || lines <= 500) {
    console.error(`large TSX 基线条目无效：${file} (${lines})`);
    process.exit(1);
  }
}

const newLargeTsx = largeTsx.filter((item) => !baselineFiles.has(item.file));
const grownLargeTsx = largeTsx.filter((item) => {
  const baselineLines = baselineFiles.get(item.file);
  return baselineLines !== undefined && item.lines > baselineLines;
});
const countIncreased = largeTsx.length > baseline.largeTsxCount;

const budgets = {
  // ratchet：10800 → 10750（工作区实测 10608）。
  // model-center-core.css 还挂着在途功能改动，未纳入本次提交，
  // 那部分提交后可按实际值再收紧到 10650。
  cssTotal: 10750,
  cssMaxFile: 3000,
  cssImportant: 66,
  largeTsxCount: baseline.largeTsxCount,
};

const report = {
  generatedAt: new Date().toISOString(),
  rawTags,
  rawTagFiles,
  forbiddenColorHits,
  css: {
    files: cssFiles.length,
    totalLines: cssTotal,
    important: cssImportant,
    largest: cssMax,
    budgets,
  },
  largeTsx: {
    count: largeTsx.length,
    budget: budgets.largeTsxCount,
    baselineFile: toPosix(path.relative(process.cwd(), baselinePath)),
    newFiles: newLargeTsx,
    grownFiles: grownLargeTsx,
    canTighten:
      largeTsx.length < baseline.largeTsxCount &&
      newLargeTsx.length === 0 &&
      grownLargeTsx.length === 0,
    files: largeTsx,
  },
};

fs.writeFileSync(
  path.resolve(
    '..',
    '..',
    'docs',
    'test-evidence',
    'ui_audit_after',
    'ui_guardrails.json',
  ),
  JSON.stringify(report, null, 2),
);

const violations = [];
const rawTotal = Object.values(rawTags).reduce((sum, count) => sum + count, 0);
if (rawTotal > 0) violations.push(`raw HTML controls: ${rawTotal}`);
for (const [color, count] of Object.entries(forbiddenColorHits)) {
  if (count > 0) violations.push(`forbidden color ${color}: ${count}`);
}
if (/Great Vibes/.test(allSource)) {
  violations.push('obsolete handwritten brand font still referenced');
}
if (cssTotal > budgets.cssTotal)
  violations.push(`CSS lines ${cssTotal} > ${budgets.cssTotal}`);
if (cssMax.lines > budgets.cssMaxFile)
  violations.push(`largest CSS ${cssMax.lines} > ${budgets.cssMaxFile}`);
if (cssImportant > budgets.cssImportant)
  violations.push(`!important ${cssImportant} > ${budgets.cssImportant}`);
if (countIncreased)
  violations.push(
    `large TSX count ${largeTsx.length} > baseline ${baseline.largeTsxCount}`,
  );
for (const item of newLargeTsx) {
  violations.push(
    `new large TSX ${item.file} (${item.lines} lines) is not in baseline`,
  );
}
for (const item of grownLargeTsx) {
  violations.push(
    `large TSX ${item.file} grew ${baselineFiles.get(item.file)} -> ${item.lines} lines`,
  );
}

console.log(JSON.stringify(report, null, 2));
if (violations.length > 0) {
  console.error('\nUI guardrail violations:');
  for (const item of violations) console.error(`- ${item}`);
  process.exit(1);
}

if (updateBaseline) {
  const nextBaseline = {
    $comment: baseline.$comment,
    largeTsxCount: largeTsx.length,
    files: Object.fromEntries(largeTsx.map((item) => [item.file, item.lines])),
  };
  fs.writeFileSync(baselinePath, `${JSON.stringify(nextBaseline, null, 2)}\n`);
  console.log(
    `\nlarge TSX baseline tightened: ${baseline.largeTsxCount} -> ${largeTsx.length}`,
  );
} else if (report.largeTsx.canTighten) {
  console.log(
    `\nlarge TSX improved ${baseline.largeTsxCount} -> ${largeTsx.length}; run npm run ui:guard:update-baseline to tighten the committed baseline.`,
  );
}
console.log('\nUI guardrails passed.');
