import { forwardRef, useCallback, useEffect, useImperativeHandle, useRef, useState } from 'react';
import type * as React from 'react';
import { ArrowRight, Square } from '@/components/icons/modules';
import { useTranslation } from 'react-i18next';
import type {
  AttachedFile,
  CommandOption,
  FileRejection,
  ModelOption,
} from '../../types/input';
import {
  deleteAttachment,
  uploadAttachment,
} from '@/data/attachments';
import AttachmentList from './AttachmentList';
import AttachmentPreviewModal from './AttachmentPreviewModal';
import CommandDropdown from './CommandDropdown';
import FileAttach from './FileAttach';
import EnhanceButton from './EnhanceButton';
import ModelSelector from './ModelSelector';
import SessionKBSelector from './SessionKBSelector';
import { useCommandPalette } from '../../hooks/useCommandPalette';
import { useMessageComposer } from '../../hooks/useMessageComposer';
import { useToast } from '../../utils/useToast';
import { useSettings } from '../../contexts/SettingsContext';
import { useChatStore } from '../../stores/chatStore';
import UiButton from '@/ui/button';
import UiTextarea from '@/ui/textarea';

export interface InputToolbarHandle {
  addFiles: (files: File[]) => void;
  /** 外部注入输入框内容（会话选中填充标题等场景） */
  setValue: (v: string) => void;
}

interface InputToolbarProps {
  onSend: (text: string, files: AttachedFile[]) => void;
  models: ModelOption[];
  selectedModel: string;
  onModelChange: (id: string) => void;
  onConfigureModels?: () => void;
  onExecuteCommand?: (commandId: string) => void;
  commands?: CommandOption[];
  placeholder?: string;
  maxLength?: number;
  /** 显示停止按钮而非发送按钮（中断流式输出） */
  isRunning?: boolean;
  /** 点击停止按钮时调用 */
  onStop?: () => void;
  /** 用于 KB 绑定的会话 ID */
  sessionId?: string | null;
  /** 绑定到当前会话的知识库 ID */
  knowledgeBaseIds?: string[];
  /** KB 选择变化时调用 */
  onKBChange?: (ids: string[]) => void;
}

const MAX_FILES = 5;

