import { useEffect, useState } from 'react';
import { useMutation } from '@tanstack/react-query';
import { AppInput } from '@/components/common/app_input';
import { Plus, Trash2 } from '@/components/icons/modules';
import { useTranslation } from 'react-i18next';
import MobileModal from '../shared/MobileModal';
import type { KnowledgeItemChunk } from '../../api/client/knowledgeItems';
import {
  addKnowledgeItemChunk,
  addQaChunks,
  updateKnowledgeItemChunk,
} from '@/data/knowledge_items';
import UiButton from '@/ui/button';
import UiTextarea from '@/ui/textarea';
import { useToast } from '../../utils/useToast';

type Tab = 'normal' | 'qa';

interface InsertIndexModalProps {
  open: boolean;
  onClose: () => void;
  itemId: string;
  itemName: string;
  /** edit 时传入已有分块；insert 时不传。 */
  chunk?: KnowledgeItemChunk | null;
  /** 保存成功后回调（刷新分块列表）。 */
  onDone?: () => void;
}

interface IndexRow {
  key: number;
  text: string;
}

let seq = 0;
const nextKey = () => ++seq;

function errorText(err: unknown, fallback: string): string {
  const message = (err as { message?: string } | null)?.message;
  return message || fallback;
}

class PartialInsertError extends Error {
  constructor(
    public readonly inserted: number,
    message: string,
  ) {
    super(message);
    this.name = 'PartialInsertError';
  }
}

/**
 * 索引插入/编辑弹窗 —— 与产品截图一致的「终端式」双栏交互。
 *
 * - 常规模式：左侧内容文本 + 右侧「数据索引」列表；每条索引单独生成一个分块。
 * - QA 模式：问题 + 答案 + 自定义索引；提交为一对 QA 分块。
 * - 编辑已有分块（chunk 传入）：复用常规模式，调用 update 接口就地改写并重新嵌入。
 *
 * 所有写入都走 KB 绑定模型，遵守 rag_guard 约束（条目必须绑定 KB）。
 */
