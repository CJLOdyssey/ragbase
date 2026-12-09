import { useEffect, useState } from 'react';
import { Box, Search, SlidersHorizontal } from '@/components/icons/modules';
import { useMutation } from '@tanstack/react-query';
import { isAxiosError } from 'axios';
import { useTranslation } from 'react-i18next';
import {
  testRetrieval,
  type RetrievalTestResult,
} from '@/data/rag_test';
import type { KnowledgeBase } from '@/data/knowledge_bases';
import type { KbSearchConfig } from './kbDetailTypes';
import UiButton from '@/ui/button';
import UiTextarea from '@/ui/textarea';

interface KbSearchTestTabProps {
  kb: KnowledgeBase;
  config: KbSearchConfig;
  onOpenConfig: () => void;
}

interface SearchHistoryEntry {
  query: string;
  at: number;
  hits: number;
}

const HISTORY_LIMIT = 8;

function historyKey(kbId: string) {
  return `ragbase.search-history.${kbId}`;
}

function readHistory(kbId: string): SearchHistoryEntry[] {
  try {
    const raw = localStorage.getItem(historyKey(kbId));
    if (!raw) return [];
    const parsed = JSON.parse(raw) as SearchHistoryEntry[];
    return Array.isArray(parsed) ? parsed.slice(0, HISTORY_LIMIT) : [];
  } catch {
    return [];
  }
}

function formatRelative(
  at: number,
  t: (key: string, options?: Record<string, unknown>) => string,
) {  const diff = Date.now() - at;
  const minutes = Math.floor(diff / 60000);
  if (minutes < 1) {
    return t('kb.detail.justNow', { defaultValue: '刚刚' });
  }
  if (minutes < 60) {
    return t('kb.detail.minutesAgo', {
      count: minutes,
      defaultValue: '{{count}} 分钟前',
    });
  }
  const hours = Math.floor(minutes / 60);
  if (hours < 24) {
    return t('kb.detail.hoursAgo', {
      count: hours,
      defaultValue: '{{count}} 小时前',
    });
  }
  return new Date(at).toLocaleDateString();
}

/** 无命中时的原因分层：嵌入未配置 / 全被结果过滤 / 没有已索引条目。 */
function EmptyResultHint({
  result,
  t,
}: {
  result: RetrievalTestResult;
  t: (key: string, options?: Record<string, unknown>) => string;
}) {
  if (!result.embeddingConfigured) {
    return (
      <span className="kb-dt-empty__desc">
        {t('ragTest.embeddingNotConfigured', {
          defaultValue: '尚未配置嵌入模型，无法进行语义检索',
        })}
      </span>
    );
  }
  return (
    <span className="kb-dt-empty__desc">
      {result.sources.length > 0
        ? t('kb.detail.filteredAllHint', {
            defaultValue: '后端有召回，但都被结果过滤隐藏了；可适当降低过滤值',
          })
        : t('kb.detail.noIndexedHint', {
            defaultValue:
              '没有命中：请确认该库已有已索引条目，再尝试调整检索方式或结果过滤',
          })}
    </span>
  );
}

/** 检索失败提示：403 权限与索引/配置错误分开。 */
function SearchError({
  status,
  t,
}: {
  status?: number;
  t: (key: string, options?: Record<string, unknown>) => string;
}) {
  return (
    <p className="kb-search-test__error">
      {status === 403
        ? t('kb.detail.searchPermissionDenied', {
            defaultValue:
              '当前账号没有检索测试权限，请联系管理员开通 auditor 或 admin 角色。',
          })
        : t('kb.detail.searchFailed', {
            defaultValue:
              '检索测试失败：请确认账号有检索权限，并确认该库已有已索引条目后重试',
          })}
    </p>
  );
}

/** 测试按钮：独立组件承载 pending 文案分支。 */
function RunTestButton({
  pending,
  disabled,
  onClick,
  t,
}: {
  pending: boolean;
  disabled: boolean;
  onClick: () => void;
  t: (key: string, options?: Record<string, unknown>) => string;
}) {
  return (
    <UiButton
      type="button"
      className="kb-primary-button kb-search-test__run"
      onClick={onClick}
      disabled={disabled}
    >
      {pending
        ? t('ragTest.running', { defaultValue: '检索中…' })
        : t('kb.detail.runTest', { defaultValue: '测试' })}
    </UiButton>
  );
}

