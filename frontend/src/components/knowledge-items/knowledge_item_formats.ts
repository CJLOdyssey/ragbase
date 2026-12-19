/**
 * 知识条目上传格式白名单 —— 菜单选择器、拖拽上传、导入向导与后端校验共用一份定义。
 * Office 97-2003 的 .doc/.xls/.ppt 通过 LibreOffice / xlrd / olefile 解析，已加入白名单。
 * 只有 rag_parsing 真正能抽出文本的格式才进入白名单：接收了却解析不出来的
 * 文件会变成一个永远索引失败的条目，比直接拒绝更糟。
 */
export const IMAGE_TYPES = [
  'image/png',
  'image/jpeg',
  'image/webp',
  'image/gif',
  'image/bmp',
] as const;

export const DOC_TYPES = [
  'application/pdf',
  'text/plain',
  'text/markdown',
  'text/csv',
  'text/html',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  'application/vnd.openxmlformats-officedocument.presentationml.presentation',
  'application/x-ipynb+json',
  'application/msword',
  'application/vnd.ms-excel',
  'application/vnd.ms-powerpoint',
] as const;

export const IMAGE_TYPE_SET = new Set<string>(IMAGE_TYPES);
export const DOC_TYPE_SET = new Set<string>(DOC_TYPES);

export const DOCUMENT_ACCEPT = DOC_TYPES.join(',');
export const IMAGE_ACCEPT = IMAGE_TYPES.join(',');
export const ALL_ACCEPT = [...DOC_TYPES, ...IMAGE_TYPES].join(',');

/** 导入向导文件选择框的 accept —— 扩展名更直观（含 .ipynb）。 */
export const DOCUMENT_ACCEPT_WITH_EXTENSIONS = [
  ...DOC_TYPES,
  '.pdf',
  '.docx',
  '.txt',
  '.md',
  '.csv',
  '.html',
  '.pptx',
  '.xlsx',
  '.ipynb',
  '.doc',
  '.xls',
  '.ppt',
].join(',');

/** 导入向导与快速上传统一入口的 accept：文档 + 图片（图片仅存储、不参与索引）。 */
export const ALL_ACCEPT_WITH_EXTENSIONS = [
  ...DOCUMENT_ACCEPT_WITH_EXTENSIONS.split(','),
  ...IMAGE_TYPES,
  '.png',
  '.jpg',
  '.jpeg',
  '.webp',
  '.gif',
  '.bmp',
].join(',');

/** MIME 缺失时按扩展名补全；仅覆盖当前白名单中的扩展名。 */
export const EXTENSION_MIME: Record<string, string> = {
  pdf: 'application/pdf',
  txt: 'text/plain',
  md: 'text/markdown',
  csv: 'text/csv',
  html: 'text/html',
  htm: 'text/html',
  docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  doc: 'application/msword',
  xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  xls: 'application/vnd.ms-excel',
  pptx: 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
  ppt: 'application/vnd.ms-powerpoint',
  ipynb: 'application/x-ipynb+json',
  png: 'image/png',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  webp: 'image/webp',
  gif: 'image/gif',
  bmp: 'image/bmp',
};

/** 导入向导限制：单次最多 5 个文件，单文件 ≤ 50 MB（图片 10 MB）。 */
export const WIZARD_MAX_FILES = 5;
export const WIZARD_MAX_DOC_BYTES = 50 * 1024 * 1024;
export const WIZARD_MAX_IMAGE_BYTES = 10 * 1024 * 1024;

/** 把浏览器可能给出的空 MIME 补全为白名单里的 MIME。 */
export function resolveMime(file: File): string {
  const raw = file.type;
  if (raw && raw !== 'application/octet-stream') return raw;
  const ext = file.name.split('.').pop()?.toLowerCase() || '';
  return EXTENSION_MIME[ext] || raw || '';
}

/** 校验单个文件；返回错误码（供 i18n 提示），通过则返回 null。 */
export function validateWizardFile(
  file: File,
): 'typeDenied' | 'tooLarge' | 'empty' | null {
  const mime = resolveMime(file);
  const isImage = IMAGE_TYPE_SET.has(mime);
  if (!isImage && !DOC_TYPE_SET.has(mime)) return 'typeDenied';
  if (file.size <= 0) return 'empty';
  const limit = isImage ? WIZARD_MAX_IMAGE_BYTES : WIZARD_MAX_DOC_BYTES;
  return file.size > limit ? 'tooLarge' : null;
}

/** 人类可读的文件大小（导入向导列表用）。 */
export function formatFileSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}
