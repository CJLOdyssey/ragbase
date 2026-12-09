import { useState } from 'react';
import { Tag } from 'antd';
import { ChevronDown } from '@/components/icons/modules';
import UiButton from '@/ui/button';
import { useTranslation } from 'react-i18next';
import type {
  RetrievalLogItem,
  RetrievalLogSource,
  RetrievalScope,
} from '@/data/retrieval_logs';
import {
  LATENCY_AMBER,
  LATENCY_GREEN,
  LATENCY_RED,
  latencyColor,
} from './latency';
import {
  LOW_RELEVANCE_SIMILARITY,
  avgSimilarity,
  isLowRelevance,
  knowledgeBaseNames,
  maxSimilarity,
} from './relevance';

const GRID_MINE =
  'grid min-w-[880px] grid-cols-[minmax(0,3fr)_150px_100px_100px_130px_36px] items-center';
const GRID_ALL =
  'grid min-w-[1000px] grid-cols-[minmax(0,3fr)_150px_118px_100px_100px_130px_36px] items-center';

interface RetrievalTableProps {
  items: RetrievalLogItem[];
  expandedId: string | null;
  onToggle: (id: string) => void;
  scope: RetrievalScope;
}

function pillStyle(color: string) {
  return {
    color,
    borderColor: `${color}55`,
    background: `${color}1f`,
    marginInlineEnd: 0,
  };
}

function formatTime(iso: string): string {
  return new Date(iso).toLocaleString();
}

function percent(value: number | null): string {
  return value === null ? '—' : `${Math.round(value * 100)}%`;
}

