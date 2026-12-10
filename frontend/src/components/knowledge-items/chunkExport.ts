import type { KnowledgeItemChunk } from '../../api/client/knowledgeItems';

export type ChunkExportFormat = 'json' | 'csv' | 'markdown';

function safeFileName(name: string): string {
  return name.replace(/[^\w\u4e00-\u9fa5.-]+/g, '_').slice(0, 80) || 'chunks';
}

function serializeJson(chunks: KnowledgeItemChunk[]): string {
  return JSON.stringify(
    {
      exportedAt: new Date().toISOString(),
      count: chunks.length,
      chunks: chunks.map((c, i) => ({
        index: i + 1,
        id: c.id,
        enabled: c.enabled,
        tags: c.tags,
        text: c.text,
        metadata: c.metadata,
      })),
    },
    null,
    2,
  );
}

function csvCell(value: unknown): string {
  const s = value == null ? '' : String(value);
  // RFC4180：含逗号/引号/换行时用双引号包裹，内部引号翻倍
  return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

function serializeCsv(chunks: KnowledgeItemChunk[]): string {
  const header = 'index,id,enabled,tags,text';
  const rows = chunks.map((c, i) =>
    [
      i + 1,
      c.id ?? '',
      c.enabled === false ? 'false' : 'true',
      (c.tags ?? []).join('|'),
      c.text,
    ]
      .map(csvCell)
      .join(','),
  );
  // BOM 让 Excel 正确识别 UTF-8 中文
  return `\uFEFF${[header, ...rows].join('\r\n')}`;
}

function serializeMarkdown(chunks: KnowledgeItemChunk[]): string {
  const lines: string[] = [
    `# 分块导出`,
    '',
    `共 ${chunks.length} 个分块，导出时间 ${new Date().toLocaleString()}`,
    '',
  ];
  chunks.forEach((c, i) => {
    lines.push(`## CHUNK #${i + 1}`);
    if (c.id) lines.push(`- ID: \`${c.id}\``);
    lines.push(`- 状态: ${c.enabled === false ? '已禁用' : '已启用'}`);
    if (c.tags?.length) lines.push(`- 标签: ${c.tags.map((t) => `\`${t}\``).join(', ')}`);
    lines.push('', c.text, '');
  });
  return lines.join('\n');
}

const MIME: Record<ChunkExportFormat, string> = {
  json: 'application/json;charset=utf-8',
  csv: 'text/csv;charset=utf-8',
  markdown: 'text/markdown;charset=utf-8',
};

/** 在浏览器本地把分块数据导出为文件并触发下载（无需后端接口）。 */
export function exportChunks(
  itemName: string,
  chunks: KnowledgeItemChunk[],
  format: ChunkExportFormat,
): void {
  const content =
    format === 'json'
      ? serializeJson(chunks)
      : format === 'csv'
        ? serializeCsv(chunks)
        : serializeMarkdown(chunks);
  const blob = new Blob([content], { type: MIME[format] });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `${safeFileName(itemName)}_chunks.${format === 'markdown' ? 'md' : format}`;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  // 延迟释放，避免部分浏览器下载未开始就 revoke
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
