/**
 * 知识条目上传格式白名单 —— 菜单选择器、拖拽上传与后端校验共用一份定义。
 * 旧版 .doc/.xls/.ppt 不具备可靠解析能力，不再作为可上传格式暴露。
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
] as const;

export const IMAGE_TYPE_SET = new Set<string>(IMAGE_TYPES);
export const DOC_TYPE_SET = new Set<string>(DOC_TYPES);

export const DOCUMENT_ACCEPT = DOC_TYPES.join(',');
export const IMAGE_ACCEPT = IMAGE_TYPES.join(',');
export const ALL_ACCEPT = [...DOC_TYPES, ...IMAGE_TYPES].join(',');

/** MIME 缺失时按扩展名补全；仅覆盖当前白名单中的扩展名。 */
export const EXTENSION_MIME: Record<string, string> = {
  pdf: 'application/pdf',
  txt: 'text/plain',
  md: 'text/markdown',
  csv: 'text/csv',
  html: 'text/html',
  htm: 'text/html',
  docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  pptx: 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
  png: 'image/png',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  webp: 'image/webp',
  gif: 'image/gif',
  bmp: 'image/bmp',
};