export default function KbSearchTestTab({
  kb,
  config,
  onOpenConfig,
}: KbSearchTestTabProps) {
  const { t } = useTranslation();
  const [query, setQuery] = useState('');
  const [result, setResult] = useState<RetrievalTestResult | null>(null);
  const [history, setHistory] = useState<SearchHistoryEntry[]>(() =>
    readHistory(kb.id),
  );

  useEffect(() => {
    setHistory(readHistory(kb.id));
  }, [kb.id]);

  const recordHistory = (hits: number) => {
    const trimmed = query.trim();
    if (!trimmed) return;
    setHistory((prev) => {
      const next = [
        { query: trimmed, at: Date.now(), hits },
        ...prev.filter((entry) => entry.query !== trimmed),
      ].slice(0, HISTORY_LIMIT);
      try {
        localStorage.setItem(historyKey(kb.id), JSON.stringify(next));
      } catch {
        // 本地历史不可写时不影响检索主流程。
      }
      return next;
    });
  };

  const testMutation = useMutation({
    mutationFn: testRetrieval,
    onSuccess: (data) => {
      setResult(data);
      const hits =
        data.sources.filter((source) => source.similarity >= config.threshold)
          .length;
      recordHistory(hits);
    },
    onError: () => {
      // 失败也保留测试记录，便于回看当时查询。
      recordHistory(0);
    },
  });

  const run = () => {
    const trimmed = query.trim();
    if (!trimmed) return;
    testMutation.mutate({
      query: trimmed,
      topK: config.topK,
      rerank: config.rerank,
      // 检索测试接口只接收当前 query，不接收对话历史；问题优化在这里无效。
      rewrite: false,
      limit: config.limit,
      knowledgeBaseId: kb.id,
      retrievalMethod: config.method,
      tags: config.tags,
    });
  };

  const shown =
    result?.sources.filter((source) => source.similarity >= config.threshold) ??
    [];
  const errorStatus = isAxiosError(testMutation.error)
    ? testMutation.error.response?.status
    : undefined;

  return (
    <section
      className="kb-search-test"
      id="kb-detail-panel-search"
      role="tabpanel"
      aria-labelledby="kb-detail-tab-search"
    >
      <div className="kb-search-test__grid">
        <aside className="kb-search-test__left">
          <div className="kb-search-test__left-head">
            <h2>{t('kb.detail.searchInputTitle', { defaultValue: '输入测试内容' })}</h2>
            <UiButton
              type="button"
              className="kb-search-test__config"
              onClick={onOpenConfig}
            >
              <SlidersHorizontal size={13} aria-hidden="true" />
              {t('kb.detail.searchConfig', { defaultValue: '搜索配置' })}
            </UiButton>
          </div>

          <div className="kb-search-test__query">
            <UiTextarea
              className="kb-search-test__textarea"
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === 'Enter' && !event.shiftKey) {
                  event.preventDefault();
                  run();
                }
              }}
              placeholder={t('kb.detail.searchPlaceholder', {
                defaultValue: '输入需要测试的内容',
              })}
              aria-label={t('kb.detail.searchInputTitle', {
                defaultValue: '输入测试内容',
              })}
            />
          </div>
          <RunTestButton
            pending={testMutation.isPending}
            disabled={!query.trim() || testMutation.isPending}
            onClick={run}
            t={t}
          />

          <div className="kb-search-test__history">
            <div className="kb-search-test__history-head">
              <span>
                {t('kb.detail.searchHistory', { defaultValue: '测试历史' })}
              </span>
            </div>
            {history.length === 0 ? (
              <p className="kb-search-test__history-empty">
                {t('kb.detail.noHistory', { defaultValue: '还没有测试记录' })}
              </p>
            ) : (
              <ul>
                {history.map((entry) => (
                  <li key={`${entry.at}-${entry.query}`}>
                    <UiButton
                      type="button"
                      onClick={() => setQuery(entry.query)}
                      title={entry.query}
                    >
                      <span>{entry.query}</span>
                      <em>{formatRelative(entry.at, t)}</em>
                    </UiButton>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </aside>

        <div className="kb-search-test__right" aria-live="polite">
          <div className="kb-search-test__results">
            {testMutation.isError && (
              <SearchError status={errorStatus} t={t} />
            )}
            {!testMutation.isPending && !testMutation.isError && !result && (
              <div className="kb-dt-empty">
                <div className="kb-dt-empty__circle" aria-hidden="true">
                  <Box size={28} strokeWidth={1.4} />
                </div>
                <p>
                  {t('kb.detail.searchEmptyTitle', {
                    defaultValue: '测试结果将在这里展示',
                  })}
                </p>
              </div>
            )}
            {result && shown.length === 0 && !testMutation.isPending && (
              <div className="kb-dt-empty">
                <div className="kb-dt-empty__circle" aria-hidden="true">
                  <Search size={28} strokeWidth={1.4} />
                </div>
                <p>{t('ragTest.noHits', { defaultValue: '没有命中结果' })}</p>
                <EmptyResultHint result={result} t={t} />
              </div>
            )}
            {shown.length > 0 && (
              <div className="kb-search-test__result-list">
                {shown.map((source, index) => (
                  <article
                    className="kb-search-result"
                    key={`${source.knowledgeItemId ?? 'chunk'}-${index}`}
                  >
                    <div className="kb-search-result__head">
                      <span className="kb-search-result__score">
                        {(source.similarity * 100).toFixed(0)}%
                      </span>
                      <span className="kb-search-result__source">
                        {source.knowledgeItemName ||
                          t('ragTest.source', { defaultValue: '来源' })}
                      </span>
                      <span className="kb-search-result__index">#{index + 1}</span>
                    </div>
                    <p>{source.text}</p>
                  </article>
                ))}
              </div>
            )}
          </div>
        </div>
      </div>
    </section>
  );
}