const InputToolbar = forwardRef<InputToolbarHandle, InputToolbarProps>(
  function InputToolbar(
    {
      onSend,
      models,
      selectedModel,
      onModelChange,
      onConfigureModels,
      onExecuteCommand,
      commands = [],
      placeholder,
      maxLength = 10000,
      isRunning = false,
      onStop,
      sessionId,
      knowledgeBaseIds = [],
      onKBChange,
    },
    ref,
  ) {
    const { t } = useTranslation();
    const { toast } = useToast();
    const [files, setFiles] = useState<AttachedFile[]>([]);
    const [previewFile, setPreviewFile] = useState<AttachedFile | null>(null);
    const { settings } = useSettings();
    const abortControllersRef = useRef<Map<string, AbortController>>(new Map());

    const composer = useMessageComposer({
      onSend: (text) => {
        // 提交中/生成中锁定发送入口（与 useHomeState.handleSend 的并发防护一致）：
        // 保留输入并提示，避免「回车被静默吞掉、输入框却被清空」。
        const status = useChatStore.getState().status;
        if (status === 'loading' || status === 'running') {
          toast(
            t(
              'home.generating',
              'Generating a response, please stop or wait for it to finish',
            ),
            'info',
          );
          return false;
        }
        // 附件未就绪（上传中/失败）时不发送——失败需移除，进行中需等待
        const pending = files.filter((f) => f.status !== 'done');
        if (pending.length > 0) {
          const allFailed = pending.every((f) => f.status === 'error');
          toast(
            allFailed
              ? t(
                  'home.uploadFailed',
                  'Some files failed to upload, remove and retry',
                )
              : t('home.uploading', 'Uploading files, please wait'),
            'error',
          );
          return false;
        }
        onSend(text, files);
        setFiles([]);
        return true;
      },
      maxLength,
      sendMode: settings.sendMode,
    });

    // ── 斜杠命令面板 ──

    // 清理未完成的上传 AbortController（组件卸载时取消所有进行中的请求）
    useEffect(() => {
      const controllers = abortControllersRef.current;
      return () => {
        controllers.forEach((ctrl) => ctrl.abort());
        controllers.clear();
      };
    }, []);

    const palette = useCommandPalette(commands);

    const handleCommandSelect = useCallback(
      (index: number) => {
        if (index < 0 || index >= palette.filtered.length) return;
        const cmd = palette.filtered[index];
        if (cmd.source === 'local' && onExecuteCommand) {
          palette.close();
          onExecuteCommand(cmd.id);
          return;
        }
        const replacement = palette.selectCommand(index, composer.value);
        if (replacement) composer.setValue(replacement);
      },
      [palette, composer, onExecuteCommand],
    );

    const handleKeyDown = useCallback(
      (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
        // 让命令面板优先拦截（打开时处理方向键、Enter、Escape）
        const handled = palette.handleKeyDown(e, composer.value);
        if (handled) {
          if (e.key === 'Enter' && !e.shiftKey && palette.open) {
            handleCommandSelect(palette.activeIndex);
          }
          return;
        }
        // 否则回落到输入框（Enter 发送等）
        composer.handleKeyDown(e);
      },
      [palette, composer, handleCommandSelect],
    );

    const handleChange = useCallback(
      (e: React.ChangeEvent<HTMLTextAreaElement>) => {
        composer.setValue(e.target.value);
        palette.updateFromValue(e.target.value);
      },
      [composer, palette],
    );

    // ── 文件处理 ──

    // 选中即传（行业模式）：文件上传与会话解耦（后端支持 pre-session 上传），
    // 选中立刻上传拿 attachment id，发送时消息只带 id。
    const addFiles = useCallback(
      (incoming: File[]) => {
        const now = Date.now();
        const all: AttachedFile[] = incoming.map((f, i) => ({
          id: `${now}-${i}-${Math.random().toString(36).slice(2, 6)}`,
          name: f.name,
          size: f.size,
          type: f.type,
          file: f,
          status: 'uploading',
          progress: 0,
        }));
        const room = MAX_FILES - files.length;
        if (room < all.length) {
          toast(t('home.maxFiles', { count: MAX_FILES }), 'info');
        }
        const toKeep = all.slice(0, Math.max(0, room));
        setFiles((prev) => [...prev, ...toKeep]);
        for (const m of toKeep) {
          if (!m.file) continue;
          const controller = new AbortController();
          abortControllersRef.current.set(m.id, controller);
          uploadAttachment(
            m.file,
            undefined,
            undefined,
            (pct) => {
              setFiles((prev) =>
                prev.map((x) =>
                  x.id === m.id ? { ...x, progress: pct } : x,
                ),
              );
            },
            controller.signal,
          )
            .then((att) => {
              abortControllersRef.current.delete(m.id);
              setFiles((prev) =>
                prev.map((x) =>
                  x.id === m.id
                    ? { ...x, status: 'done', attachmentId: att.id }
                    : x,
                ),
              );
            })
            .catch((err) => {
              abortControllersRef.current.delete(m.id);
              // 忽略 AbortError（组件卸载时取消的请求）
              if (err?.name === 'CanceledError' || err?.name === 'AbortError')
                return;
              setFiles((prev) =>
                prev.map((x) =>
                  x.id === m.id ? { ...x, status: 'error' } : x,
                ),
              );
            });
        }
      },
      [toast, t, files],
    );

    const removeFile = useCallback((id: string) => {
      // 取消进行中的上传请求
      const controller = abortControllersRef.current.get(id);
      if (controller) {
        controller.abort();
        abortControllersRef.current.delete(id);
      }
      setFiles((prev) => {
        const target = prev.find((f) => f.id === id);
        if (target?.attachmentId) {
          deleteAttachment(target.attachmentId).catch(() => {
            /* 孤立的服务端文件 —— 尽力清理 */
          });
        }
        return prev.filter((f) => f.id !== id);
      });
    }, []);

    useImperativeHandle(
      ref,
      () => ({
        addFiles,
        setValue: (v: string) => {
          composer.setValue(v);
          palette.updateFromValue(v);
        },
      }),
      [addFiles, composer, palette],
    );

    const handleReject = useCallback(
      (rejections: FileRejection[]) => {
        for (const r of rejections) {
          if (r.reason === 'size_exceeded') {
            toast(t('home.fileTooLarge', { name: r.file.name }), 'error');
          } else {
            toast(t('home.fileTypeDenied', { name: r.file.name }), 'error');
          }
        }
      },
      [toast, t],
    );

    const handlePaste = useCallback(
      (e: React.ClipboardEvent<HTMLTextAreaElement>) => {
        if (e.clipboardData.files.length > 0) {
          e.preventDefault();
          addFiles(Array.from(e.clipboardData.files));
        }
      },
      [addFiles],
    );

    return (
      <div
        className="da-input-enter box-border shrink-0 px-4 pb-[calc(1rem+env(safe-area-inset-bottom))] pt-3 max-w-[900px] mx-auto w-full md:px-6 md:pb-5 md:pt-4"
      >
        {files.length > 0 && (
          <div
            data-testid="attach-bar"
            className="mb-2 px-4 pt-3 pb-2 bg-[var(--color-surface-raised)] border border-[var(--color-border)] rounded-[var(--da-input-radius)]"
          >
            <AttachmentList
              files={files}
              onRemove={removeFile}
              onPreview={setPreviewFile}
            />
          </div>
        )}

        <div
          data-input-wrapper
          className="relative bg-[var(--color-surface-raised)] border-none rounded-[var(--da-input-radius)] transition-shadow duration-200 shadow-none focus-within:shadow-[0 0 0 2px var(--color-accent)]"
        >
          {palette.open && (
            <CommandDropdown
              commands={palette.filtered}
              activeIndex={palette.activeIndex}
              onSelect={handleCommandSelect}
              onHover={palette.setActiveIndex}
              onClose={palette.close}
            />
          )}

          <UiTextarea
            className="w-full bg-transparent border-none px-5 py-5 md:px-6 min-h-[calc(var(--da-input-height)+40px)] max-h-[200px] resize-none text-base md:text-lg font-normal text-[var(--color-text-primary)] leading-[1.5] box-border placeholder:text-[var(--color-text-subtle)] placeholder:font-normal"
            style={{ outline: 'none' }}
            placeholder={placeholder ?? t('home.placeholder')}
            value={composer.value}
            maxLength={maxLength}
            aria-label={placeholder ?? t('home.placeholder')}
            onChange={handleChange}
            onKeyDown={handleKeyDown}
            onPaste={handlePaste}
            data-ai="composer.textarea"
          />

          <div className="flex items-center justify-between gap-1 py-2 px-2 sm:px-4 sm:py-3 bg-[var(--color-surface-raised)] border-t-0 min-h-[var(--da-toolbar-height)] rounded-b-[var(--da-input-radius)]">
            <div
              className="flex items-center gap-1.5 sm:gap-2 min-w-0 shrink"
              data-toolbar-group="left"
            >
              <SessionKBSelector
                sessionId={sessionId ?? null}
                knowledgeBaseIds={knowledgeBaseIds}
                onChange={onKBChange ?? (() => {})}
              />
              <ModelSelector
                models={models}
                selectedModel={selectedModel}
                onChange={onModelChange}
                onConfigure={onConfigureModels}
              />
            </div>

            <div
              className="flex shrink-0 items-center gap-1.5 sm:gap-2"
              data-toolbar-group="right"
            >
              <FileAttach
                onAdd={addFiles}
                onReject={handleReject}
                fileCount={files.length}
              />
              <EnhanceButton
                value={composer.value}
                model={selectedModel}
                onApply={(v) => {
                  composer.setValue(v);
                  palette.updateFromValue(v);
                }}
              />
              {isRunning ? (
                <UiButton
                  onClick={onStop}
                  className="flex items-center justify-center gap-2 px-3 sm:px-4 md:px-6 py-2 rounded-xl border-none text-sm sm:text-base font-semibold cursor-pointer transition-all duration-150 min-h-10 bg-red-500/20 text-[var(--color-danger)] shadow-sm hover:bg-red-500/30 hover:-translate-y-px hover:shadow-md active:translate-y-0 active:shadow-sm"
                  aria-label={t('home.stop')}
                  data-ai="composer.stop"
                >
                  <Square size={14} fill="currentColor" />
                  <span className="hidden sm:inline">{t('home.stop')}</span>
                </UiButton>
              ) : (
                <UiButton
                  onClick={composer.submit}
                  disabled={!composer.hasContent}
                  className={`flex items-center justify-center gap-2 px-3 sm:px-4 md:px-6 py-2 rounded-xl border-none text-sm sm:text-base font-semibold cursor-pointer transition-all duration-150 min-h-10 ${
                    composer.hasContent
                      ? 'bg-[var(--color-accent)] text-[var(--color-text-on-accent)] shadow-sm hover:brightness-115 hover:-translate-y-px hover:shadow-md active:translate-y-0 active:shadow-sm'
                      : 'bg-[var(--color-surface-hover)] text-[var(--color-text-muted)] cursor-not-allowed opacity-70'
                  }`}
                  aria-label={t('home.send')}
                  data-ai="composer.send"
                >
                  <ArrowRight size={14} />
                  <span className="hidden md:inline">{t('home.send')}</span>
                </UiButton>
              )}
            </div>
          </div>
        </div>
        {previewFile && (
          <AttachmentPreviewModal
            file={previewFile}
            onClose={() => setPreviewFile(null)}
          />
        )}
      </div>
    );
  },
);

export default InputToolbar;