export default function InsertIndexModal({
  open,
  onClose,
  itemId,
  itemName,
  chunk,
  onDone,
}: InsertIndexModalProps) {
  const { t } = useTranslation();
  const { toast } = useToast();
  const isEdit = Boolean(chunk);
  const [tab, setTab] = useState<Tab>('normal');
  const [content, setContent] = useState('');
  const [indexes, setIndexes] = useState<IndexRow[]>([]);
  const [question, setQuestion] = useState('');
  const [answer, setAnswer] = useState('');
  const [customIndex, setCustomIndex] = useState('');

  // 打开时：编辑模式载入已有分块；插入模式重置为空。
  useEffect(() => {
    if (!open) return;
    if (chunk) {
      setTab('normal');
      setContent(chunk.text ?? '');
      setIndexes([]);
      setQuestion('');
      setAnswer('');
      setCustomIndex('');
    } else {
      setTab('normal');
      setContent('');
      setIndexes([{ key: nextKey(), text: '' }]);
      setQuestion('');
      setAnswer('');
      setCustomIndex('');
    }
  }, [open, chunk]);

  const finish = (msg: string) => {
    toast(msg, 'success');
    onDone?.();
    onClose();
  };

  const fallbackError = t('toast.error', { defaultValue: '操作失败' });

  const editMutation = useMutation({
    mutationFn: () => updateKnowledgeItemChunk(itemId, chunk!.id!, content.trim()),
    onSuccess: () => finish(t('knowledgeItems.detail.saved')),
    onError: (err) => toast(errorText(err, fallbackError), 'error'),
  });

  // 每条数据索引单独生成一个分块（含左侧内容作为首块）。
  const insertMutation = useMutation({
    mutationFn: async () => {
      const texts = [content.trim(), ...indexes.map((r) => r.text.trim())].filter(Boolean);
      let inserted = 0;
      for (const text of texts) {
        try {
          await addKnowledgeItemChunk(itemId, text);
          inserted += 1;
        } catch (err) {
          throw new PartialInsertError(
            inserted,
            errorText(err, fallbackError),
          );
        }
      }
      return texts.length;
    },
    onSuccess: (n) => finish(t('knowledgeItems.detail.inserted', { count: n })),
    onError: (err) => {
      if (err instanceof PartialInsertError && err.inserted > 0) {
        toast(
          t('knowledgeItems.detail.partialInsert', {
            inserted: err.inserted,
            message: err.message,
            defaultValue: '已插入 {{inserted}} 条，其余插入失败：{{message}}',
          }),
          'error',
        );
        onDone?.();
        return;
      }
      toast(errorText(err, fallbackError), 'error');
    },
  });

  const qaMutation = useMutation({
    mutationFn: async () => {
      const pairs = [
        {
          question: question.trim(),
          answer: [answer.trim(), customIndex.trim()].filter(Boolean).join('\n'),
        },
      ];
      await addQaChunks(itemId, pairs);
      return 1;
    },
    onSuccess: (n) => finish(t('knowledgeItems.detail.inserted', { count: n })),
    onError: (err) => toast(errorText(err, fallbackError), 'error'),
  });

  const pending = editMutation.isPending || insertMutation.isPending || qaMutation.isPending;

  const submit = () => {
    if (isEdit) {
      if (content.trim()) editMutation.mutate();
      return;
    }
    if (tab === 'normal') insertMutation.mutate();
    else if (question.trim() && answer.trim()) qaMutation.mutate();
  };

  const canSubmit = isEdit
    ? Boolean(content.trim()) && !pending
    : tab === 'normal'
      ? Boolean(content.trim() || indexes.some((r) => r.text.trim())) && !pending
      : Boolean(question.trim() && answer.trim()) && !pending;

  return (
    <MobileModal
      open={open}
      onClose={onClose}
      mode="fullscreen"
      title={isEdit ? t('knowledgeItems.detail.editChunk') : `${itemName}`}
      width={900}
      footer={
        <UiButton
          className="inline-flex items-center justify-center gap-2 px-3 py-2 rounded-md text-sm font-medium cursor-pointer border-none transition-colors duration-150 bg-[var(--color-surface-raised)] text-[var(--color-text-secondary)] hover:bg-[var(--color-surface-hover)]"
          onClick={onClose}
        >
          {t('common.close')}
        </UiButton>
      }
    >
      {!isEdit && (
        <div className="flex gap-4 border-b border-[var(--color-border)] mb-4">
          {(['normal', 'qa'] as Tab[]).map((k) => (
            <UiButton
              key={k}
              type="button"
              onClick={() => setTab(k)}
              className={`bg-transparent border-none border-b-2 cursor-pointer px-1 pb-2 text-sm ${
                tab === k
                  ? 'border-[var(--color-accent)] text-[var(--color-accent)]'
                  : 'border-transparent text-[var(--color-text-muted)]'
              }`}
            >
              {k === 'normal'
                ? t('knowledgeItems.detail.normalMode')
                : t('knowledgeItems.detail.qaMode')}
            </UiButton>
          ))}
        </div>
      )}

      {isEdit || tab === 'normal' ? (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <div className="flex flex-col gap-1.5">
            <label className="text-xs font-medium text-[var(--color-text-secondary)]">
              {isEdit ? t('knowledgeItems.detail.chunkContent') : t('knowledgeItems.detail.content')}
            </label>
            <UiTextarea
              value={content}
              onChange={(e) => setContent(e.target.value)}
              rows={14}
              placeholder={t('knowledgeItems.detail.contentPlaceholder')}
              className="w-full px-2.5 py-2 rounded-md text-sm bg-[var(--color-surface)] border border-[var(--color-border)] text-[var(--color-text-primary)] outline-none focus:border-[var(--color-accent)] resize-y leading-[1.6]"
            />
          </div>
          {!isEdit && (
            <div className="flex flex-col gap-1.5">
              <div className="flex items-center justify-between">
                <label className="text-xs font-medium text-[var(--color-text-secondary)]">
                  {t('knowledgeItems.detail.dataIndex', { count: indexes.length })}
                </label>
                <UiButton
                  type="button"
                  onClick={() => setIndexes((rows) => [...rows, { key: nextKey(), text: '' }])}
                  className="inline-flex items-center gap-1 px-2 py-1 text-xs rounded-md border border-[var(--color-border)] bg-transparent text-[var(--color-text-secondary)] cursor-pointer"
                >
                  <Plus size={12} />
                  {t('knowledgeItems.detail.addIndex')}
                </UiButton>
              </div>
              <div className="flex flex-col gap-2 max-h-[320px] overflow-y-auto pr-1">
                {indexes.map((row) => (
                  <div
                    key={row.key}
                    className="flex items-start gap-1.5 rounded-lg border border-[var(--color-border)] p-2"
                  >
                    <UiTextarea
                      value={row.text}
                      onChange={(e) =>
                        setIndexes((rows) =>
                          rows.map((r) => (r.key === row.key ? { ...r, text: e.target.value } : r)),
                        )
                      }
                      rows={4}
                      placeholder={t('knowledgeItems.detail.indexPlaceholder')}
                      className="flex-1 px-2 py-1.5 rounded-md text-sm bg-[var(--color-surface)] border border-[var(--color-border)] text-[var(--color-text-primary)] outline-none focus:border-[var(--color-accent)] resize-y leading-[1.6]"
                    />
                    <UiButton
                      type="button"
                      aria-label={t('knowledgeItems.chunks.qa.removeRow')}
                      disabled={indexes.length === 1}
                      onClick={() => setIndexes((rows) => rows.filter((r) => r.key !== row.key))}
                      className="bg-transparent border-none cursor-pointer p-1 rounded text-[var(--color-text-muted)] hover:text-[var(--color-danger)] disabled:opacity-40"
                    >
                      <Trash2 size={13} />
                    </UiButton>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <div className="flex flex-col gap-3">
            <div className="flex flex-col gap-1.5">
              <label className="text-xs font-medium text-[var(--color-text-secondary)]">
                {t('knowledgeItems.chunks.qa.questionPlaceholder').replace('，如：支持哪些部署方式？', '') || '问题'}
              </label>
              <AppInput
                value={question}
                onChange={(e) => setQuestion(e.target.value)}
                placeholder={t('knowledgeItems.chunks.qa.questionPlaceholder')}
                maxLength={500}
              />
            </div>
            <div className="flex flex-col gap-1.5">
              <label className="text-xs font-medium text-[var(--color-text-secondary)]">答案</label>
              <UiTextarea
                value={answer}
                onChange={(e) => setAnswer(e.target.value)}
                rows={8}
                placeholder={t('knowledgeItems.chunks.qa.answerPlaceholder')}
                className="w-full px-2.5 py-2 rounded-md text-sm bg-[var(--color-surface)] border border-[var(--color-border)] text-[var(--color-text-primary)] outline-none focus:border-[var(--color-accent)] resize-y leading-[1.6]"
              />
            </div>
          </div>
          <div className="flex flex-col gap-1.5">
            <label className="text-xs font-medium text-[var(--color-text-secondary)]">
              {t('knowledgeItems.detail.customIndex')}
            </label>
            <UiTextarea
              value={customIndex}
              onChange={(e) => setCustomIndex(e.target.value)}
              rows={10}
              placeholder={t('knowledgeItems.detail.indexPlaceholder')}
              className="w-full px-2.5 py-2 rounded-md text-sm bg-[var(--color-surface)] border border-[var(--color-border)] text-[var(--color-text-primary)] outline-none focus:border-[var(--color-accent)] resize-y leading-[1.6]"
            />
          </div>
        </div>
      )}

      <div className="flex justify-center pt-5">
        <UiButton
          type="button"
          disabled={!canSubmit}
          onClick={submit}
          className="inline-flex items-center gap-2 px-6 py-2 text-sm rounded-md border-none bg-[var(--color-accent)] text-white cursor-pointer disabled:opacity-50"
        >
          {pending ? t('knowledgeItems.detail.saving') : t('knowledgeItems.detail.updateIndex')}
          <span aria-hidden>›</span>
        </UiButton>
      </div>
    </MobileModal>
  );
}