export default function RetrievalTable({
  items,
  expandedId,
  onToggle,
  scope,
}: RetrievalTableProps) {
  const { t } = useTranslation();
  const grid = scope === 'all' ? GRID_ALL : GRID_MINE;
  return (
    <div className="rounded-xl border border-[var(--color-border)] bg-[var(--color-surface-raised)] overflow-hidden">
      <div className="overflow-x-auto">
        <div
          className={`${grid} px-[18px] h-[44px] border-b border-[var(--color-border)] text-[11px] font-medium uppercase tracking-wide text-[var(--color-text-muted)]`}
        >
          <span>{t('retrievalLogs.query')}</span>
          <span>{t('retrievalLogs.knowledgeBase')}</span>
          {scope === 'all' && <span>{t('retrievalLogs.user')}</span>}
          <span>{t('retrievalLogs.hitCount')}</span>
          <span>{t('retrievalLogs.latency')}</span>
          <span>{t('retrievalLogs.time')}</span>
          <span />
        </div>
        {items.map((item) => {
          const expanded = expandedId === item.id;
          const sources = item.sources ?? [];
          const kbNames = knowledgeBaseNames(sources);
          // 有来源但查不到知识库归属（知识条目被删除/未归类）与“空召回无来源”要区分开。
          const kbLabel = kbNames.length
            ? kbNames.join(' / ')
            : sources.length
              ? t('retrievalLogs.uncategorized')
              : '—';
          const hitColor = item.hitCount === 0 ? LATENCY_RED : LATENCY_GREEN;
          const lowRelevance = isLowRelevance(item);
          return (
            <div
              key={item.id}
              className="border-b border-[var(--color-border)] last:border-b-0"
            >
              <div
                onClick={() => onToggle(item.id)}
                className={`${grid} px-[18px] h-[52px] cursor-pointer transition-colors hover:bg-[var(--color-surface-hover)] ${expanded ? 'bg-[var(--color-surface-hover)]' : ''}`}
              >
                <div className="flex items-center gap-2 min-w-0">
                  {item.hitCount === 0 && (
                    <span
                      className="w-1.5 h-1.5 rounded-full shrink-0"
                      style={{ background: LATENCY_AMBER }}
                    />
                  )}
                  <span
                    className="truncate text-[13px] text-[var(--color-text-primary)]"
                    title={item.query}
                  >
                    {item.query}
                  </span>
                </div>
                <div className="min-w-0">
                  <div
                    className="truncate text-xs text-[var(--color-text-secondary)]"
                    title={kbLabel}
                  >
                    {kbLabel}
                  </div>
                  {sources.length > 0 && (
                    <span className="text-xs text-[var(--color-text-muted)]">
                      {t('retrievalLogs.sourceCount', {
                        count: sources.length,
                      })}
                    </span>
                  )}
                </div>
                {scope === 'all' && (
                  <span
                    className="truncate text-xs text-[var(--color-text-secondary)]"
                    title={item.userName ?? item.userId}
                  >
                    {item.userName ?? item.userId}
                  </span>
                )}
                <div className="flex flex-col items-start gap-0.5">
                  <Tag style={pillStyle(hitColor)}>
                    {t('retrievalLogs.hitCountTag', { count: item.hitCount })}
                  </Tag>
                  {lowRelevance && (
                    <span
                      className="text-[10px] leading-none"
                      style={{ color: LATENCY_AMBER }}
                      title={t('retrievalLogs.lowRelevanceHint', {
                        threshold: Math.round(LOW_RELEVANCE_SIMILARITY * 100),
                      })}
                    >
                      {t('retrievalLogs.lowRelevance')}
                    </span>
                  )}
                </div>
                <Tag style={pillStyle(latencyColor(item.latencyMs))}>
                  {item.latencyMs}ms
                </Tag>
                <span className="text-xs text-[var(--color-text-muted)] font-mono">
                  {formatTime(item.createdAt)}
                </span>
                <span
                  className="flex justify-center text-[var(--color-text-muted)]"
                  style={{
                    transform: expanded ? 'rotate(180deg)' : 'none',
                    transition: 'transform .15s',
                  }}
                >
                  <ChevronDown size={16} />
                </span>
              </div>
              {expanded && (
                <ExpandedDetail item={item} kbLabel={kbLabel} scope={scope} />
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}

function ExpandedDetail({
  item,
  kbLabel,
  scope,
}: {
  item: RetrievalLogItem;
  kbLabel: string;
  scope: RetrievalScope;
}) {
  const { t } = useTranslation();
  const sources = item.sources ?? [];
  const [showAll, setShowAll] = useState(false);
  const visibleSources = showAll ? sources : sources.slice(0, 3);

  const kv: Array<[string, string]> = [
    [t('retrievalLogs.query'), item.query],
    [t('retrievalLogs.knowledgeBase'), kbLabel],
    ...(scope === 'all'
      ? ([[t('retrievalLogs.user'), item.userName ?? item.userId]] as Array<
          [string, string]
        >)
      : []),
    [
      t('retrievalLogs.hitBlocks'),
      t('retrievalLogs.hitBlocksValue', { count: item.hitCount }),
    ],
    [t('retrievalLogs.respLatency'), `${item.latencyMs} ms`],
    [t('retrievalLogs.topK'), String(item.topK)],
    [
      t('retrievalLogs.thresholdLabel'),
      item.minScore === null ? '—' : percent(item.minScore),
    ],
    [t('retrievalLogs.time'), formatTime(item.createdAt)],
  ];

  return (
    <div className="px-[18px] pb-4 pt-1 bg-[var(--color-surface)]">
      <div className="text-[10px] font-mono uppercase tracking-wider text-[var(--color-text-muted)] mb-2">
        {t('retrievalLogs.detailTitle')}
      </div>
      <div className="flex flex-wrap gap-x-8 gap-y-3 mb-4">
        {kv.map(([k, v]) => (
          <div key={k}>
            <div className="text-[10px] text-[var(--color-text-muted)] mb-1 font-mono">
              {k}
            </div>
            <div className="text-[13px] text-[var(--color-text-secondary)] break-words">
              {v}
            </div>
          </div>
        ))}
      </div>

      {sources.length > 0 && <RelevanceSummary item={item} />}
      {item.hitCount === 0 && <EmptyRecallHint item={item} />}

      {item.hitCount > 0 && (
        <div>
          <div className="text-[10px] font-mono uppercase tracking-wider text-[var(--color-text-muted)] mb-2">
            {t('retrievalLogs.chunkSection')}
          </div>
          <div className="flex flex-col gap-2">
            {visibleSources.map((source, i) => (
              <ChunkRow
                key={source.knowledge_item_id ?? i}
                source={source}
                index={i}
                minScore={item.minScore}
              />
            ))}
          </div>
          {sources.length > 3 && (
            <div className="mt-2 flex justify-center">
              <UiButton
                className="px-2.5 py-1 rounded-md text-xs bg-[var(--color-surface-hover)] text-[var(--color-text-secondary)] border-none cursor-pointer"
                onClick={() => setShowAll((value) => !value)}
              >
                {showAll
                  ? t('retrievalLogs.collapseSources')
                  : t('retrievalLogs.expandSources', {
                      count: sources.length,
                    })}
              </UiButton>
            </div>
          )}
        </div>
      )}
    </div>
  );
}

/** 命中但相似度偏低 —— 用小提示把“假命中”从“有召回”里区分出来。 */
function RelevanceSummary({ item }: { item: RetrievalLogItem }) {
  const { t } = useTranslation();
  const top = maxSimilarity(item);
  const average = avgSimilarity(item);
  const lowRelevance = isLowRelevance(item);
  return (
    <div
      className="mb-4 rounded-lg border px-3 py-2"
      style={{
        borderColor: lowRelevance
          ? `${LATENCY_AMBER}66`
          : 'var(--color-border)',
        background: lowRelevance ? `${LATENCY_AMBER}12` : 'transparent',
      }}
    >
      <div className="flex flex-wrap items-center gap-3 text-xs text-[var(--color-text-secondary)]">
        <span className="font-medium">{t('retrievalLogs.relevance')}</span>
        <span>
          {t('retrievalLogs.maxSimilarity')} {percent(top)}
        </span>
        <span>
          {t('retrievalLogs.avgSimilarity')} {percent(average)}
        </span>
        {lowRelevance && (
          <Tag style={pillStyle(LATENCY_AMBER)}>
            {t('retrievalLogs.lowRelevance')}
          </Tag>
        )}
      </div>
      {lowRelevance && (
        <div
          className="mt-1 text-[11px] leading-relaxed"
          style={{ color: LATENCY_AMBER }}
        >
          {t('retrievalLogs.lowRelevanceHint', {
            threshold: Math.round(LOW_RELEVANCE_SIMILARITY * 100),
          })}
        </div>
      )}
    </div>
  );
}

/** 空召回不是一种原因：日志只能证明“没有候选块”，把可判定的线索列清楚。 */
function EmptyRecallHint({ item }: { item: RetrievalLogItem }) {
  const { t } = useTranslation();
  return (
    <div className="mb-4 rounded-lg border border-dashed border-[var(--color-border)] px-3 py-2.5">
      <div className="text-[11px] font-medium text-[var(--color-text-secondary)] mb-1">
        {t('retrievalLogs.emptyReasonTitle')}
      </div>
      <div className="text-xs leading-relaxed text-[var(--color-text-muted)]">
        {item.minScore === null
          ? t('retrievalLogs.emptyReason')
          : t('retrievalLogs.emptyReasonWithThreshold', {
              threshold: percent(item.minScore),
            })}
      </div>
      <div className="mt-2 flex gap-4 text-[10px] font-mono text-[var(--color-text-muted)]">
        <span>
          {t('retrievalLogs.topK')}: {item.topK}
        </span>
        <span>
          {t('retrievalLogs.thresholdLabel')}:{' '}
          {item.minScore === null ? '—' : percent(item.minScore)}
        </span>
      </div>
    </div>
  );
}

function ChunkRow({
  source,
  index,
  minScore,
}: {
  source: RetrievalLogSource;
  index: number;
  minScore: number | null;
}) {
  const { t } = useTranslation();
  const belowThreshold =
    typeof source.similarity === 'number' &&
    typeof minScore === 'number' &&
    source.similarity < minScore;

  return (
    <div className="rounded-lg border border-[var(--color-border)] bg-[var(--color-surface-raised)] px-3 py-2 text-xs text-[var(--color-text-secondary)] leading-relaxed">
      <div className="flex flex-wrap items-center gap-2">
        <span className="font-mono text-[var(--color-text-muted)]">
          {t('retrievalLogs.chunkIndex', { index: index + 1 })}
        </span>
        <span className="truncate" title={source.knowledge_item_name}>
          {source.knowledge_item_name || '—'}
        </span>
        {source.knowledge_base_name && (
          <span className="rounded px-1.5 py-0.5 text-[10px] bg-[var(--color-surface-hover)] text-[var(--color-text-muted)]">
            {source.knowledge_base_name}
          </span>
        )}
        {typeof source.similarity === 'number' && (
          <span className="ml-auto font-mono text-[var(--color-text-muted)]">
            {Math.round(source.similarity * 100)}%
          </span>
        )}
        {belowThreshold && (
          <span
            className="rounded px-1.5 py-0.5 text-[10px]"
            style={{
              color: LATENCY_AMBER,
              background: `${LATENCY_AMBER}1f`,
            }}
          >
            {t('retrievalLogs.belowThreshold')}
          </span>
        )}
      </div>
      {source.text ? (
        <div className="mt-1 text-[11px] leading-snug text-[var(--color-text-muted)] line-clamp-3">
          {source.text}
        </div>
      ) : (
        <div className="mt-1 text-[11px] text-[var(--color-text-muted)]">
          {t('retrievalLogs.noChunkText')}
        </div>
      )}
    </div>
  );
}
