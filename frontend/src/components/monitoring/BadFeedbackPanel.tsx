import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Link, useSearchParams } from 'react-router-dom';
import { CheckCheck, MessageSquareWarning, X } from '@/components/icons/modules';
import { useTranslation } from 'react-i18next';
import {
  fetchBadFeedback,
  reviewBadFeedback,
} from '@/data/monitoring';
import type {
  BadFeedbackItem,
  FeedbackSource,
  ReviewRootCause,
  ReviewStatus,
  TimeRangeQuery,
} from '../../types/monitoring';
import EmptyState from '../shared/EmptyState';
import { useToast } from '../../utils/useToast';
import UiButton from '@/ui/button';
import UiInput from '@/ui/input';
import UiSelect from '@/ui/select';

const CAUSES: Array<{ value: ReviewRootCause; key: string }> = [
  { value: 'retrieval_miss', key: 'causeRetrievalMiss' },
  { value: 'wrong_answer', key: 'causeWrongAnswer' },
  { value: 'bad_format', key: 'causeBadFormat' },
  { value: 'other', key: 'causeOther' },
];

const STATUS_FILTERS: Array<{ value: ReviewStatus | 'all'; key: string }> = [
  { value: 'pending', key: 'statusPending' },
  { value: 'resolved', key: 'statusResolved' },
  { value: 'dismissed', key: 'statusDismissed' },
  { value: 'all', key: 'filterAll' },
];

function causeLabel(cause: ReviewRootCause): string {
  const item = CAUSES.find((c) => c.value === cause);
  return item ? item.key : 'causeOther';
}

function sourceKey(itemId: string, index: number): string {
  return `${itemId}:${index}`;
}

function similarityText(src: FeedbackSource): string {
  return typeof src.similarity === 'number'
    ? `${Math.round(src.similarity * 100)}%`
    : '';
}

/** 评价时刻的来源快照：展开正文，并提供条目当前归属的知识库入口。 */
function FeedbackSourceBlock({
  item,
  openSource,
  onToggleSource,
}: {
  item: BadFeedbackItem;
  openSource: string | null;
  onToggleSource: (key: string) => void;
}) {
  const { t } = useTranslation();
  const sources = item.sources ?? [];
  const relatedKbs = item.related_knowledge_bases ?? [];
  if (sources.length === 0 && relatedKbs.length === 0) return null;

  return (
    <div className="mb-2 flex flex-col gap-1">
      {sources.length > 0 ? (
        <div className="flex flex-wrap items-center gap-1">
          <span className="font-mono text-[9px] text-[var(--color-text-muted)]">
            {t('monitoring.review.sourcesLabel', {
              defaultValue: '引用来源',
            })}
          </span>
          {sources.slice(0, 4).map((src, index) => {
            const key = sourceKey(item.feedback_id, index);
            const label =
              src.knowledge_item_name ||
              src.knowledge_item_id ||
              t('monitoring.review.unknownSource', {
                defaultValue: '未知条目',
              });
            return (
              <UiButton
                key={key}
                type="button"
                onClick={() => onToggleSource(key)}
                className="rounded border border-[var(--color-border)] bg-transparent px-1.5 py-0.5 text-[9px] text-[var(--color-text-secondary)] hover:text-[var(--color-text-primary)]"
                data-testid={`review-source-${item.feedback_id}-${index}`}
              >
                {label}
                {similarityText(src) ? ` · ${similarityText(src)}` : ''}
              </UiButton>
            );
          })}
          {sources.length > 4 ? (
            <span className="text-[9px] text-[var(--color-text-muted)]">
              +{sources.length - 4}
            </span>
          ) : null}
        </div>
      ) : null}
      {sources.map((src, index) =>
        openSource === sourceKey(item.feedback_id, index) && src.text ? (
          <pre
            key={`text-${index}`}
            className="m-0 max-h-32 overflow-y-auto whitespace-pre-wrap rounded bg-[var(--color-surface)] p-2 font-mono text-[10px] leading-relaxed text-[var(--color-text-secondary)]"
          >
            {src.text}
          </pre>
        ) : null,
      )}
      {relatedKbs.length > 0 ? (
        <div className="flex flex-wrap items-center gap-1">
          {relatedKbs.map((kb) => (
            <Link
              key={kb.id}
              to={`/knowledge-bases/${kb.id}`}
              className="rounded border border-[var(--color-border)] bg-[var(--color-surface)] px-1.5 py-0.5 text-[9px] text-[var(--color-accent)] no-underline hover:underline"
            >
              {t('monitoring.review.relatedKb', {
                defaultValue: '知识库',
              })}
              ：{kb.name} →
            </Link>
          ))}
        </div>
      ) : null}
    </div>
  );
}

