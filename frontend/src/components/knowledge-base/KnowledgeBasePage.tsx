import { useMemo, useState } from 'react';
import ConfirmDialog from '../shared/ConfirmDialog';
import EmptyState from '../shared/EmptyState';
import LoadingState from '../shared/LoadingState';
import PageHeader from '../shared/PageHeader';
import PageShell from '../shared/PageShell';
import SidebarToggle from '../studio/SidebarToggle';
import {
  ArchiveRestore,
  CheckSquare,
  ChevronDown,
  Database,
  Plus,
  Search,
  Upload,
} from '@/components/icons/modules';
import {
  deleteKnowledgeBase,
  listKnowledgeBases,
  type KnowledgeBase,
  type ParserConfigForm,
} from '@/data/knowledge_bases';
import { listKnowledgeItems } from '@/data/knowledge_items';
import { listModels } from '@/data/models';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Dropdown, type MenuProps } from 'antd';
import { useTranslation } from 'react-i18next';
import { useNavigate } from 'react-router-dom';
import KbCardGrid from './KbCardGrid';
import KbPageDialogs, { type KbFormState } from './KbPageDialogs';
import KnowledgeExportCenterModal from './KnowledgeExportCenterModal';
import KnowledgeExportModal from './KnowledgeExportModal';
import KnowledgeImportPackageModal from './KnowledgeImportPackageModal';
import { computePerKb } from './kbStats';
import { useKbMutations } from './useKbMutations';
import { useToast } from '../../utils/useToast';
import '../../styles/knowledge-base-list.css';
import UiButton from '@/ui/button';
import UiInput from '@/ui/input';

type SortKey = 'update' | 'create' | 'name';

type FilterItems = NonNullable<MenuProps['items']>;

function FilterButton({
  prefix,
  value,
  items,
  onSelect,
}: {
  prefix: string;
  value: string;
  items: FilterItems;
  onSelect: (key: string) => void;
}) {
  return (
    <Dropdown
      trigger={['click']}
      menu={{
        items,
        onClick: ({ key }) => onSelect(key),
      }}
    >
      <UiButton
        type="button"
        className="inline-flex h-9 cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-md border border-[var(--kb-card-border)] bg-[var(--kb-card-bg)] px-1.5 text-sm shadow-[var(--shadow-sm)] transition-colors hover:border-[var(--color-accent-muted)]"
      >
        <span className="text-[var(--kb-muted)]">{prefix}</span>
        <span className="max-w-[96px] truncate font-medium text-[var(--kb-text)]">
          {value}
        </span>
        <ChevronDown size={12} className="shrink-0 text-[var(--kb-muted)]" />
      </UiButton>
    </Dropdown>
  );
}

