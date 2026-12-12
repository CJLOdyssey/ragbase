import { useMemo, useState } from 'react';
import { AppTag } from '@/components/common/app_tag';
import { BrandMark, Icon, TypeBadge } from './Icon';
import FilterMenu, { type FilterOption } from './FilterMenu';
import {
  MODEL_PURPOSES,
  PROVIDER_GROUP_ORDER,
  PURPOSE_LABEL,
  providerMeta,
  type ModelPurpose,
} from './meta';
import type { ModelRow } from './useModelCenter';
import ConfirmDialog from '@/components/shared/ConfirmDialog';
import UiButton from '@/ui/button';
import UiInput from '@/ui/input';

interface Props {
  rows: ModelRow[];
  loading: boolean;
  loadError: boolean;
  testingId: string | null;
  statusBusyId: string | null;
  busy: boolean;
  onAdd: () => void;
  onEdit: (row: ModelRow) => void;
  onDelete: (row: ModelRow) => void;
  onTest: (row: ModelRow) => void;
  onToggleEnabled: (row: ModelRow) => void;
  onRefresh: () => void;
  /** 打开凭据管理抽屉：密钥自身的运维入口，不随模型行走。 */
  onOpenVault: () => void;
}

export default function ModelsPane({
  rows,
  loading,
  loadError,
  testingId,
  statusBusyId,
  busy,
  onAdd,
  onEdit,
  onDelete,
  onTest,
  onToggleEnabled,
  onRefresh,
  onOpenVault,
}: Props) {
  const [query, setQuery] = useState('');
  const [purpose, setPurpose] = useState<'all' | ModelPurpose>('all');
  const [providerFilter, setProviderFilter] = useState('all');
  const [keyFilter, setKeyFilter] = useState('all');
  const [status, setStatus] = useState<'all' | 'enabled' | 'disabled'>('all');
  const [pendingDelete, setPendingDelete] = useState<ModelRow | null>(null);

  // 供应商分组完全沿用项目原有分类（PROVIDER_GROUP_ORDER / providerMeta().group）。
  const providerOptions = useMemo<FilterOption[]>(() => {
    const found = new Map<string, string>();
    rows.forEach((row) => {
      const meta = providerMeta(row.provider, row.providerLabel);
      if (!found.has(meta.key)) found.set(meta.key, meta.label);
    });
    const items = PROVIDER_GROUP_ORDER.flatMap((group) =>
      Array.from(found.entries())
        .filter(([key]) => providerMeta(key).group === group)
        .map(([key, label]) => ({
          value: key,
          label,
          group,
          brandProvider: key,
        })),
    );
    return [{ value: 'all', label: '全部供应商' }, ...items];
  }, [rows]);

  // 密钥筛选：多把钥匙时才出现，单把钥匙下它只是噪音。
  const keyOptions = useMemo<FilterOption[]>(() => {
    const found = new Map<string, string>();
    rows.forEach((row) => {
      if (!found.has(row.keyId)) found.set(row.keyId, row.keyLabel);
    });
    return [
      { value: 'all', label: '全部密钥' },
      ...Array.from(found, ([value, label]) => ({ value, label })),
    ];
  }, [rows]);

  const typeOptions = useMemo<FilterOption[]>(    () => [
      { value: 'all', label: '全部类型' },
      ...MODEL_PURPOSES.map((item) => ({
        value: item.value,
        label: item.label,
      })),
    ],
    [],
  );

  const statusOptions = useMemo<FilterOption[]>(
    () => [
      { value: 'all', label: '全部状态' },
      { value: 'enabled', label: '已启用' },
      { value: 'disabled', label: '已禁用' },
    ],
    [],
  );

  const visible = useMemo(() => {
    const keyword = query.trim().toLowerCase();
    return rows.filter((row) => {
      if (purpose !== 'all' && row.purpose !== purpose) return false;
      if (status === 'enabled' && !row.enabled) return false;
      if (status === 'disabled' && row.enabled) return false;
      if (keyFilter !== 'all' && row.keyId !== keyFilter) return false;
      if (
        providerFilter !== 'all' &&
        providerMeta(row.provider, row.providerLabel).key !== providerFilter
      )
        return false;
      if (!keyword) return true;
      return [row.model, row.providerLabel, row.keyLabel, PURPOSE_LABEL[row.purpose]]
        .join(' ')
        .toLowerCase()
        .includes(keyword);
    });
  }, [keyFilter, providerFilter, purpose, query, rows, status]);

  const filtering =
    Boolean(query.trim()) ||
    providerFilter !== 'all' ||
    keyFilter !== 'all' ||
    purpose !== 'all' ||
    status !== 'all';

  const clearFilters = () => {
    setQuery('');
    setProviderFilter('all');
    setKeyFilter('all');
    setPurpose('all');
    setStatus('all');
  };

  return (
    <>
      <section className="v6-view" id="viewList" data-pane="models">
      <div className="v7-toolbar">
        <div className="v7-search">
          <Icon name="i-search" className="i-13" />
          <UiInput
            type="text"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder="根据模型名搜索"
            aria-label="根据模型名搜索"
            autoComplete="off"
          />
        </div>
        <FilterMenu
          label="模型提供商"
          showLabel={false}
          className="mc-provider-filter"
          value={providerFilter}
          options={providerOptions}
          onChange={setProviderFilter}
          searchable
          searchPlaceholder="搜索供应商"
          reserveMark
        />
        {keyOptions.length > 2 && (
          <FilterMenu
            label="密钥"
            showLabel={false}
            className="mc-key-filter"
            value={keyFilter}
            options={keyOptions}
            onChange={setKeyFilter}
            searchable
            searchPlaceholder="搜索密钥"
          />
        )}
        <FilterMenu
          label="模型类型"
          showLabel={false}
          className="mc-type-filter"
          value={purpose}
          options={typeOptions}
          onChange={(value) => setPurpose(value as 'all' | ModelPurpose)}
        />
        <FilterMenu
          label="状态"
          showLabel={false}
          className="mc-status-filter"
          value={status}
          options={statusOptions}
          onChange={(value) =>
            setStatus(value as 'all' | 'enabled' | 'disabled')
          }
        />
        <UiButton
          type="button"
          className="mc-btn-ghost"
          onClick={onOpenVault}
          title="集中管理密钥：重命名、启停、测试连通、删除"
        >
          <Icon name="i-key-round" className="i-16" />
          凭据管理
        </UiButton>
        <UiButton
          type="button"
          className="mc-btn-primary v6-add"
          onClick={onAdd}
        >
          <Icon name="i-plus" className="i-16" />
          添加模型
        </UiButton>
      </div>

      <div className="v6-list-wrap">
        <div className="v6-list">
          <div className="v7-cols" id="listCols">
            <span>模型</span>
            <span>密钥</span>
            <span>供应商</span>
            <span>模型类型</span>
            <span>状态</span>
            <span>操作</span>
          </div>

          {loading ? (
            <div className="v6-empty">
              <Icon name="i-loader" className="i-14 animate-spin" />
              <span>正在读取模型…</span>
            </div>
          ) : loadError ? (
            <div className="v6-empty">
              <Icon name="i-alert" className="i-14" />
              <span>模型清单读取失败，请重试</span>
              <UiButton type="button" className="v6-mini" onClick={onRefresh}>
                重新加载
              </UiButton>
            </div>
          ) : visible.length ? (
            visible.map((row) => (
              <div className="v6-row" key={row.id}>
                <div className="v6-row-main">
                  <BrandMark
                    provider={row.provider}
                    label={row.providerLabel}
                    size={18}
                  />
                  <span className="v6-row-name" title={row.model}>
                    {row.model}
                  </span>
                </div>
                <div className="v6-row-key" title={`${row.keyLabel}${row.keyTail ? ` ····${row.keyTail}` : ''}`}>
                  <span className="v6-row-key-name">{row.keyLabel}</span>
                </div>
                <div className="v6-row-provider" title={row.providerLabel}>
                  {row.providerLabel}
                </div>
                <div className="v6-row-meta">
                  <TypeBadge
                    purpose={row.purpose}
                    label={PURPOSE_LABEL[row.purpose]}
                  />
                </div>
                <div className="v6-row-status">
                  <UiButton
                    type="button"
                    className={`v6-status-btn ${
                      row.enabled ? 'is-on' : 'is-off'
                    }`}
                    aria-label={`${row.enabled ? '禁用' : '启用'} ${
                      row.model
                    }`}
                    aria-pressed={row.enabled}
                    title={row.enabled ? '点击禁用该模型' : '点击启用该模型'}
                    disabled={statusBusyId === row.id}
                    onClick={() => onToggleEnabled(row)}
                  >
                    <AppTag
                      className={`v6-status-tag ${
                        row.enabled ? 'is-on' : 'is-off'
                      }`}
                    >
                      <span className="v6-status-dot" aria-hidden="true" />
                      {row.enabled ? '已启用' : '已禁用'}
                    </AppTag>
                  </UiButton>
                </div>
                <div className="v6-row-ops">
                  <UiButton
                    type="button"
                    className="v6-icon"
                    title="编辑"
                    aria-label={`编辑 ${row.model}`}
                    onClick={() => onEdit(row)}
                  >
                    <Icon name="i-pencil" />
                  </UiButton>
                  <UiButton
                    type="button"
                    className="v6-icon"
                    title="测试"
                    aria-label={`测试 ${row.model}`}
                    disabled={testingId === row.id}
                    onClick={() => onTest(row)}
                  >
                    <Icon name="i-link" className="i-14" />
                  </UiButton>
                  <UiButton
                    type="button"
                    className="v6-icon is-danger"
                    title="删除"
                    aria-label={`删除 ${row.model}`}
                    disabled={busy}
                    onClick={() => setPendingDelete(row)}
                  >
                    <Icon name="i-trash" />
                  </UiButton>
                </div>
              </div>
            ))
          ) : (
            <div className="v6-empty">
              <Icon name="i-key-round" className="i-14" />
              <span>
                {filtering
                  ? '没有匹配的模型，换个关键词、供应商、类型或状态'
                  : '还没有接入任何模型'}
              </span>
              {filtering && (
                <UiButton
                  type="button"
                  className="v6-mini"
                  onClick={clearFilters}
                >
                  清除筛选
                </UiButton>
              )}
              {!filtering && (
                <UiButton type="button" className="v6-mini" onClick={onAdd}>
                  添加模型
                </UiButton>
              )}
            </div>
          )}
        </div>
      </div>
      </section>

      {pendingDelete && (
        <ConfirmDialog
          title="删除模型"
          message={
            pendingDelete.keyModelCount > 1
              ? `确定要删除「${pendingDelete.model}」吗？删除后仅从密钥「${pendingDelete.keyLabel}」中移除该模型，该密钥下其余 ${pendingDelete.keyModelCount - 1} 个模型不受影响。`
              : `确定要删除「${pendingDelete.model}」吗？它是密钥「${pendingDelete.keyLabel}${
                  pendingDelete.keyTail ? ` ····${pendingDelete.keyTail}` : ''
                }」下的最后一个模型，删除后该密钥也会一并移除，且不可恢复。`
          }
          confirmLabel="删除"
          danger
          width={420}
          onConfirm={() => {
            const row = pendingDelete;
            setPendingDelete(null);
            onDelete(row);
          }}
          onCancel={() => setPendingDelete(null)}
        />
      )}
    </>
  );
}