/** 行内根因选择与流转按钮。 */
function ReviewActionBar({
  item,
  draft,
  dismissed,
  onDraft,
  onResolve,
  onDismiss,
}: {
  item: BadFeedbackItem;
  draft: ReviewRootCause | undefined;
  dismissed: boolean;
  onDraft: (id: string, cause: ReviewRootCause) => void;
  onResolve: (item: BadFeedbackItem) => void;
  onDismiss: (item: BadFeedbackItem) => void;
}) {
  const { t } = useTranslation();
  const status = item.review?.status ?? 'pending';
  const resolved = status === 'resolved';

  return (
    <div className="flex flex-wrap items-center gap-1.5">
      <UiSelect
        value={draft ?? item.review?.root_cause ?? ''}
        onChange={(e) =>
          onDraft(item.feedback_id, e.target.value as ReviewRootCause)
        }
        disabled={dismissed}
        aria-label={t('monitoring.review.selectCause')}
        className="h-7 px-1.5 rounded-md border border-[var(--color-border)] bg-transparent text-[11px] text-[var(--color-text-secondary)] cursor-pointer disabled:opacity-50"
      >
        <option value="" disabled>
          {t('monitoring.review.selectCause')}
        </option>
        {CAUSES.map((c) => (
          <option key={c.value} value={c.value}>
            {t(`monitoring.review.${c.key}`)}
          </option>
        ))}
      </UiSelect>
      {!dismissed && (
        <>
          <UiButton
            type="button"
            onClick={() => onResolve(item)}
            className="inline-flex items-center gap-1 h-7 px-2 rounded-md border border-[var(--color-border)] bg-transparent text-[11px] text-[var(--color-success)] cursor-pointer hover:bg-[var(--color-surface-hover)]"
          >
            <CheckCheck size={11} />
            {t('monitoring.review.resolve')}
          </UiButton>
          <UiButton
            type="button"
            onClick={() => onDismiss(item)}
            className="inline-flex items-center gap-1 h-7 px-2 rounded-md border-none bg-transparent text-[11px] text-[var(--color-text-muted)] cursor-pointer hover:text-[var(--color-text-secondary)]"
          >
            <X size={11} />
            {t('monitoring.review.dismiss')}
          </UiButton>
        </>
      )}
      {status !== 'pending' && (
        <span
          className={`ml-auto font-mono text-[10px] ${
            resolved
              ? 'text-[var(--color-success)]'
              : 'text-[var(--color-text-muted)]'
          }`}
        >
          {t(
            `monitoring.review.${
              resolved ? 'statusResolved' : 'statusDismissed'
            }`,
          )}
        </span>
      )}
    </div>
  );
}

function BadFeedbackRow({
  item,
  draft,
  noteValue,
  openSource,
  causeFilter,
  onToggleSource,
  onDraft,
  onNote,
  onResolve,
  onDismiss,
}: {
  item: BadFeedbackItem;
  draft: ReviewRootCause | undefined;
  noteValue: string;
  openSource: string | null;
  causeFilter: ReviewRootCause | '';
  onToggleSource: (key: string) => void;
  onDraft: (id: string, cause: ReviewRootCause) => void;
  onNote: (id: string, note: string) => void;
  onResolve: (item: BadFeedbackItem) => void;
  onDismiss: (item: BadFeedbackItem) => void;
}) {
  const { t } = useTranslation();
  const status = item.review?.status ?? 'pending';
  const dismissed = status === 'dismissed';

  return (
    <li
      className={`rounded-lg border border-[var(--color-border)] bg-[var(--color-surface-elevated)] px-3 py-2.5 ${
        dismissed ? 'opacity-50' : ''
      }`}
      data-testid={`review-item-${item.feedback_id}`}
    >
      <div className="flex items-start justify-between gap-3 mb-1.5">
        <span className="text-xs text-[var(--color-text-secondary)] line-clamp-1">
          {item.query || '—'}
        </span>
        <span className="shrink-0 font-mono text-[10px] text-[var(--color-text-muted)]">
          {item.created_at
            ? new Date(item.created_at).toLocaleDateString('zh-CN')
            : ''}
        </span>
      </div>
      {item.answer && (
        <p className="m-0 mb-2 text-[11px] leading-relaxed text-[var(--color-text-muted)] line-clamp-2">
          {item.answer}
        </p>
      )}

      <FeedbackSourceBlock
        item={item}
        openSource={openSource}
        onToggleSource={onToggleSource}
      />

      {item.review?.note ? (
        <p
          className="m-0 mb-2 rounded bg-[var(--color-surface)] px-2 py-1 text-[10px] leading-relaxed text-[var(--color-text-muted)]"
          data-testid={`review-note-${item.feedback_id}`}
        >
          {t('monitoring.review.noteLabel', {
            defaultValue: '复核备注',
          })}
          ：{item.review.note}
          {item.review.updated_at
            ? ` · ${new Date(item.review.updated_at).toLocaleString('zh-CN', {
                month: '2-digit',
                day: '2-digit',
                hour: '2-digit',
                minute: '2-digit',
              })}`
            : ''}
        </p>
      ) : null}

      <ReviewActionBar
        item={item}
        draft={draft}
        dismissed={dismissed}
        onDraft={onDraft}
        onResolve={onResolve}
        onDismiss={onDismiss}
      />
      <UiInput
        value={noteValue}
        maxLength={500}
        disabled={dismissed}
        placeholder={t('monitoring.review.notePlaceholder', {
          defaultValue: '复核备注（可选，最多 500 字）',
        })}
        aria-label={t('monitoring.review.noteLabel', {
          defaultValue: '复核备注',
        })}
        onChange={(event) => onNote(item.feedback_id, event.target.value)}
        className="mt-1.5 h-7 w-full rounded-md border border-[var(--color-border)] bg-transparent px-2 text-[11px] text-[var(--color-text-secondary)]"
        data-testid={`review-note-input-${item.feedback_id}`}
      />
      {causeFilter ? (
        <span className="sr-only">
          {t('monitoring.review.filteredByCause', {
            defaultValue: '当前仅显示根因',
          })}
          ：{t(`monitoring.review.${causeLabel(causeFilter)}`)}
        </span>
      ) : null}
    </li>
  );
}

