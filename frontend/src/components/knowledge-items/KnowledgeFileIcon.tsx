import { extColorOf, getExt } from './knowledgeItemUtils';
import { fileIconKey } from '../../utils/attachmentMeta';
import { fileIconMap } from '../icons/file/fileIconMap';

interface KnowledgeFileIconProps {
  /** 真实文件名，用于解析扩展名并选择对应文件类型图标。 */
  name: string;
  /** 图标像素尺寸。 */
  size?: number;
  /** 带浅色底/描边的方形图标（卡片、表格名称列）。 */
  framed?: boolean;
}

/**
 * 知识条目文件图标：按真实扩展名映射 Markdown / PDF / Word / 表格 /
 * 图片 / PPT / HTML 等类型，不再是所有文档共用同一个 FileText。
 */
export default function KnowledgeFileIcon({
  name,
  size = 18,
  framed = false,
}: KnowledgeFileIconProps) {
  const ext = getExt(name);
  const color = extColorOf(ext);
  const Icon = fileIconMap[fileIconKey({ filename: name })];
  const label = ext ? ext.toUpperCase() : undefined;

  if (framed) {
    return (
      <span
        className="inline-flex items-center justify-center h-7 w-7 rounded-sm shrink-0"
        style={{
          color,
          background: `color-mix(in srgb, ${color} 12%, transparent)`,
          border: `1px solid color-mix(in srgb, ${color} 24%, transparent)`,
        }}
        title={label}
      >
        <Icon size={size} strokeWidth={1.5} />
      </span>
    );
  }

  return (
    <span
      className="kb-items-file-icon"
      style={{ color }}
      title={label}
      aria-hidden="true"
    >
      <Icon size={size} strokeWidth={1.5} />
    </span>
  );
}
