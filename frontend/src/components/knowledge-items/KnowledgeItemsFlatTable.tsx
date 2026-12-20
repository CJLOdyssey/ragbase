import type { ReactNode } from 'react';
import { ChevronDown } from '@/components/icons/modules';
import type { IndexProgress } from '@/data/knowledge_items';
import UiButton from '@/ui/button';
import { useTranslation } from 'react-i18next';
import type { KnowledgeItem } from '../../types/knowledgeItems';
import KnowledgeFileIcon from './KnowledgeFileIcon';
import {
  getKnowledgeItemStatus,
  type IndexingEntry,
} from './knowledgeItemUtils';

function formatUpdatedAt(v?: string | null): string {
  if (!v) return '—';
  try {
    const d = new Date(v);
    const y = d.getFullYear();
    const m = String(d.getMonth() + 1).padStart(2, '0');
    const day = String(d.getDate()).padStart(2, '0');
    const hh = String(d.getHours()).padStart(2, '0');
    const mm = String(d.getMinutes()).padStart(2, '0');
    return `${y}-${m}-${day} ${hh}:${mm}`;
  } catch {
    return '—';
  }
}

interface KnowledgeItemsFlatTableProps {
  knowledgeItems: KnowledgeItem[];
  indexing: IndexingEntry[];
  progressMap: Record<string, IndexProgress>;
  onSort?: (field: string) => void;
  onPreview: (item: KnowledgeItem) => void;
  emptyMessage?: string;
  renderActionsCell: (item: KnowledgeItem) => ReactNode;
}