/**
 * 差评审查队列 —— 在线反馈闭环的人工分诊入口。
 *
 * 每条差评可标注根因、填写复核备注并流转状态；引用来源可直接展开
 * 到评价时刻的正文快照，并按条目当前归属跳到知识库详情，
 * 把“发现问题 → 修复语料”压缩到两步。
 */
export default function BadFeedbackPanel({
  timeQuery,
}: {
  timeQuery: TimeRangeQuery;
  onWindowChange?: (hours: number) => void;
}) {
  const { t } = useTranslation();
  const { toast } = useToast();
  const queryClient = useQueryClient();
  const [searchParams, setSearchParams] = useSearchParams();

  const initialCause = searchParams.get('cause') as ReviewRootCause | null;
  const [statusFilter, setStatusFilter] = useState<ReviewStatus | 'all'>(
    initialCause ? 'all' : 'pending',
  );
  const [causeFilter, setCauseFilter] = useState<ReviewRootCause | ''>(
    initialCause ?? '',
  );
  const [openSource, setOpenSource] = useState<string | null>(null);
  const rangeKey = JSON.stringify(timeQuery);

  const { data, isLoading } = useQuery({
    queryKey: ['bad-feedback', rangeKey, statusFilter, causeFilter],
    queryFn: () =>
      fetchBadFeedback({
        window_hours: timeQuery.window_hours,
        since: timeQuery.since,
        until: timeQuery.until,
        scope: timeQuery.scope,
        knowledge_base_id: timeQuery.knowledge_base_id,
        status: statusFilter === 'all' ? undefined : statusFilter,
        root_cause: causeFilter || undefined,
        page_size: 50,
      }),
  });

  const reviewMutation = useMutation({
    mutationFn: ({
      feedbackId,
      status,
      rootCause,
      note,
    }: {
      feedbackId: string;
      status: ReviewStatus;
      rootCause?: ReviewRootCause;
      note?: string;
    }) =>
      reviewBadFeedback(feedbackId, {
        status,
        root_cause: rootCause,
        note: note?.trim() || undefined,
      }),
    onSuccess: () =>
      queryClient.invalidateQueries({ queryKey: ['bad-feedback'] }),
    // 审查失败不静默：无 onError 时用户以为标记成功但状态未变。
    onError: () => toast(t('toast.error'), 'error'),
  });

  const items = data?.items ?? [];
  // 行内草稿态：每行独立的根因选择与备注，避免互相干扰。
  const [drafts, setDrafts] = useState<Record<string, ReviewRootCause>>({});
  const [notes, setNotes] = useState<Record<string, string>>({});
  const draftMap = drafts;
  const setDraft = (id: string, cause: ReviewRootCause) =>
    setDrafts((prev) => ({ ...prev, [id]: cause }));
  const setNote = (id: string, note: string) =>
    setNotes((prev) => ({ ...prev, [id]: note }));

  const applyCauseFilter = (cause: ReviewRootCause | '') => {
    setCauseFilter(cause);
    if (cause) setStatusFilter('all');
    const next = new URLSearchParams(searchParams);
    if (cause) next.set('cause', cause);
    else next.delete('cause');
    setSearchParams(next, { replace: true });
  };

  const resolve = (item: BadFeedbackItem) => {
    const existing = item.review?.root_cause;
    reviewMutation.mutate({
      feedbackId: item.feedback_id,
      status: 'resolved',
      rootCause: draftMap[item.feedback_id] ?? existing ?? 'other',
      note: notes[item.feedback_id] ?? item.review?.note ?? undefined,
    });
  };
  const dismiss = (item: BadFeedbackItem) =>
    reviewMutation.mutate({
      feedbackId: item.feedback_id,
      status: 'dismissed',
      rootCause: draftMap[item.feedback_id] ?? item.review?.root_cause ?? undefined,
      note: notes[item.feedback_id] ?? item.review?.note ?? undefined,
    });

  return (
    <div className="rounded-xl border border-[var(--color-border)] bg-[var(--color-surface-raised)] p-5">
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <h2 className="flex items-center gap-2 m-0 text-sm font-medium text-[var(--color-text-primary)]">
          <MessageSquareWarning
            size={16}
            className="text-[var(--color-warning, #f59e0b)]"
          />
          {t('monitoring.review.title')}
          {(data?.total ?? 0) > 0 && (
            <span className="font-mono text-[11px] text-[var(--color-text-muted)]">
              ({data?.total})
            </span>
          )}
        </h2>
        <div className="flex items-center gap-1 rounded-lg border border-[var(--color-border)] p-0.5">
          {STATUS_FILTERS.map((s) => (
            <UiButton
              key={s.value}
              type="button"
              onClick={() => setStatusFilter(s.value)}
              className={`px-2 py-1 rounded-md text-xs cursor-pointer border-none transition-colors duration-150 ${
                statusFilter === s.value
                  ? 'bg-[var(--color-surface-hover)] text-[var(--color-text-primary)]'
                  : 'bg-transparent text-[var(--color-text-muted)] hover:text-[var(--color-text-secondary)]'
              }`}
              data-testid={`review-status-${s.value}`}
            >
              {t(`monitoring.review.${s.key}`)}
            </UiButton>
          ))}
        </div>
      </div>

      <div
        className="mb-3 flex flex-wrap items-center gap-1.5"
        data-testid="review-cause-filter"
      >
        <span className="font-mono text-[10px] text-[var(--color-text-muted)]">
          {t('monitoring.review.causeFilterLabel', {
            defaultValue: '根因筛选',
          })}
        </span>
        <UiButton
          type="button"
          onClick={() => applyCauseFilter('')}
          className={`rounded-md border px-2 py-0.5 text-[10px] ${
            causeFilter === ''
              ? 'border-[var(--color-accent)] text-[var(--color-accent)]'
              : 'border-[var(--color-border)] text-[var(--color-text-muted)]'
          }`}
        >
          {t('monitoring.review.filterAll')}
        </UiButton>
        {CAUSES.map((cause) => (
          <UiButton
            key={cause.value}
            type="button"
            onClick={() => applyCauseFilter(cause.value)}
            className={`rounded-md border px-2 py-0.5 text-[10px] ${
              causeFilter === cause.value
                ? 'border-[var(--color-accent)] text-[var(--color-accent)]'
                : 'border-[var(--color-border)] text-[var(--color-text-muted)]'
            }`}
          >
            {t(`monitoring.review.${cause.key}`)}
          </UiButton>
        ))}
      </div>

      {isLoading ? (
        <div className="py-6 text-center text-xs text-[var(--color-text-muted)]">
          …
        </div>
      ) : items.length === 0 ? (
        <EmptyState
          icon={<MessageSquareWarning size={22} />}
          title={t('monitoring.review.empty')}
          centered
        />
      ) : (
        <ul className="flex flex-col gap-2 m-0 p-0 list-none" data-testid="review-list">
          {items.map((item) => (
            <BadFeedbackRow
              key={item.feedback_id}
              item={item}
              draft={draftMap[item.feedback_id]}
              noteValue={notes[item.feedback_id] ?? item.review?.note ?? ''}
              openSource={openSource}
              causeFilter={causeFilter}
              onToggleSource={(key) =>
                setOpenSource((prev) => (prev === key ? null : key))
              }
              onDraft={setDraft}
              onNote={setNote}
              onResolve={resolve}
              onDismiss={dismiss}
            />
          ))}
        </ul>
      )}
    </div>
  );
}
