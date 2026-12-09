import { useState } from 'react';
import {
  File,
  FileCode2,
  FileJson,
  FileSpreadsheet,
  FileText,
  FileType,
  Image,
  Presentation,
  X,
  type LucideIcon,
} from '@/components/icons/modules';
import { useTranslation } from 'react-i18next';
import type { AttachedFile } from '../../types/input';
import {
  fileIconKey,
  fmtSize,
  isImage,
  type IconKey,
} from '../../utils/attachmentMeta';
import UiButton from '@/ui/button';

const ICONS: Record<IconKey, LucideIcon> = {
  image: Image,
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

interface Props {
  files: AttachedFile[];
  onRemove: (id: string) => void;
  onPreview?: (file: AttachedFile) => void;
}

function renderIcon(f: AttachedFile) {
  const Icon = ICONS[fileIconKey({ content_type: f.type, filename: f.name })];
  return <Icon size={14} />;
}

/**
 * 共享附件列表 —— 由 InputToolbar 使用（textarea 上方的附件栏）。
 * 已上传图片显示缩略图；可选的 onPreview 使名称变为按钮。
 */
export default function AttachmentList({ files, onRemove, onPreview }: Props) {
  if (files.length === 0) return null;

  return (
    <div className="flex flex-wrap gap-2 px-4">
      {files.map((f) => (
        <AttachmentChip
          key={f.id}
          file={f}
          onRemove={onRemove}
          onPreview={onPreview}
        />
      ))}
    </div>
  );
}

function AttachmentChip({
  file,
  onRemove,
  onPreview,
}: {
  file: AttachedFile;
  onRemove: (id: string) => void;
  onPreview?: (file: AttachedFile) => void;
}) {
  const [thumbFailed, setThumbFailed] = useState(false);
  const { t } = useTranslation();
  const previewEnabled =
    !!onPreview && file.status === 'done' && !!file.attachmentId;
  const showThumb =
    file.status === 'done' &&
    !!file.attachmentId &&
    isImage(file.name) &&
    !thumbFailed;

  return (
    <span className="inline-flex items-center gap-1.5 px-2 py-1 bg-[var(--color-surface-raised)] border border-[var(--color-border)] rounded-md text-xs">
      {showThumb ? (
        <img
          src={`/api/attachments/${file.attachmentId}`}
          alt={file.name}
          className="h-10 w-10 rounded object-cover"
          onError={() => setThumbFailed(true)}
        />
      ) : (
        renderIcon(file)
      )}

      {previewEnabled ? (
        <UiButton
          type="button"
          onClick={() => onPreview?.(file)}
          className="max-w-[240px] inline-flex items-center gap-1.5 bg-transparent border-none p-0 text-left cursor-pointer hover:underline"
          aria-label={`Preview ${file.name}`}
        >
          <span className="max-w-[120px] truncate text-[var(--color-text-primary)]">
            {file.name}
          </span>
          <span className="text-[var(--color-text-muted)] text-xs">
            {fmtSize(file.size)}
          </span>
        </UiButton>
      ) : (
        <span className="inline-flex items-center gap-1.5">
          <span className="max-w-[120px] truncate text-[var(--color-text-primary)]">
            {file.name}
          </span>
          <span className="text-[var(--color-text-muted)] text-xs">
            {fmtSize(file.size)}
          </span>
        </span>
      )}

      {file.status === 'uploading' && (
        <span className="text-[var(--color-text-muted)] text-xs">
          {file.progress ?? 0}%
        </span>
      )}
      {file.status === 'error' && (
        <span className="text-[var(--color-danger)] text-xs">
          {t('attachment.failed')}
        </span>
      )}
      <UiButton
        type="button"
        className="p-0.5 bg-transparent border-none rounded text-[var(--color-text-muted)] cursor-pointer flex items-center justify-center hover:text-[var(--color-text-primary)] hover:bg-[var(--color-surface-hover)]"
        onClick={(e) => {
          e.stopPropagation();
          onRemove(file.id);
        }}
        aria-label={`Remove ${file.name}`}
      >
        <X size={12} />
      </UiButton>
    </span>
  );
}
