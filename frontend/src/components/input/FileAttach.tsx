import { useCallback, useEffect, useRef, useState } from 'react';
import type * as React from 'react';
import { Paperclip } from '@/components/icons/modules';
import { useTranslation } from 'react-i18next';
import type { FileRejection } from '../../types/input';
import UiButton from '@/ui/button';
import UiInput from '@/ui/input';

interface Props {
  onAdd: (files: File[]) => void;
  onReject?: (rejections: FileRejection[]) => void;
  /** 当前附加的文件数 —— 以徽标显示 */
  fileCount?: number;
  /** 在徽标旁显示移除按钮 */
  onRemove?: (id: string) => void;
  /** 用于“全部清除”交互的附加文件的 ID + 名称 */
  attachedFiles?: { id: string; name: string }[];
}

// 前端回退白名单 = 后端 extract.registry 的静态快照（upload-config 不可达时用）。
// 首选来自 GET /api/attachments/upload-config —— 加格式只需改后端注册表。
// 不包含 svg：svg 是 active content 载体，OWASP 不建议放行。
const FALLBACK_TYPES = [
  'image/png',
  'image/jpeg',
  'image/gif',
  'image/webp',
  'application/pdf',
  'application/msword',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  'text/plain',
  'text/markdown',
  'application/json',
];

// 文件扩展名兜底：部分系统 File.type 为空，靠后缀做即时校验。
const ALLOWED_EXTENSIONS = ['.doc', '.docx', '.txt', '.md', '.csv'];
const FALLBACK_MAX_SIZE = 10 * 1024 * 1024;

/**
 * 文件附加按钮。
 *
 * - 点击 → 原生文件对话框
 * - 页面上 Ctrl+V 粘贴 → 由 useMessageComposer/InputToolbar 拦截
 * - 有附加文件时显示计数徽标
 */
export default function FileAttach({ onAdd, onReject, fileCount = 0 }: Props) {
  const { t } = useTranslation();
  const inputRef = useRef<HTMLInputElement>(null);
  const [allowedTypes, setAllowedTypes] = useState<string[]>(FALLBACK_TYPES);
  const [maxSize, setMaxSize] = useState<number>(FALLBACK_MAX_SIZE);

  useEffect(() => {
    let cancelled = false;
    fetch('/api/attachments/upload-config')
      .then((r) => (r.ok ? r.json() : null))
      .then(
        (
          data: {
            allowed_content_types?: string[];
            max_file_size_mb?: number;
          } | null,
        ) => {
          if (cancelled || !data) return;
          if (data.allowed_content_types?.length)
            setAllowedTypes(data.allowed_content_types);
          if (typeof data.max_file_size_mb === 'number')
            setMaxSize(data.max_file_size_mb * 1024 * 1024);
        },
      )
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, []);

  const isAllowed = useCallback(
    (file: File): boolean => {
      if (allowedTypes.includes(file.type)) return true;
      const name = file.name.toLowerCase();
      return ALLOWED_EXTENSIONS.some((ext) => name.endsWith(ext));
    },
    [allowedTypes],
  );

  const handleClick = useCallback(() => inputRef.current?.click(), []);

  const handleFiles = useCallback(
    (files: File[]) => {
      if (files.length === 0) return;
      const accepted: File[] = [];
      const rejected: FileRejection[] = [];
      for (const f of files) {
        if (f.size > maxSize)
          rejected.push({ file: f, reason: 'size_exceeded' });
        else if (!isAllowed(f))
          rejected.push({ file: f, reason: 'type_denied' });
        else accepted.push(f);
      }
      if (accepted.length > 0) onAdd(accepted);
      if (rejected.length > 0) onReject?.(rejected);
    },
    [onAdd, onReject, isAllowed, maxSize],
  );

  const handleChange = useCallback(
    (e: React.ChangeEvent<HTMLInputElement>) => {
      if (e.target.files?.length) handleFiles(Array.from(e.target.files));
      e.target.value = '';
    },
    [handleFiles],
  );

  // 全局文件粘贴处理器（补充 InputToolbar 中 textarea 级别的粘贴）
useEffect(() => {
  const handler = (e: ClipboardEvent) => {
    if (!e.clipboardData?.files.length) return;
    const active = document.activeElement;
    // 仅当焦点不在其他文件/文本输入框时拦截
    if (active instanceof HTMLInputElement && active.type === 'file') return;
    if (active?.closest('[data-input-wrapper]')) return; // handled by InputToolbar
    // 全局粘贴即上传：焦点不在输入框内时由本组件接管文件粘贴
    // （原实现只做条件判断、无任何实际操作的死代码）。
    e.preventDefault();
    handleFiles(Array.from(e.clipboardData.files));
  };
  document.addEventListener('paste', handler);
  return () => document.removeEventListener('paste', handler);
}, [handleFiles]);

  const accept = [...allowedTypes, ...ALLOWED_EXTENSIONS].join(',');

  return (
    <>
      <UiInput
        ref={inputRef}
        type="file"
        className="hidden"
        multiple
        onChange={handleChange}
        accept={accept}
        aria-label={t('fileAttach.attach')}
      />
      <UiButton
        className="w-[30px] h-[30px] shrink-0 p-0 bg-transparent border-none rounded-lg text-[var(--color-text-muted)] cursor-pointer transition-colors duration-150 flex items-center justify-center hover:bg-[var(--color-surface-hover)] hover:text-[var(--color-text-primary)] relative"
        data-ai="composer.attach"
        onClick={handleClick}
        type="button"
        aria-label={
          fileCount > 0 ? `${fileCount} files attached` : t('fileAttach.attach')
        }
      >
        <Paperclip size={16} />
        {fileCount > 0 && (
          <span className="absolute -top-0.5 -right-1 min-w-[14px] h-[14px] px-1 rounded-[7px] bg-[var(--color-accent)] text-[var(--color-text-on-accent)] text-xs font-bold leading-[14px] text-center pointer-events-none">
            {fileCount}
          </span>
        )}
      </UiButton>
    </>
  );
}
