import { useMemo, useState } from 'react';
import type { KeyItem } from '@/data/keys';
import ConfirmDialog from '@/components/shared/ConfirmDialog';
import UiButton from '@/ui/button';
import UiInput from '@/ui/input';
import { Icon } from './Icon';
import { keyTail, normalizeProvider, providerLabel } from './meta';
import './key_vault.css';

type Segment = 'all' | 'enabled' | 'disabled';

interface Props {
  keys: KeyItem[];
  keyBusyId: string | null;
  keyTestingId: string | null;
  onClose: () => void;
  onRename: (id: string, label: string) => Promise<void>;
  onToggleActive: (key: KeyItem, nextActive: boolean) => void;
  onDelete: (key: KeyItem) => void;
  onTest: (key: KeyItem) => void;
}

const labelOf = (key: KeyItem) => key.label?.trim() || '未命名密钥';

/** ISO 时间转 YYYY-MM-DD；解析不出来就原样返回，不显示 Invalid Date。 */
function formatDate(value: string | null): string {
  if (!value) return '—';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value.slice(0, 10);
  return date.toISOString().slice(0, 10);
}

/**
 * 凭据管理抽屉：模型页内的密钥运维入口，不占一级 Tab。
 *
 * 只做密钥自身的属性（名称、启停、连通、删除），模型绑定关系仍在
 * 新建/编辑模型弹窗里处理 —— 两个入口各管一件事，避免「在编辑模型时
 * 顺手改密钥」造成「只改当前模型」的误解。
 */
