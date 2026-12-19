import { useState, type FormEvent } from 'react';
import { useMutation } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { importUrl, indexKnowledgeItem } from '@/data/knowledge_items';
import UiButton from '@/ui/button';
import UiInput from '@/ui/input';
import { useToast } from '../../utils/useToast';

interface UrlImportPanelProps {
  kbId: string;
  onFinished: () => void;
}

function errorText(err: unknown, fallback: string): string {
  const anyErr = err as {
    response?: { data?: { detail?: string | { message?: string } } };
    message?: string;
  };
  const detail = anyErr?.response?.data?.detail;
  if (typeof detail === 'string' && detail) return detail;
  const nested = (detail as { message?: string } | undefined)?.message;
  if (typeof nested === 'string' && nested) return nested;
  return anyErr?.message || fallback;
}

/**
 * 知识库导入页的 URL 来源面板。
 *
 * 与本地文件向导并列，固定在当前知识库下导入并自动启动文档索引；
 * 原先散落在列表页下拉菜单里的 URL 弹窗统一收口到这里。
 */
export default function UrlImportPanel({ kbId, onFinished }: UrlImportPanelProps) {
  const { t } = useTranslation();
  const { toast } = useToast();
  const [urlValue, setUrlValue] = useState('');
  const [nameValue, setNameValue] = useState('');

  const mutation = useMutation({
    mutationFn: async () => {
      const trimmed = urlValue.trim();
      let parsed: URL;
      try {
        parsed = new URL(trimmed);
      } catch {
        throw new Error(
          t('knowledgeItems.urlImport.invalidUrl', {
            defaultValue: '请输入合法的 http/https 链接',
          }),
        );
      }
      if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
        throw new Error(
          t('knowledgeItems.urlImport.invalidUrl', {
            defaultValue: '请输入合法的 http/https 链接',
          }),
        );
      }
      return importUrl(trimmed, nameValue.trim() || undefined, kbId);
    },
    onSuccess: async (created) => {
      if (created.knowledgeBaseId !== kbId) {
        toast(t('toast.error'), 'error');
        return;
      }
      let indexFailed = false;
      if (created.knowledgeItemType === 'document') {
        try {
          await indexKnowledgeItem(created.id);
        } catch {
          indexFailed = true;
        }
      }
      toast(
        indexFailed
          ? t('knowledgeItems.upload.indexFailed', {
              defaultValue: '索引未能启动，可在列表中重试。',
            })
          : t('knowledgeItems.upload.success', { defaultValue: '上传成功' }),
        indexFailed ? 'error' : 'success',
      );
      setUrlValue('');
      setNameValue('');
      onFinished();
    },
    onError: (err: unknown) => {
      toast(
        errorText(
          err,
          t('knowledgeItems.urlImport.failed', {
            defaultValue: '导入失败，请检查链接是否可访问',
          }),
        ),
        'error',
      );
    },
  });

  const handleSubmit = (event: FormEvent) => {
    event.preventDefault();
    if (!urlValue.trim() || mutation.isPending) return;
    mutation.mutate();
  };

  return (
    <form
      className="min-h-0 flex-1 overflow-y-auto px-4 py-3"
      data-testid="url-import-panel"
      onSubmit={handleSubmit}
    >
      <div className="rounded-xl border border-[var(--color-border-subtle)] bg-[var(--color-surface)] p-6">
        <div className="mx-auto flex w-full max-w-2xl flex-col gap-4">
          <p className="m-0 text-xs text-[var(--color-text-muted)]">
            {t('knowledgeItems.importPage.urlHint', {
              defaultValue: '输入可公开访问的文档链接，导入后会保存到当前知识库并开始建立索引。',
            })}
          </p>
          <div className="flex flex-col gap-1.5">
            <label
              className="text-sm font-medium text-[var(--color-text-primary)]"
              htmlFor="kb-url-import-input"
            >
              {t('knowledgeItems.urlImport.urlLabel', {
                defaultValue: '文档 URL',
              })}
            </label>
            <UiInput
              id="kb-url-import-input"
              type="url"
              className="w-full rounded-md border border-[var(--color-border)] bg-[var(--color-surface)] px-3 py-2 text-sm text-[var(--color-text-primary)] outline-none focus:border-[var(--color-accent)]"
              placeholder="https://example.com/document.pdf"
              value={urlValue}
              onChange={(event) => setUrlValue(event.target.value)}
              data-testid="url-import-url-input"
            />
          </div>
          <div className="flex flex-col gap-1.5">
            <label
              className="text-sm font-medium text-[var(--color-text-primary)]"
              htmlFor="kb-url-import-name"
            >
              {t('knowledgeItems.urlImport.nameLabel', {
                defaultValue: '名称（可选）',
              })}
            </label>
            <UiInput
              id="kb-url-import-name"
              type="text"
              className="w-full rounded-md border border-[var(--color-border)] bg-[var(--color-surface)] px-3 py-2 text-sm text-[var(--color-text-primary)] outline-none focus:border-[var(--color-accent)]"
              placeholder={t('knowledgeItems.urlImport.namePlaceholder', {
                defaultValue: '自动从 URL 推断',
              })}
              value={nameValue}
              onChange={(event) => setNameValue(event.target.value)}
              data-testid="url-import-name-input"
            />
          </div>
          <div className="flex justify-end">
            <UiButton
              type="submit"
              variant="primary"
              disabled={!urlValue.trim() || mutation.isPending}
              loading={mutation.isPending}
              data-testid="url-import-submit"
            >
              {mutation.isPending
                ? t('knowledgeItems.urlImport.importing', {
                    defaultValue: '导入中…',
                  })
                : t('knowledgeItems.urlImport.submit', {
                    defaultValue: '导入',
                  })}
            </UiButton>
          </div>
        </div>
      </div>
    </form>
  );
}