export default function KnowledgeBasePage() {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const { toast } = useToast();
  const [form, setForm] = useState<KbFormState | null>(null);
  const [infoTarget, setInfoTarget] = useState<KnowledgeBase | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<KnowledgeBase | null>(null);
  const [query, setQuery] = useState('');
  const [sortKey, setSortKey] = useState<SortKey>('update');
  const [batchMode, setBatchMode] = useState(false);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [batchDeleteOpen, setBatchDeleteOpen] = useState(false);
  const [exportTarget, setExportTarget] = useState<KnowledgeBase | null>(null);
  const [exportCenterOpen, setExportCenterOpen] = useState(false);
  const [importOpen, setImportOpen] = useState(false);

  const closeForm = () => {
    setForm(null);
    setInfoTarget(null);
  };
  const closeDelete = () => setDeleteTarget(null);

  const { data: kbs = [], isLoading } = useQuery({
    queryKey: ['knowledge-bases'],
    queryFn: listKnowledgeBases,
  });

  const { data: knowledgeItems = [] } = useQuery({
    queryKey: ['knowledgeItems'],
    queryFn: () => listKnowledgeItems(),
  });

  const {
    data: models = [],
    isLoading: modelsLoading,
    isError: modelsError,
  } = useQuery({
    queryKey: ['models', 'knowledge-base'],
    queryFn: listModels,
    enabled: form !== null,
  });

  const modelsState = useMemo(
    () => ({ models, loading: modelsLoading, error: modelsError }),
    [models, modelsLoading, modelsError],
  );

  const { createMutation, updateMutation, deleteMutation } = useKbMutations({
    closeForm,
    closeDelete,
  });

  const batchDeleteMutation = useMutation({
    mutationFn: async (ids: string[]) => {
      const results = await Promise.allSettled(
        ids.map((id) => deleteKnowledgeBase(id)),
      );
      const succeeded = ids.filter((_, i) => results[i].status === 'fulfilled');
      const failed = ids.filter((_, i) => results[i].status === 'rejected');
      return { succeeded, failed };
    },
    onSuccess: async ({ succeeded, failed }) => {
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ['knowledge-bases'] }),
        queryClient.invalidateQueries({ queryKey: ['knowledgeItems'] }),
        queryClient.invalidateQueries({ queryKey: ['knowledge-item-detail'] }),
      ]);
      // 已成功的删除必须立即反映到 UI；失败项保留选中，便于用户重试。
      setBatchDeleteOpen(false);
      setSelected(new Set(failed));
      if (failed.length === 0) setBatchMode(false);
      if (failed.length === 0) {
        toast(t('toast.deleteSuccess'), 'success');
      } else {
        toast(
          t('kb.list.batchDeletePartial', {
            defaultValue: '已删除 {{success}} 个知识库，{{failed}} 个删除失败',
            success: succeeded.length,
            failed: failed.length,
          }),
          'error',
        );
      }
    },
    onError: () => toast(t('toast.deleteFailed'), 'error'),
  });

  const perKb = useMemo(() => computePerKb(knowledgeItems), [knowledgeItems]);

  const filteredKbs = useMemo(() => {
    const q = query.trim().toLowerCase();
    let list = kbs.filter((kb) => {
      const matchesQuery =
        !q ||
        kb.name.toLowerCase().includes(q) ||
        (kb.description || '').toLowerCase().includes(q);
      return matchesQuery;
    });

    list = [...list].sort((a, b) => {
      if (sortKey === 'name') return a.name.localeCompare(b.name, 'zh-Hans-CN');
      const aTime = new Date(
        sortKey === 'create' ? a.createdAt : a.updatedAt,
      ).getTime();
      const bTime = new Date(
        sortKey === 'create' ? b.createdAt : b.updatedAt,
      ).getTime();
      return sortKey === 'create' ? aTime - bTime : bTime - aTime;
    });
    return list;
  }, [kbs, query, sortKey]);

  const allSelected =
    filteredKbs.length > 0 && filteredKbs.every((kb) => selected.has(kb.id));

  const sortLabel =
    sortKey === 'create'
      ? t('kb.list.oldest')
      : sortKey === 'name'
        ? t('kb.list.name')
        : t('kb.list.recent');

  const handleToggleBatch = () => {
    if (batchMode) {
      setBatchMode(false);
      setSelected(new Set());
    } else {
      setBatchMode(true);
    }
  };

  const handleToggleSelect = (id: string) => {
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const handleSelectAll = () => {
    setSelected((prev) => {
      const next = new Set(prev);
      if (allSelected) filteredKbs.forEach((kb) => next.delete(kb.id));
      else filteredKbs.forEach((kb) => next.add(kb.id));
      return next;
    });
  };

  const handleSave = (
    name: string,
    description: string,
    embedModel: string,
    parserConfig: ParserConfigForm,
  ) => {
    if (!name.trim() || !embedModel) return;
    createMutation.mutate({ name, description, embedModel, parserConfig });
  };

  const handleSaveInfo = (name: string, description: string) => {
    if (!infoTarget) return;
    updateMutation.mutate({
      id: infoTarget.id,
      name,
      description,
    });
  };

  const saving = createMutation.isPending || updateMutation.isPending;

  const handleExport = async (kb: KnowledgeBase) => {
    try {
      // listKnowledgeItems 内部已自动翻页并返回全部条目；外层再按 page 循环
      // 会把第 1 页重复追加，导致导出重复数据。
      const items = await listKnowledgeItems({
        knowledge_base_id: kb.id,
        sort_by: 'created_at',
        order: 'asc',
      });

      const safeName =
        kb.name
          .replace(/[\\/:*?"<>|]/g, '_')
          .trim()
          .slice(0, 80) || 'knowledge-base';
      const payload = {
        format: 'ragbase.knowledge-base.v1',
        exportedAt: new Date().toISOString(),
        knowledgeBase: kb,
        knowledgeItems: items,
      };
      const blob = new Blob([JSON.stringify(payload, null, 2)], {
        type: 'application/json;charset=utf-8',
      });
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = `${safeName}.json`;
      document.body.appendChild(link);
      link.click();
      link.remove();
      URL.revokeObjectURL(url);
      toast(t('kb.list.exportSuccess', { name: kb.name }), 'success');
    } catch {
      toast(t('kb.list.exportFailed'), 'error');
    }
  };

  return (
    <div className="kb-list-page relative h-full overflow-hidden">
      <PageShell>
        {/* pt-3 而非 pt-6：页头是 flush 版（自身无内边距），标题行的上方留白
            全靠这里。标题 28 行高在 36 高的操作按钮行里垂直居中，会再下沉 4px，
            12 + 4 = 16，正好与其他页头的 padT 16 一致，全站标题上边距统一。 */}
        <div className="page-content page-scroll min-h-0 flex-1 overflow-y-auto px-4 pb-8 pt-3 sm:px-6 lg:px-10">
          <div className="kb-list-content w-full">
            <PageHeader
              variant="inline"
              flush
              className="w-full"
              leading={<SidebarToggle />}
              title={t('kb.title')}
              actions={
                <div className="kb-list-header__actions">
                  <UiButton
                    type="button"
                    onClick={() => setImportOpen(true)}
                    className="inline-flex h-9 cursor-pointer items-center gap-1.5 rounded-md border border-[var(--kb-card-border)] bg-[var(--kb-card-bg)] px-2.5 text-sm font-medium text-[var(--kb-text)] hover:border-[var(--color-accent-muted)]"
                  >
                    <Upload size={15} />
                    {t('kb.transfer.importEntry')}
                  </UiButton>
                  <UiButton
                    type="button"
                    onClick={() => setExportCenterOpen(true)}
                    className="inline-flex h-9 cursor-pointer items-center gap-1.5 rounded-md border border-[var(--kb-card-border)] bg-[var(--kb-card-bg)] px-2.5 text-sm font-medium text-[var(--kb-text)] hover:border-[var(--color-accent-muted)]"
                  >
                    <ArchiveRestore size={15} />
                    {t('kb.transfer.exportCenterEntry')}
                  </UiButton>
                  <UiButton
                    type="button"
                    onClick={handleToggleBatch}
                    aria-pressed={batchMode}
                    className={`inline-flex h-9 cursor-pointer items-center gap-1.5 rounded-md border px-2.5 text-sm font-medium transition-colors ${
                      batchMode
                        ? 'border-[var(--color-accent)] bg-[var(--color-accent)] text-white'
                        : 'border-[var(--color-accent-soft)] bg-[var(--kb-card-bg)] text-[var(--color-accent)] hover:bg-[var(--color-surface-hover)]'
                    }`}
                  >
                    <CheckSquare size={16} />
                    {t('kb.list.batch')}
                  </UiButton>
                  <UiButton
                    type="button"
                    onClick={() => setForm({ mode: 'create' })}
                    className="inline-flex h-9 cursor-pointer items-center gap-1.5 rounded-md border-none bg-[var(--color-accent)] px-2.5 text-sm font-medium text-white hover:bg-[var(--color-accent-hover)]"
                  >
                    <Plus size={15} strokeWidth={2.4} />
                    {t('kb.create')}
                  </UiButton>
                </div>
              }
            >
              <div className="kb-list-header__filters">
                <div className="kb-list-header__search">
                  <Search
                    size={16}
                    className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-[var(--kb-muted)]"
                  />
                  <UiInput
                    type="text"
                    value={query}
                    onChange={(event) => setQuery(event.target.value)}
                    placeholder={t('kb.list.searchPlaceholder')}
                    aria-label={t('kb.list.searchPlaceholder')}
                    className="h-9 w-full rounded-md border border-[var(--kb-card-border)] bg-[var(--kb-card-bg)] pl-8 pr-3 text-sm text-[var(--kb-text)] outline-none transition-colors placeholder:text-[var(--kb-muted)] focus:border-[var(--color-accent)]"
                  />
                </div>

                <FilterButton
                  prefix={t('kb.list.sort')}
                  value={sortLabel}
                  items={[
                    { key: 'update', label: t('kb.list.recent') },
                    { key: 'create', label: t('kb.list.oldest') },
                    { key: 'name', label: t('kb.list.name') },
                  ]}
                  onSelect={(key) => setSortKey(key as SortKey)}
                />
              </div>
            </PageHeader>

            <div className="mt-3 w-full">
              {isLoading ? (
                <LoadingState centered={true} />
              ) : filteredKbs.length === 0 ? (
                <div className="py-16">
                  <EmptyState
                    icon={<Database size={24} />}
                    title={
                      kbs.length === 0 ? t('kb.noKbs') : t('kb.list.noMatch')
                    }
                    description={
                      kbs.length === 0
                        ? t('kb.createDesc')
                        : t('kb.list.noMatchDesc')
                    }
                    action={
                      kbs.length === 0 ? (
                        <UiButton
                          type="button"
                          onClick={() => setForm({ mode: 'create' })}
                          className="inline-flex min-h-9 items-center gap-1.5 rounded-full border-none bg-[var(--color-accent)] px-4 text-sm font-medium text-[var(--color-text-on-accent)] transition-colors hover:bg-[var(--color-accent-hover)]"
                        >
                          <Plus size={14} />
                          {t('kb.create')}
                        </UiButton>
                      ) : (
                        <UiButton
                          type="button"
                          onClick={() => setQuery('')}
                          className="inline-flex min-h-9 items-center rounded-full border border-[var(--color-border)] bg-[var(--color-surface-raised)] px-4 text-sm font-medium text-[var(--color-text-secondary)] transition-colors hover:text-[var(--color-text-primary)]"
                        >
                          {t('common.clearFilters', {
                            defaultValue: '清除筛选',
                          })}
                        </UiButton>
                      )
                    }
                    centered={true}
                  />
                </div>
              ) : (
                <KbCardGrid
                  kbs={filteredKbs}
                  perKb={perKb}
                  batchMode={batchMode}
                  selected={selected}
                  onOpen={(kb) =>
                    navigate(`/knowledge-bases/${kb.id}?tab=dataset`)
                  }
                  onEdit={(kb) => setInfoTarget(kb)}
                  onExport={(kb) => void handleExport(kb)}
                  onExportArchive={setExportTarget}
                  onDelete={setDeleteTarget}
                  onToggleSelect={handleToggleSelect}
                />
              )}
            </div>
          </div>
        </div>
      </PageShell>

      {batchMode && (
        <div className="pointer-events-none absolute inset-x-0 bottom-3 z-40 flex justify-center px-3 sm:bottom-4">
          <div className="pointer-events-auto flex max-w-full items-center gap-2 overflow-x-auto rounded-xl border border-[var(--kb-card-border)] bg-[var(--kb-card-bg)] px-3 py-2 shadow-[var(--shadow-lg)] [scrollbar-width:none] sm:gap-3 sm:px-4">
            <UiButton
              type="button"
              onClick={handleSelectAll}
              aria-pressed={allSelected}
              className="inline-flex shrink-0 cursor-pointer items-center gap-2 whitespace-nowrap text-sm text-[var(--kb-text)]"
            >
              <span
                className={`flex h-4 w-4 items-center justify-center rounded border ${
                  allSelected
                    ? 'border-[var(--color-accent)] bg-[var(--color-accent)] text-white'
                    : 'border-[var(--kb-muted)] bg-transparent'
                }`}
              >
                {allSelected && (
                  <span className="text-2xs leading-none">✓</span>
                )}
              </span>
              {t('kb.list.selectAllFiltered')}
            </UiButton>
            <span className="shrink-0 whitespace-nowrap text-sm text-[var(--kb-muted)]">
              {t('kb.list.selected', { count: selected.size })}
            </span>
            <span className="mx-0.5 h-4 w-px shrink-0 bg-[var(--kb-card-border)]" />
            <UiButton
              type="button"
              disabled={selected.size === 0 || batchDeleteMutation.isPending}
              onClick={() => setBatchDeleteOpen(true)}
              className="inline-flex h-8 shrink-0 cursor-pointer items-center whitespace-nowrap rounded-sm border border-[var(--kb-card-border)] bg-[var(--kb-card-bg)] px-3 text-sm text-[var(--color-danger)] transition-colors hover:bg-[var(--kb-tag-bg)] disabled:cursor-not-allowed disabled:opacity-40"
            >
              {t('kb.list.batchDelete')}
            </UiButton>
          </div>
        </div>
      )}

      <KbPageDialogs
        form={form}
        infoTarget={infoTarget}
        deleteTarget={deleteTarget}
        modelsState={modelsState}
        saving={saving}
        onCloseForm={closeForm}
        onCloseInfo={() => setInfoTarget(null)}
        onSave={handleSave}
        onSaveInfo={handleSaveInfo}
        onDeleteCancel={() => setDeleteTarget(null)}
        onDeleteConfirm={() => {
          if (deleteTarget) deleteMutation.mutate(deleteTarget.id);
        }}
      />

      {exportTarget && (
        <KnowledgeExportModal
          open={true}
          kb={exportTarget}
          onClose={() => setExportTarget(null)}
        />
      )}
      <KnowledgeExportCenterModal
        open={exportCenterOpen}
        onClose={() => setExportCenterOpen(false)}
      />
      <KnowledgeImportPackageModal
        open={importOpen}
        onClose={() => setImportOpen(false)}
      />

      {batchDeleteOpen && (
        <ConfirmDialog
          title={t('kb.list.batchDelete')}
          message={t('kb.list.batchDeleteConfirm', { count: selected.size })}
          danger
          onCancel={() => setBatchDeleteOpen(false)}
          onConfirm={() => batchDeleteMutation.mutate(Array.from(selected))}
        />
      )}
    </div>
  );
}
