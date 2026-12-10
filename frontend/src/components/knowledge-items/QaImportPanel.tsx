import { useState } from 'react';
import { useMutation } from '@tanstack/react-query';
import { AppInput, AppTextArea } from '@/components/common/app_input';
import { Plus, Trash2 } from '@/components/icons/modules';
import { useTranslation } from 'react-i18next';
import { addQaChunks, type QAPair } from '@/data/knowledge_items';
import UiButton from '@/ui/button';

interface QaImportPanelProps {
  knowledgeItemId: string;
  onDone: () => void;
}

interface Row {
  key: number;
  question: string;
  answer: string;
}

let rowSeq = 0;

/** 批量精选问答导入器 —— 每个问答对生成一个向量分块。 */
export default function QaImportPanel({ knowledgeItemId, onDone }: QaImportPanelProps) {
  const { t } = useTranslation();
  const [rows, setRows] = useState<Row[]>([
    { key: 0, question: '', answer: '' },
  ]);
  const [error, setError] = useState<string | null>(null);

  const validRows: QAPair[] = rows
    .map(({ question, answer }) => ({
      question: question.trim(),
      answer: answer.trim(),
    }))
    .filter((p) => p.question && p.answer);

  const importMutation = useMutation({
    mutationFn: () => addQaChunks(knowledgeItemId, validRows),
    onSuccess: () => onDone(),
    onError: () => setError(t('knowledgeItems.chunks.qa.importFailed')),
  });

  const update = (key: number, patch: Partial<Row>) =>
    setRows((rs) => rs.map((r) => (r.key === key ? { ...r, ...patch } : r)));

  return (
    <div className="flex flex-col gap-3">
      <p className="text-xs text-[var(--color-text-muted)] m-0">
        {t('knowledgeItems.chunks.qa.hint')}
      </p>

      {rows.map((row) => (
        <div
          key={row.key}
          className="flex flex-col gap-1.5 rounded-lg border border-[var(--color-border)] p-3"
          data-testid={`qa-row-${row.key}`}
        >
          <div className="flex items-center gap-2">
            <span className="text-xs font-mono text-[var(--color-text-tertiary)]">
              Q
            </span>
            <AppInput
              value={row.question}
              onChange={(e) => update(row.key, { question: e.target.value })}
              placeholder={t('knowledgeItems.chunks.qa.questionPlaceholder')}
              maxLength={500}
            />
            <UiButton
              type="button"
              aria-label={t('knowledgeItems.chunks.qa.removeRow')}
              disabled={rows.length === 1}
              onClick={() =>
                setRows((rs) => rs.filter((r) => r.key !== row.key))
              }
              className="bg-transparent border-none cursor-pointer p-1 rounded text-[var(--color-text-muted)] hover:text-[var(--color-danger)] disabled:opacity-40"
            >
              <Trash2 size={13} />
            </UiButton>
          </div>
          <AppTextArea
            value={row.answer}
            onChange={(e) => update(row.key, { answer: e.target.value })}
            placeholder={t('knowledgeItems.chunks.qa.answerPlaceholder')}
            maxLength={4000}
            rows={2}
          />
        </div>
      ))}

      <div className="flex items-center justify-between">
        <UiButton
          type="button"
          disabled={rows.length >= 50}
          onClick={() =>
            setRows((rs) => [
              ...rs,
              { key: ++rowSeq, question: '', answer: '' },
            ])
          }
          className="inline-flex items-center gap-1 px-2.5 py-1 text-xs rounded-md border border-[var(--color-border)] bg-transparent text-[var(--color-text-secondary)] cursor-pointer disabled:opacity-50"
        >
          <Plus size={12} />
          {t('knowledgeItems.chunks.qa.addRow')}
        </UiButton>
        <UiButton
          type="button"
          disabled={validRows.length === 0 || importMutation.isPending}
          onClick={() => importMutation.mutate()}
          className="px-3 py-1.5 text-xs rounded-md border-none bg-[var(--color-accent)] text-white cursor-pointer disabled:opacity-50"
        >
          {importMutation.isPending
            ? t('knowledgeItems.chunks.qa.importing')
            : t('knowledgeItems.chunks.qa.import', { count: validRows.length })}
        </UiButton>
      </div>

      {error && (
        <p className="text-xs text-[var(--color-danger)] m-0">{error}</p>
      )}
    </div>
  );
}
