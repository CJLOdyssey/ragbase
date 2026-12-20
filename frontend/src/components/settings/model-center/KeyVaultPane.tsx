import { useMemo, useState } from 'react';
import type { KeyItem } from '@/data/keys';
import { AppTag } from '@/components/common/app_tag';
import ConfirmDialog from '@/components/shared/ConfirmDialog';
import FilterMenu, { type FilterOption } from '@/components/shared/FilterMenu';
import UiButton from '@/ui/button';
import UiInput from '@/ui/input';
import { Icon } from './Icon';
import {
  PROVIDER_GROUP_ORDER,
  keyTail,
  normalizeProvider,
  providerLabel,
  providerMeta,
} from './meta';
import './key_vault.css';

type Segment = 'all' | 'enabled' | 'disabled';

const segmentOptions: FilterOption[] = [
  { value: 'all', label: '全部状态' },
  { value: 'enabled', label: '启用中' },
  { value: 'disabled', label: '已禁用' },
];

interface Props {
  keys: KeyItem[];
  keyBusyId: string | null;
  keyTestingId: string | null;
  onRename: (id: string, label: string) => Promise<void>;
  onToggleActive: (key: KeyItem, nextActive: boolean) => void;
  onDelete: (key: KeyItem) => void;
  onTest: (key: KeyItem) => void;
}

const labelOf = (key: KeyItem) => key.label?.trim() || '未命名密钥';

/** ISO 时间转 YYYY-MM-DD；解析不出来就原样返回。 */
function formatDate(value: string | null): string {
  if (!value) return '—';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value.slice(0, 10);
  return date.toISOString().slice(0, 10);
}

/** 列表过滤：关键字命中名称 / 供应商 / 模型名，状态与供应商按筛选走。 */
function filterKeys(
  keys: KeyItem[],
  query: string,
  segment: Segment,
  providerFilter: string,
): KeyItem[] {
  const keyword = query.trim().toLowerCase();
  return keys.filter((key) => {
    if (segment === 'enabled' && !key.is_active) return false;
    if (segment === 'disabled' && key.is_active) return false;
    if (
      providerFilter !== 'all' &&
      providerMeta(key.provider, key.provider).key !== providerFilter
    )
      return false;
    if (!keyword) return true;
    return [labelOf(key), key.provider, ...(key.models || [])]
      .join(' ')
      .toLowerCase()
      .includes(keyword);
  });
}

/** 同供应商下重名校验：只做提示，不阻断（后端未设唯一约束）。 */
function hasDuplicateName(
  keys: KeyItem[],
  target: KeyItem | null,
  value: string,
): boolean {
  if (!target) return false;
  const name = value.trim().toLowerCase();
  if (!name) return false;
  return keys.some(
    (key) =>
      key.id !== target.id &&
      normalizeProvider(key.provider) === normalizeProvider(target.provider) &&
      labelOf(key).toLowerCase() === name,
  );
}

