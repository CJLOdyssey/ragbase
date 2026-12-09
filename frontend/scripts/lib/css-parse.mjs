/**
 * 极简 CSS 结构解析：只为「体检 / 合并」这类工具服务。
 * 不做完整 CSS 语法分析，只保证：顶层节点、@media/@supports 嵌套、
 * 字符串与注释不被误切、字符偏移可直接用于原地重写。
 */

/** 把 CSS 切成节点树，保留字符偏移。 */
export function parse(text) {
  const text_ = text;
  const nodes = [];
  let i = 0;
  const n = text_.length;

  const skipString = (j) => {
    const quote = text_[j];
    j++;
    while (j < n && text_[j] !== quote) {
      if (text_[j] === '\\') j++;
      j++;
    }
    return j + 1;
  };

  while (i < n) {
    const wsStart = i;
    while (i < n && /\s/.test(text_[i])) i++;
    if (i >= n) break;

    if (text_[i] === '/' && text_[i + 1] === '*') {
      const end = text_.indexOf('*/', i + 2);
      i = end === -1 ? n : end + 2;
      nodes.push({ type: 'comment', start: wsStart, end: i });
      continue;
    }

    const start = i;
    let braceAt = -1;
    let semiAt = -1;
    let j = i;
    while (j < n) {
      const ch = text_[j];
      if (ch === '"' || ch === "'") {
        j = skipString(j);
        continue;
      }
      if (ch === '/' && text_[j + 1] === '*') {
        const end = text_.indexOf('*/', j + 2);
        j = end === -1 ? n : end + 2;
        continue;
      }
      if (ch === '{') {
        braceAt = j;
        break;
      }
      if (ch === ';') {
        semiAt = j;
        break;
      }
      j++;
    }

    if (braceAt === -1) {
      const end = semiAt === -1 ? n : semiAt + 1;
      nodes.push({ type: 'statement', start, end, prelude: text_.slice(start, end).trim() });
      i = end;
      continue;
    }

    let depth = 0;
    let k = braceAt;
    while (k < n) {
      const ch = text_[k];
      if (ch === '"' || ch === "'") {
        k = skipString(k);
        continue;
      }
      if (ch === '/' && text_[k + 1] === '*') {
        const end = text_.indexOf('*/', k + 2);
        k = end === -1 ? n : end + 2;
        continue;
      }
      if (ch === '{') depth++;
      else if (ch === '}') {
        depth--;
        if (depth === 0) break;
      }
      k++;
    }
    const end = Math.min(k + 1, n);
    const prelude = text_.slice(start, braceAt).trim();
    const bodyStart = braceAt + 1;
    const bodyEnd = end - 1;

    const node = {
      type: prelude.startsWith('@') ? 'at' : 'rule',
      start,
      end,
      prelude,
      bodyStart,
      bodyEnd,
      body: text_.slice(bodyStart, bodyEnd),
    };
    if (node.type === 'at' && /^@(media|supports|container|layer)\b/.test(prelude)) {
      node.children = parse(node.body).map((c) => shiftNode(c, bodyStart));
    }
    nodes.push(node);
    i = end;
  }

  return nodes;
}

function shiftNode(node, delta) {
  const shifted = { ...node };
  for (const key of ['start', 'end', 'bodyStart', 'bodyEnd']) {
    if (typeof shifted[key] === 'number') shifted[key] += delta;
  }
  if (node.children) shifted.children = node.children.map((c) => shiftNode(c, delta));
  return shifted;
}

/** 选择器列表 → 最后一个复合选择器集合。用于判断两条规则是否可能命中同一元素。 */
export function lastCompounds(selectorText) {
  return selectorText
    .split(',')
    .map((sel) => sel.trim())
    .filter(Boolean)
    .map((sel) => {
      const cleaned = sel.replace(/::?[a-z-]+(\([^)]*\))?/gi, '');
      const parts = cleaned.split(/[\s>+~]+/).filter(Boolean);
      return parts[parts.length - 1] || sel;
    });
}

export const intersects = (a, b) => a.some((x) => b.includes(x));

/** 取最后一个复合选择器里的类集合，用于判断是否为「同一元素的叠加态」。 */
export function lastCompoundClasses(selectorText) {
  return selectorText
    .split(',')
    .map((sel) => sel.trim())
    .filter(Boolean)
    .map((sel) => {
      const cleaned = sel.replace(/::?[a-z-]+(\([^)]*\))?/gi, '');
      const parts = cleaned.split(/[\s>+~]+/).filter(Boolean);
      const last = parts[parts.length - 1] || '';
      return new Set((last.match(/\.[a-zA-Z0-9_-]+/g) ?? []).map((c) => c.slice(1)));
    });
}

/** 粗略特异性：id×100 + 类/属性/伪类×10。只用于比较大小，不追求规范精确值。 */
export function specificity(selectorText) {
  return selectorText.split(',').map((sel) => {
    const cleaned = sel.replace(/::?[a-z-]+/gi, '');
    const ids = (cleaned.match(/#[a-zA-Z0-9_-]+/g) ?? []).length;
    const classes = (cleaned.match(/\.[a-zA-Z0-9_-]+|\[[^\]]*\]/g) ?? []).length;
    const types = (cleaned.match(/(^|[\s>+~])[a-zA-Z][a-zA-Z0-9]*/g) ?? []).length;
    return ids * 100 + classes * 10 + types;
  });
}

/** 最后复合选择器的原始文本（保留类型与伪类），用于无类名的兜底比较。 */
function rawLastCompounds(selectorText) {
  return selectorText
    .split(',')
    .map((sel) => sel.trim())
    .filter(Boolean)
    .map((sel) => {
      const parts = sel.split(/[\s>+~]+/).filter(Boolean);
      return (parts[parts.length - 1] || '').replace(/\s+/g, '');
    });
}

/** 两条选择器是否可能命中同一元素：最后一个复合的类集合互为子集。 */
export function mayHitSameElement(selA, selB) {
  const A = lastCompoundClasses(selA);
  const B = lastCompoundClasses(selB);
  const rawA = rawLastCompounds(selA);
  const rawB = rawLastCompounds(selB);
  return A.some((setA, i) =>
    B.some((setB, j) => {
      if (!setA.size && !setB.size) return rawA[i] === rawB[j];
      const [small, big] = setA.size <= setB.size ? [setA, setB] : [setB, setA];
      for (const cls of small) if (!big.has(cls)) return false;
      return true;
    }),
  );
}

/** 候选规则能否安全前移越过某条规则：命中同一元素且候选特异性不更高时不能前移。 */
export function moveBlockedBy(candidateSel, crossedSel) {
  if (!mayHitSameElement(candidateSel, crossedSel)) return false;
  const cand = Math.max(...specificity(candidateSel));
  const crossed = Math.min(...specificity(crossedSel));
  return cand <= crossed;
}

export const lineOf = (text, offset) => text.slice(0, offset).split('\n').length;

/** 按「规则体规范化文本」分组，便于找完全相同的声明块。 */
export function normalizeBody(body) {
  return body
    .split('\n')
    .map((l) => l.trim())
    .filter(Boolean)
    .join('');
}

/** 节点在源码中的缩进（用于合并选择器时对齐）。 */
export function indentOf(text, offset) {
  const lineStart = text.lastIndexOf('\n', offset - 1) + 1;
  const prefix = text.slice(lineStart, offset);
  return /^\s*$/.test(prefix) ? prefix : '';
}
