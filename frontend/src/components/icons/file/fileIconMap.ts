import {
  File,
  FileCode2,
  FileImage,
  FileJson,
  FileSpreadsheet,
  FileText,
  FileType,
  Presentation,
  type LucideIcon,
} from '../modules';
import type { IconKey } from '../../../utils/attachmentMeta';

/**
 * 文件类型图标唯一映射表。
 * 业务组件只传文件类型的 `IconKey`，不要在页面里重复写扩展名 if/else。
 */
export const fileIconMap: Record<IconKey, LucideIcon> = {
  image: FileImage,
  pdf: FileText,
  word: FileText,
  json: FileJson,
  csv: FileSpreadsheet,
  markdown: FileCode2,
  text: FileType,
  slides: Presentation,
  code: FileCode2,
  generic: File,
};
