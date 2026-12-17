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

interface KnowledgeItemsFastGptTableProps {
  knowledgeItems: KnowledgeItem[];
  indexing: IndexingEntry[];
  progressMap: Record<string, IndexProgress>;
  onSort?: (field: string) => void;
  onPreview: (item: KnowledgeItem) => void;
  emptyMessage?: string;
  renderActionsCell: (item: KnowledgeItem) => ReactNode;
}

export default function KnowledgeItemsFastGptTable({
  knowledgeItems,
  indexing,
  progressMap,
  onSort,
  onPreview,
  emptyMessage,
  renderActionsCell,
}: KnowledgeItemsFastGptTableProps) {
  const { t } = useTranslation();

  return (
    <div className="kb-ds-table-block">
      <table className="kb-ds-table">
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
              <div className="kb-ds-name-cell">
                <UiButton
                  type="button"
                  className="kb-ds-sort"
                  onClick={() => onSort?.('name')}
                >
                  {t('knowledgeItems.dataset.name', { defaultValue: '名称' })}
                  <ChevronDown size={12} aria-hidden="true" />
                </UiButton>
              </div>
            </th>
            <th>
              {t('knowledgeItems.dataset.mode', { defaultValue: '处理模式' })}
            </th>
            <th>
              {t('knowledgeItems.dataset.volume', { defaultValue: '数据量' })}
            </th>
            <th>
              <UiButton
                type="button"
                className="kb-ds-sort"
                onClick={() => onSort?.('updated')}
              >
                {t('knowledgeItems.dataset.updated', {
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
                ? t('knowledgeItems.dataset.modeStored', {
                    defaultValue: '仅存储',
                  })
                : knowledge_item.knowledgeItemType === 'qa'
                  ? t('knowledgeItems.dataset.modeQa', {
                      defaultValue: 'QA 拆分',
                    })
                  : t('knowledgeItems.dataset.modeChunk', {
                      defaultValue: '分块存储',
                    });
            const progress = progressMap[knowledge_item.id];
            const stageLabel =
              status === 'processing' && progress?.stage
                ? t(`knowledgeItems.dataset.stage.${progress.stage}`, {
                    defaultValue: '',
                  })
                : '';
            const statusLabel =
              status === 'indexed'
                ? t('knowledgeItems.dataset.statusReady', {
                    defaultValue: '可检索',
                  })
                : status === 'processing'
                  ? t('knowledgeItems.dataset.statusTraining', {
                      defaultValue: '处理中',
                    })
                  : status === 'failed'
                    ? t('knowledgeItems.dataset.statusError', {
                        defaultValue: '索引失败',
                      })
                    : status === 'noIndex'
                      ? t('knowledgeItems.dataset.statusNoIndex', {
                          defaultValue: '无需索引',
                        })
                      : t('knowledgeItems.dataset.statusWaiting', {
                          defaultValue: '排队中',
                        });
            const statusTone =
              status === 'indexed'
                ? 'ready'
                : status === 'processing'
                  ? 'training'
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
                  <div className="kb-ds-name-cell">
                    <KnowledgeFileIcon name={knowledge_item.name} size={18} />
                    <div className="kb-ds-file-main">
                      <span
                        className="kb-ds-file-name"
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
                  <span className="kb-ds-time">
                    <span className="kb-ds-time__created">
                      {formatUpdatedAt(knowledge_item.createdAt)}
                    </span>
                    <span className="kb-ds-time__updated">
                      {formatUpdatedAt(knowledge_item.updatedAt)}
                    </span>
                  </span>
                </td>
                <td>
                  <span
                    className={`kb-ds-status kb-ds-status--${statusTone}`}
                    title={
                      status === 'failed'
                        ? (knowledge_item.indexError ?? undefined)
                        : undefined
                    }
                  >
                    <span className="kb-ds-status__dot" aria-hidden="true" />
                    {statusLabel}
                    {stageLabel && (
                      <span className="kb-ds-status__stage">· {stageLabel}</span>
                    )}
                  </span>
                </td>
                <td>
                  <div className="kb-ds-more">
                    {renderActionsCell(knowledge_item)}
                  </div>
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>

      {knowledgeItems.length === 0 && (
        <div className="kb-ds-empty" data-testid="knowledgeItems-empty">
          <div className="kb-ds-empty__circle" aria-hidden="true">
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
              t('knowledgeItems.dataset.empty', {
                defaultValue: '数据集空空如也',
              })}
          </p>
        </div>
      )}
    </div>
  );
}
