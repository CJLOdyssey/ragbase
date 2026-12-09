import { useState } from 'react';
import ConfirmDialog from '../shared/ConfirmDialog';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Switch, Tabs } from 'antd';
import { FileText, Pencil, Plus, RotateCcw, Trash2 } from '@/components/icons/modules';
import { useTranslation } from 'react-i18next';
import MobileModal from '../shared/MobileModal';
import type { KnowledgeItem } from '../../types/knowledgeItems';
import {
  addKnowledgeItemChunk,
  deleteKnowledgeItemChunk,
  listKnowledgeItemChunks,
  toggleKnowledgeItemChunk,
  updateKnowledgeItemChunk,
} from '@/data/knowledge_items';
import QaImportPanel from './QaImportPanel';
import UiButton from '@/ui/button';
import UiTextarea from '@/ui/textarea';

interface KnowledgeItemChunksModalProps {
  knowledge_item: KnowledgeItem;
  onClose: () => void;
}

/**
 * 分块治理面板 —— 查看/编辑/禁用/删除单个分块，并追加手动分块。
 * 编辑会在服务端使用该 KB 绑定的模型重新生成嵌入。
 */
export default function KnowledgeItemChunksModal({
  knowledge_item,
  onClose,
}: KnowledgeItemChunksModalProps) {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const [page, setPage] = useState(1);
  const [draft, setDraft] = useState('');
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editText, setEditText] = useState('');
  const [deleteTarget, setDeleteTarget] = useState<string | null>(null);
  const [activeTab, setActiveTab] = useState<'chunks' | 'qa'>('chunks');
  const pageSize = 20;

  const invalidate = () =>
    queryClient.invalidateQueries({
      queryKey: ['knowledge_item-chunks', knowledge_item.id],
    });

  const {
    data: chunks,
    isLoading,
    isError,
  } = useQuery({
    queryKey: ['knowledge_item-chunks', knowledge_item.id],
    queryFn: () => listKnowledgeItemChunks(knowledge_item.id),
  });

  const addMutation = useMutation({
    mutationFn: () => addKnowledgeItemChunk(knowledge_item.id, draft.trim()),
    onSuccess: () => {
      setDraft('');
      void invalidate();
    },
  });
  const editMutation = useMutation({
    mutationFn: (vars: { chunkId: string; text: string }) =>
      updateKnowledgeItemChunk(knowledge_item.id, vars.chunkId, vars.text),
    onSuccess: () => {
      setEditingId(null);
      void invalidate();
    },
  });
  const deleteMutation = useMutation({
    mutationFn: (chunkId: string) => deleteKnowledgeItemChunk(knowledge_item.id, chunkId),
    onSuccess: () => {
      setDeleteTarget(null);
      void invalidate();
    },
  });
  const toggleMutation = useMutation({
    mutationFn: (vars: { chunkId: string; enabled: boolean }) =>
      toggleKnowledgeItemChunk(knowledge_item.id, vars.chunkId, vars.enabled),
    onSuccess: () => void invalidate(),
  });

  const all = chunks ?? [];
  const totalPages = Math.max(1, Math.ceil(all.length / pageSize));
  // 删除分块后列表收缩：page 可能越界（如第 2/2 页删空）——派生钳制到末页，
  // 避免「第 2 / 1 页」空列表死区。
  const safePage = Math.min(page, totalPages);
  const pageChunks = all.slice(
    (safePage - 1) * pageSize,
    safePage * pageSize,
  );

  return (
    <MobileModal
      open={true}
      onClose={onClose}
      mode="fullscreen"
      title={`${t('knowledgeItems.chunks.title')} · ${knowledge_item.name}`}
      width={680}
      footer={
        <UiButton
          className="inline-flex items-center justify-center gap-2 px-3 py-2 rounded-md text-sm font-medium cursor-pointer border-none transition-colors duration-150 bg-[var(--color-surface-raised)] text-[var(--color-text-secondary)] hover:bg-[var(--color-surface-hover)]"
          onClick={onClose}
        >
          {t('common.close')}
        </UiButton>
      }
    >
      <Tabs
        activeKey={activeTab}
        onChange={(k) => setActiveTab(k as 'chunks' | 'qa')}
        items={[
          { key: 'chunks', label: t('knowledgeItems.chunks.tabChunks') },
          { key: 'qa', label: t('knowledgeItems.chunks.tabQa') },
        ]}
        size="small"
      />

      {activeTab === 'qa' ? (
        <QaImportPanel
          knowledgeItemId={knowledge_item.id}
          onDone={() => {
            setActiveTab('chunks');
            void invalidate();
          }}
        />
      ) : isLoading ? (
        <div className="py-12 text-center text-sm text-[var(--color-text-muted)]">
          {t('knowledgeItems.chunks.loading')}
        </div>
      ) : isError ? (
        <div className="py-12 text-center text-sm text-[var(--color-danger)]">
          {t('common.error')}
        </div>
      ) : (
        <div className="flex flex-col gap-3">
          <p className="text-xs text-[var(--color-text-muted)] m-0">
            {all.length >= 200
              ? t('knowledgeItems.chunks.truncated', { count: 200 })
              : t('knowledgeItems.chunks.count', { count: all.length })}
            {all.length > pageSize ? ` ${t('knowledgeItems.pageIndicator', { current: safePage, total: totalPages })}` : ''}
          </p>

          {all.length === 0 && (
            <div className="py-12 text-center">
              <FileText
                size={24}
                className="mx-auto mb-2 text-[var(--color-text-muted)]"
              />
              <p className="text-sm text-[var(--color-text-primary)] m-0">
                {t('knowledgeItems.chunks.empty')}
              </p>
              <p className="text-xs text-[var(--color-text-muted)] mt-1 m-0">
                {t('knowledgeItems.chunks.emptyDesc')}
              </p>
            </div>
          )}

          <ul className="flex flex-col gap-2" data-testid="chunk-list">
            {pageChunks.map((chunk, index) => {
              const globalIdx = (page - 1) * pageSize + index;
              const isEditing = editingId === chunk.id;
              const disabledByUser = chunk.enabled === false;
              return (
                <li
                  key={chunk.id ?? `${knowledge_item.id}-${globalIdx}`}
                  className={`flex flex-col gap-1 p-3 rounded-lg border bg-[var(--color-surface-raised)] ${
                    disabledByUser
                      ? 'border-dashed border-[var(--color-border)] opacity-60'
                      : 'border-[var(--color-border)]'
                  }`}
                  data-testid={`chunk-${globalIdx}`}
                >
                  <div className="flex items-center gap-2 text-[10px] font-mono text-[var(--color-text-tertiary)]">
                    <span>CHUNK #{globalIdx + 1}</span>
                    {chunk.metadata?.manual === true && (
                      <span>{t('knowledgeItems.chunks.manualTag')}</span>
                    )}
                    {chunk.tags.map((tag) => (
                      <span
                        key={tag}
                        className="px-1.5 py-0.5 rounded bg-[var(--color-surface-hover)] text-[var(--color-text-secondary)]"
                      >
                        {tag}
                      </span>
                    ))}
                    <span className="flex-1" />
                    <Switch
                      size="small"
                      checked={disabledByUser !== true}
                      disabled={!chunk.id || toggleMutation.isPending}
                      onChange={(v) =>
                        toggleMutation.mutate({
                          chunkId: chunk.id!,
                          enabled: v,
                        })
                      }
                      aria-label={t('knowledgeItems.chunks.toggle')}
                    />
                    <UiButton
                      type="button"
                      aria-label={t('knowledgeItems.chunks.edit')}
                      title={t('knowledgeItems.chunks.edit')}
                      disabled={!chunk.id}
                      onClick={() => {
                        setEditingId(chunk.id!);
                        setEditText(chunk.text);
                      }}
                      className="bg-transparent border-none cursor-pointer p-0.5 rounded text-[var(--color-text-muted)] hover:text-[var(--color-accent)] disabled:opacity-40"
                    >
                      <Pencil size={12} />
                    </UiButton>
                    <UiButton
                      type="button"
                      aria-label={t('confirm.delete')}
                      title={t('confirm.delete')}
                      disabled={!chunk.id}
                      onClick={() => setDeleteTarget(chunk.id!)}
                      className="bg-transparent border-none cursor-pointer p-0.5 rounded text-[var(--color-text-muted)] hover:text-[var(--color-danger)] disabled:opacity-40"
                    >
                      <Trash2 size={12} />
                    </UiButton>
                  </div>

                  {isEditing ? (
                    <div className="flex flex-col gap-2">
                      <UiTextarea
                        value={editText}
                        onChange={(e) => setEditText(e.target.value)}
                        rows={4}
                        className="w-full px-2.5 py-2 rounded-md text-sm bg-[var(--color-surface)] border border-[var(--color-border)] text-[var(--color-text-primary)] outline-none focus:border-[var(--color-accent)] resize-y font-mono leading-[1.6]"
                      />
                      <div className="flex justify-end gap-1.5">
                        <UiButton
                          type="button"
                          className="px-2.5 py-1 text-xs rounded-md border border-[var(--color-border)] bg-transparent text-[var(--color-text-secondary)] cursor-pointer"
                          onClick={() => setEditingId(null)}
                        >
                          {t('confirm.cancel')}
                        </UiButton>
                        <UiButton
                          type="button"
                          disabled={!editText.trim() || editMutation.isPending}
                          className="px-2.5 py-1 text-xs rounded-md border-none bg-[var(--color-accent)] text-white cursor-pointer disabled:opacity-50"
                          onClick={() =>
                            editMutation.mutate({
                              chunkId: chunk.id!,
                              text: editText.trim(),
                            })
                          }
                        >
                          {t('knowledgeItems.chunks.save')}
                        </UiButton>
                      </div>
                    </div>
                  ) : (
                    <p className="text-sm text-[var(--color-text-primary)] whitespace-pre-wrap break-words leading-[1.6] m-0">
                      {chunk.text}
                    </p>
                  )}
                </li>
              );
            })}
          </ul>

          {all.length > pageSize && (
            <div className="flex items-center justify-between pt-2 border-t border-[var(--color-border-subtle)]">
              <span className="text-[11px] font-mono text-[var(--color-text-tertiary)]">
                {safePage * pageSize - pageSize + 1}-
                {Math.min(safePage * pageSize, all.length)} / {all.length}
              </span>
              <div className="flex gap-1.5">
                <UiButton
                  type="button"
                  disabled={page <= 1}
                  onClick={() => setPage((p) => Math.max(1, p - 1))}
                  className="inline-flex items-center gap-1 px-2.5 py-1 text-xs rounded border border-[var(--color-border)] bg-[var(--color-surface-raised)] disabled:opacity-50"
                >
                  <RotateCcw size={11} />
                  {t('knowledgeItems.prevPage')}
                </UiButton>
                <UiButton
                  type="button"
                  disabled={page >= totalPages}
                  onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                  className="px-2.5 py-1 text-xs rounded border border-[var(--color-border)] bg-[var(--color-surface-raised)] disabled:opacity-50"
                >
                  {t('knowledgeItems.nextPage')}
                </UiButton>
              </div>
            </div>
          )}

          {/* 手动追加分块 */}
          <div className="flex flex-col gap-2 pt-2 mt-1 border-t border-[var(--color-border)]">
            <label className="text-xs font-medium text-[var(--color-text-secondary)] inline-flex items-center gap-1.5">
              <Plus size={12} />
              {t('knowledgeItems.chunks.addLabel')}
            </label>
            <UiTextarea
              value={draft}
              onChange={(e) => setDraft(e.target.value)}
              rows={3}
              placeholder={t('knowledgeItems.chunks.addPlaceholder')}
              className="w-full px-2.5 py-2 rounded-md text-sm bg-[var(--color-surface)] border border-[var(--color-border)] text-[var(--color-text-primary)] outline-none focus:border-[var(--color-accent)] resize-y leading-[1.6]"
            />
            <div className="flex justify-end">
              <UiButton
                type="button"
                disabled={!draft.trim() || addMutation.isPending}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs rounded-md border-none bg-[var(--color-accent)] text-white cursor-pointer disabled:opacity-50"
                onClick={() => addMutation.mutate()}
              >
                <FileText size={12} />
                {addMutation.isPending
                  ? t('knowledgeItems.chunks.saving')
                  : t('knowledgeItems.chunks.addButton')}
              </UiButton>
            </div>
          </div>
        </div>
      )}

      {deleteTarget && (
        <ConfirmDialog
          title={t('knowledgeItems.chunks.deleteTitle')}
          message={t('knowledgeItems.chunks.deleteConfirm')}
          danger
          onConfirm={() => deleteMutation.mutate(deleteTarget)}
          onCancel={() => setDeleteTarget(null)}
        />
      )}
    </MobileModal>
  );
}