export default function KnowledgeItemsFlatTable({
  knowledgeItems,
  indexing,
  progressMap,
  onSort,
  onPreview,
  emptyMessage,
  renderActionsCell,
}: KnowledgeItemsFlatTableProps) {
  const { t } = useTranslation();

  return (
    <div className="kb-items-table-block">
      <table className="kb-items-table">
        <colgroup>
          <col />
          <col style={{ width: '84px' }} />
          <col style={{ width: '64px' }} />
          <col style={{ width: '134px' }} />
          <col style={{ width: '88px' }} />
          <col style={{ width: '44px' }} />
        </colgroup>
        <thead>
          <tr>
            <th>
              <div className="kb-items-name-cell">
                <UiButton
                  type="button"
                  className="kb-items-sort"
                  onClick={() => onSort?.('name')}
                >
                  {t('knowledgeItems.list.name', { defaultValue: '名称' })}
                  <ChevronDown size={12} aria-hidden="true" />
                </UiButton>
              </div>
            </th>
            <th>
              {t('knowledgeItems.list.mode', { defaultValue: '处理模式' })}
            </th>
            <th>
              {t('knowledgeItems.list.volume', { defaultValue: '数据量' })}
            </th>
            <th>
              <UiButton
                type="button"
                className="kb-items-sort"
                onClick={() => onSort?.('updated')}
              >
                {t('knowledgeItems.list.updated', {
                  defaultValue: '创建/更新时间',
                })}
                <ChevronDown size={12} aria-hidden="true" />
              </UiButton>
            </th>
            <th>
              {t('knowledgeItems.table.status', { defaultValue: '状态' })}
            </th>
            <th
              aria-label={t('knowledgeItems.table.actions', {
                defaultValue: '操作',
              })}
            />
          </tr>
        </thead>
        <tbody>
          {knowledgeItems.map((knowledge_item) => {
            const status = getKnowledgeItemStatus(
              knowledge_item,
              indexing,
              progressMap[knowledge_item.id],
            );
            const mode =
              knowledge_item.knowledgeItemType === 'data' ||
              knowledge_item.knowledgeItemType === 'image'
                ? t('knowledgeItems.list.modeStored', {
                    defaultValue: '仅存储',
                  })
                : knowledge_item.knowledgeItemType === 'qa'
                  ? t('knowledgeItems.list.modeQa', {
                      defaultValue: 'QA 拆分',
                    })
                  : t('knowledgeItems.list.modeChunk', {
                      defaultValue: '分块存储',
                    });
            const progress = progressMap[knowledge_item.id];
            const stageLabel =
              status === 'processing' && progress?.stage
                ? t(`knowledgeItems.list.stage.${progress.stage}`, {
                    defaultValue: '',
                  })
                : '';
            const statusLabel =
              status === 'indexed'
                ? t('knowledgeItems.list.statusReady', {
                    defaultValue: '可检索',
                  })
                : status === 'processing'
                  ? t('knowledgeItems.list.statusProcessing', {
                      defaultValue: '处理中',
                    })
                  : status === 'failed'
                    ? t('knowledgeItems.list.statusError', {
                        defaultValue: '索引失败',
                      })
                    : status === 'noIndex'
                      ? t('knowledgeItems.list.statusNoIndex', {
                          defaultValue: '无需索引',
                        })
                      : t('knowledgeItems.list.statusWaiting', {
                          defaultValue: '排队中',
                        });
            const statusTone =
              status === 'indexed'
                ? 'ready'
                : status === 'processing'
                  ? 'processing'
                  : status === 'failed'
                    ? 'error'
                    : 'waiting';
            const amount =
              knowledge_item.chunkCount != null
                ? knowledge_item.chunkCount.toLocaleString('zh-CN')
                : '0';

            return (
              <tr
                key={knowledge_item.id}
                tabIndex={0}
                aria-label={`${t('knowledgeItems.preview', {
                  defaultValue: '预览',
                })} ${knowledge_item.name}`}
                onClick={() => onPreview(knowledge_item)}
                onKeyDown={(event) => {
                  // 键盘用户同样可以打开预览；子元素（更多菜单）自行处理按键。
                  if (event.target !== event.currentTarget) return;
                  if (event.key === 'Enter' || event.key === ' ') {
                    event.preventDefault();
                    onPreview(knowledge_item);
                  }
                }}
                data-testid={`knowledge_item-item-${knowledge_item.id}`}
              >
                <td>
                  <div className="kb-items-name-cell">
                    <KnowledgeFileIcon name={knowledge_item.name} size={18} />
                    <div className="kb-items-file-main">
                      <span
                        className="kb-items-file-name"
                        title={knowledge_item.name}
                      >
                        {knowledge_item.name}
                      </span>
                    </div>
                  </div>
                </td>
                <td>{mode}</td>
                <td>{amount}</td>
                <td>
                  <span className="kb-items-time">
                    <span className="kb-items-time__created">
                      {formatUpdatedAt(knowledge_item.createdAt)}
                    </span>
                    <span className="kb-items-time__updated">
                      {formatUpdatedAt(knowledge_item.updatedAt)}
                    </span>
                  </span>
                </td>
                <td>
                  <span
                    className={`kb-items-status kb-items-status--${statusTone}`}
                    title={
                      status === 'failed'
                        ? (knowledge_item.indexError ?? undefined)
                        : undefined
                    }
                  >
                    <span className="kb-items-status__dot" aria-hidden="true" />
                    {statusLabel}
                    {stageLabel && (
                      <span className="kb-items-status__stage">· {stageLabel}</span>
                    )}
                  </span>
                </td>
                <td>
                  <div className="kb-items-more">
                    {renderActionsCell(knowledge_item)}
                  </div>
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>

      {knowledgeItems.length === 0 && (
        <div className="kb-items-empty" data-testid="knowledgeItems-empty">
          <div className="kb-items-empty__circle" aria-hidden="true">
            <svg
              width="28"
              height="28"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.5"
              strokeLinecap="round"
              strokeLinejoin="round"
            >
              <path d="M4 10h16v8a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2z" />
              <path d="M7 10c0-2.2 2.2-4 5-4s5 1.8 5 4" />
            </svg>
          </div>
          <p>
            {emptyMessage ||
              t('knowledgeItems.list.empty', {
                defaultValue: '暂无知识条目',
              })}
          </p>
        </div>
      )}
    </div>
  );
}