/** 列表过滤：关键字命中名称 / 供应商 / 模型名，状态按分段走。 */
function filterKeys(
  keys: KeyItem[],
  query: string,
  segment: Segment,
): KeyItem[] {
  const keyword = query.trim().toLowerCase();
  return keys.filter((key) => {
    if (segment === 'enabled' && !key.is_active) return false;
    if (segment === 'disabled' && key.is_active) return false;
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

/**
 * 单条密钥行。抽成独立组件是为了让主抽屉函数保持低复杂度，
 * 同时把「行级忙碌/测试中」的呈现细节关在一处。
 */
function KeyVaultRow({
  item,
  busy,
  testing,
  onRename,
  onToggleActive,
  onDelete,
  onTest,
}: {
  item: KeyItem;
  busy: boolean;
  testing: boolean;
  onRename: (key: KeyItem) => void;
  onToggleActive: (key: KeyItem, nextActive: boolean) => void;
  onDelete: (key: KeyItem) => void;
  onTest: (key: KeyItem) => void;
}) {
  const name = labelOf(item);
  const tail = keyTail(item.key_masked);
  const count = item.models?.length || 0;
  return (
    <div className="kv-row">
      <div className="kv-cell-name">
        <span className="kv-name" title={name}>
          {name}
        </span>
        <span className="kv-tail">
          {tail === '····' ? '密钥不可解密' : `····${tail}`}
        </span>
      </div>
      <div className="kv-cell-provider" title={item.provider}>
        {providerLabel(item.provider, item.provider)}
      </div>
      <div className="kv-cell-status">
        <UiButton
          type="button"
          className={`kv-status ${item.is_active ? 'is-on' : 'is-off'}`}
          aria-pressed={item.is_active}
          aria-label={`${item.is_active ? '禁用' : '启用'}密钥 ${name}`}
          title={
            item.is_active
              ? '点击禁用：关联模型将无法调用'
              : '点击启用：恢复关联模型调用'
          }
          disabled={busy}
          onClick={() => onToggleActive(item, !item.is_active)}
        >
          <span className="kv-dot" aria-hidden="true" />
          {item.is_active ? '已启用' : '已禁用'}
        </UiButton>
      </div>
      <div className="kv-cell-count" title={`该密钥下共 ${count} 个模型`}>
        {count}
      </div>
      <div className="kv-cell-date">{formatDate(item.created_at)}</div>
      <div className="kv-cell-ops">
        <UiButton
          type="button"
          className="kv-icon-btn"
          title="重命名"
          aria-label={`重命名密钥 ${name}`}
          disabled={busy}
          onClick={() => onRename(item)}
        >
          <Icon name="i-pencil" />
        </UiButton>
        <UiButton
          type="button"
          className="kv-icon-btn"
          title="测试密钥连通性"
          aria-label={`测试密钥 ${name}`}
          disabled={testing}
          onClick={() => onTest(item)}
        >
          <Icon
            name={testing ? 'i-loader' : 'i-link'}
            className={testing ? 'i-14 animate-spin' : 'i-14'}
          />
        </UiButton>
        <UiButton
          type="button"
          className="kv-icon-btn is-danger"
          title="删除密钥"
          aria-label={`删除密钥 ${name}`}
          disabled={busy}
          onClick={() => onDelete(item)}
        >
          <Icon name="i-trash" />
        </UiButton>
      </div>
    </div>
  );
}

export default function KeyVaultDrawer({
  keys,
  keyBusyId,
  keyTestingId,
  onClose,
  onRename,
  onToggleActive,
  onDelete,
  onTest,
}: Props) {
  const [query, setQuery] = useState('');
  const [segment, setSegment] = useState<Segment>('all');
  const [renaming, setRenaming] = useState<KeyItem | null>(null);
  const [renameValue, setRenameValue] = useState('');
  const [renameNotice, setRenameNotice] = useState('');
  const [renameBusy, setRenameBusy] = useState(false);
  const [pendingDelete, setPendingDelete] = useState<KeyItem | null>(null);

  const visible = useMemo(
    () => filterKeys(keys, query, segment),
    [keys, query, segment],
  );

  const enabledCount = keys.filter((key) => key.is_active).length;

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
    <div
      className="kv-mask"
      role="presentation"
      onClick={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <aside
        className="kv-drawer"
        role="dialog"
        aria-modal="true"
        aria-labelledby="kv-title"
      >
        <header className="kv-head">
          <div className="kv-head-text">
            <h2 className="kv-title" id="kv-title">
              凭据管理
            </h2>
            <p className="kv-sub">
              密钥名称为全局别名，重命名后所有关联模型同步显示新名称。
            </p>
          </div>
          <UiButton
            type="button"
            className="kv-icon-btn"
            aria-label="关闭凭据管理"
            onClick={onClose}
          >
            <Icon name="i-x" />
          </UiButton>
        </header>

        <div className="kv-tools">
          <div className="kv-search">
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
          <div className="kv-seg" role="tablist" aria-label="密钥状态筛选">
            {(
              [
                ['all', '全部'],
                ['enabled', '启用中'],
                ['disabled', '已禁用'],
              ] as Array<[Segment, string]>
            ).map(([value, label]) => (
              <UiButton
                key={value}
                type="button"
                role="tab"
                aria-selected={segment === value}
                className={`kv-seg-btn ${segment === value ? 'is-on' : ''}`}
                onClick={() => setSegment(value)}
              >
                {label}
              </UiButton>
            ))}
          </div>
        </div>

        <div className="kv-table">
          <div className="kv-cols">
            <span>密钥</span>
            <span className="kv-col-provider">供应商</span>
            <span>状态</span>
            <span className="kv-col-count">关联模型</span>
            <span className="kv-col-date">创建时间</span>
            <span className="kv-col-ops">操作</span>
          </div>

          {visible.length ? (
            visible.map((key) => (
              <KeyVaultRow
                key={key.id}
                item={key}
                busy={keyBusyId === key.id}
                testing={keyTestingId === key.id}
                onRename={startRename}
                onToggleActive={onToggleActive}
                onDelete={setPendingDelete}
                onTest={onTest}
              />
            ))
          ) : (
            <div className="kv-empty">
              <Icon name="i-key-round" className="i-14" />
              <span>
                {keys.length
                  ? '没有匹配的密钥，换个关键词或状态'
                  : '还没有任何密钥，去「添加模型」录入第一条'}
              </span>
            </div>
          )}
        </div>

        <footer className="kv-foot">
          共 {keys.length} 把密钥 · 启用中 {enabledCount} 把
        </footer>
      </aside>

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
    </div>
  );
}