export default function KeyVaultPane({
  keys,
  keyBusyId,
  keyTestingId,
  onRename,
  onToggleActive,
  onDelete,
  onTest,
}: Props) {
  const [query, setQuery] = useState('');
  const [providerFilter, setProviderFilter] = useState('all');
  const [segment, setSegment] = useState<Segment>('all');
  const [renaming, setRenaming] = useState<KeyItem | null>(null);
  const [renameValue, setRenameValue] = useState('');
  const [renameNotice, setRenameNotice] = useState('');
  const [renameBusy, setRenameBusy] = useState(false);
  const [pendingDelete, setPendingDelete] = useState<KeyItem | null>(null);

  // 供应商分组与模型页完全同一口径：PROVIDER_GROUP_ORDER + providerMeta().group。
  const providerOptions = useMemo<FilterOption[]>(() => {
    const found = new Map<string, string>();
    keys.forEach((key) => {
      const meta = providerMeta(key.provider, key.provider);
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
  }, [keys]);

  const visible = useMemo(
    () => filterKeys(keys, query, segment, providerFilter),
    [keys, query, segment, providerFilter],
  );

  const startRename = (key: KeyItem) => {
    setRenaming(key);
    setRenameValue(labelOf(key));
    setRenameNotice('');
  };

  const closeRename = () => {
    setRenaming(null);
    setRenameValue('');
    setRenameNotice('');
  };

  const duplicateName = hasDuplicateName(keys, renaming, renameValue);

  const commitRename = async () => {
    if (!renaming) return;
    const name = renameValue.trim();
    if (!name) {
      setRenameNotice('请输入密钥名称');
      return;
    }
    if (name.length > 64) {
      setRenameNotice('密钥名称不能超过 64 个字符');
      return;
    }
    if (name === labelOf(renaming)) {
      closeRename();
      return;
    }
    setRenameBusy(true);
    try {
      await onRename(renaming.id, name);
      closeRename();
    } catch (error) {
      setRenameNotice(
        error instanceof Error && error.message
          ? error.message
          : '重命名失败，请重试',
      );
    } finally {
      setRenameBusy(false);
    }
  };

  return (
    <section className="rb-view" id="paneCred" data-pane="credential">
      <div className="rb-toolbar">
        <div className="rb-search">
          <Icon name="i-search" className="i-13" />
          <UiInput
            type="text"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder="搜索密钥名称、供应商或模型"
            aria-label="搜索密钥"
            autoComplete="off"
          />
        </div>
        <FilterMenu
          label="供应商"
          showLabel={false}
          className="mc-provider-filter"
          value={providerFilter}
          options={providerOptions}
          onChange={setProviderFilter}
          searchable
          searchPlaceholder="搜索供应商"
          reserveMark
        />
        <FilterMenu
          label="状态"
          showLabel={false}
          className="mc-status-filter"
          value={segment}
          options={segmentOptions}
          onChange={(value) => setSegment(value as Segment)}
        />
      </div>

      <div className="rb-list-wrap">
        <div className="rb-list">
          <div className="rb-cols" id="credCols">
            <span>名称</span>
            <span>API KEY</span>
            <span>供应商</span>
            <span>状态</span>
            <span>关联模型</span>
            <span>创建时间</span>
            <span>操作</span>
          </div>

          {visible.length ? (
            visible.map((key) => {
              const name = labelOf(key);
              const tail = keyTail(key.key_masked);
              const count = key.models?.length || 0;
              return (
                <div className="rb-row kv-row" key={key.id}>
                  <div className="rb-row-main">
                    <span className="rb-row-name" title={name}>
                      {name}
                    </span>
                  </div>
                  <div className="kv-mask-cell" title={key.key_masked || undefined}>
                    {tail === '····' ? '密钥不可解密' : tail}
                  </div>
                  <div className="rb-row-key">
                    <span title={key.provider}>
                      {providerLabel(key.provider, key.provider)}
                    </span>
                  </div>
                  <div className="rb-row-status">
                    <UiButton
                      type="button"
                      className={`rb-status-btn ${
                        key.is_active ? 'is-on' : 'is-off'
                      }`}
                      aria-label={`${key.is_active ? '禁用' : '启用'}密钥 ${name}`}
                      aria-pressed={key.is_active}
                      title={
                        key.is_active
                          ? '点击禁用：关联模型将无法调用'
                          : '点击启用：恢复关联模型调用'
                      }
                      disabled={keyBusyId === key.id}
                      onClick={() => onToggleActive(key, !key.is_active)}
                    >
                      <AppTag
                        className={`rb-status-tag ${
                          key.is_active ? 'is-on' : 'is-off'
                        }`}
                      >
                        <span className="rb-status-dot" aria-hidden="true" />
                        {key.is_active ? '已启用' : '已禁用'}
                      </AppTag>
                    </UiButton>
                  </div>
                  <div className="rb-row-meta">
                    <span className="kv-count-num">{count}</span>
                  </div>
                  <div className="rb-row-meta kv-date-cell">
                    <span>{formatDate(key.created_at)}</span>
                  </div>
                  <div className="rb-row-ops">
                    <UiButton
                      type="button"
                      className="rb-icon"
                      title="重命名"
                      aria-label={`重命名密钥 ${name}`}
                      disabled={keyBusyId === key.id}
                      onClick={() => startRename(key)}
                    >
                      <Icon name="i-pencil" />
                    </UiButton>
                    <UiButton
                      type="button"
                      className="rb-icon"
                      title="测试密钥连通性"
                      aria-label={`测试密钥 ${name}`}
                      disabled={keyTestingId === key.id}
                      onClick={() => onTest(key)}
                    >
                      <Icon
                        name={keyTestingId === key.id ? 'i-loader' : 'i-link'}
                        className={keyTestingId === key.id ? 'i-14 animate-spin' : 'i-14'}
                      />
                    </UiButton>
                    <UiButton
                      type="button"
                      className="rb-icon is-danger"
                      title="删除密钥"
                      aria-label={`删除密钥 ${name}`}
                      disabled={keyBusyId === key.id}
                      onClick={() => setPendingDelete(key)}
                    >
                      <Icon name="i-trash" />
                    </UiButton>
                  </div>
                </div>
              );
            })
          ) : (
            <div className="rb-empty">
              <Icon name="i-key-round" className="i-14" />
              <span>
                {keys.length
                  ? '没有匹配的密钥，换个关键词或状态'
                  : '还没有任何密钥，去「模型」页录入第一条'}
              </span>
            </div>
          )}
        </div>
      </div>

      {renaming && (
        <div
          className="kv-modal-mask"
          role="presentation"
          onClick={(event) => {
            if (event.target === event.currentTarget) closeRename();
          }}
        >
          <div
            className="kv-modal"
            role="dialog"
            aria-modal="true"
            aria-labelledby="kv-rename-title"
          >
            <h3 className="kv-modal-title" id="kv-rename-title">
              重命名密钥
            </h3>
            <p className="kv-modal-desc">
              当前有 <b>{renaming.models?.length || 0}</b> 个模型绑定这把密钥。
              密钥名称是全局别名，改名后这些模型展示的密钥名称会一并更新，
              但不会影响它们调用的凭证。
            </p>
            <UiInput
              className="kv-input"
              type="text"
              value={renameValue}
              maxLength={64}
              autoFocus
              aria-label="新密钥名称"
              onChange={(event) => setRenameValue(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === 'Enter') {
                  event.preventDefault();
                  void commitRename();
                } else if (event.key === 'Escape') {
                  event.preventDefault();
                  closeRename();
                }
              }}
            />
            {renameNotice || duplicateName ? (
              <p
                className={`kv-modal-hint ${renameNotice ? 'is-error' : 'is-warn'}`}
                aria-live="polite"
              >
                {renameNotice || '同供应商下已有同名密钥，建议换一个名称'}
              </p>
            ) : null}
            <div className="kv-modal-ops">
              <UiButton
                type="button"
                className="kv-btn is-quiet"
                onClick={closeRename}
              >
                取消
              </UiButton>
              <UiButton
                type="button"
                className="kv-btn is-primary"
                disabled={renameBusy}
                onClick={() => void commitRename()}
              >
                {renameBusy ? '保存中…' : '确认改名'}
              </UiButton>
            </div>
          </div>
        </div>
      )}

      {pendingDelete && (
        <ConfirmDialog
          title="删除密钥"
          message={
            pendingDelete.models?.length
              ? `确定删除密钥「${labelOf(pendingDelete)}」吗？它下面还有 ${pendingDelete.models.length} 个模型，删除后这些模型与调用记录将一并失效，且不可恢复。若只是想临时停用，请改用「禁用」。`
              : `确定删除密钥「${labelOf(pendingDelete)}」吗？该密钥下没有模型，删除后不可恢复。`
          }
          confirmLabel="删除密钥"
          danger
          width={440}
          onConfirm={() => {
            const key = pendingDelete;
            setPendingDelete(null);
            onDelete(key);
          }}
          onCancel={() => setPendingDelete(null)}
        />
      )}
    </section>
  );
}
