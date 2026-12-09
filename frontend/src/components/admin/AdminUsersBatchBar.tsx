import { useEffect, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import { ChevronDown, Loader2 } from '@/components/icons/modules';
import UiButton from '@/ui/button';
import { useTranslation } from 'react-i18next';

/** 一个批量动作的描述；加新动作只需往列表里加一项，不用改组件结构。 */
export interface BatchAction {
  id: string;
  label: string;
  icon?: ReactNode;
  /** 破坏性动作（停用 / 删除）用危险色。 */
  danger?: boolean;
  disabled?: boolean;
  onRun: () => void;
}

export interface AdminUsersBatchBarProps {
  selectedCount: number;
  /** 任一动作执行中时禁用整个动作区，避免重复提交。 */
  busy?: boolean;
  actions: BatchAction[];
  onClearSelection: () => void;
}

/**
 * 选中后浮出的底部批量条。
 *
 * 形态借鉴知识库页的浮动条（动作与列表分离、横向可扩），但保留表格常驻复选框：
 * 勾选即出现，不需要先点「批量管理」进入模式，少一次点击。
 * 动作数量为 1 时直接给按钮；≥2 时收进「批量操作」下拉，避免一排危险按钮贴着误触。
 */
export default function AdminUsersBatchBar({
  selectedCount,
  busy = false,
  actions,
  onClearSelection,
}: AdminUsersBatchBarProps) {
  const { t } = useTranslation();
  const [open, setOpen] = useState(false);
  const menuRef = useRef<HTMLDivElement | null>(null);

  // 点击外部 / Esc 收起下拉；选中数归零时组件卸载，状态自然重置。
  useEffect(() => {
    if (!open) return;
    const onPointerDown = (event: MouseEvent) => {
      if (!menuRef.current?.contains(event.target as Node)) setOpen(false);
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setOpen(false);
    };
    document.addEventListener('mousedown', onPointerDown);
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('mousedown', onPointerDown);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [open]);

  if (selectedCount === 0) return null;

  const single = actions.length === 1;
  const only = actions[0];
  // 危险动作在工具栏里用描边而非实心红：实心强调色留给页头「新建用户」和确认弹窗。
  const dangerOutline =
    '!border-[color-mix(in_srgb,var(--color-danger-strong)_32%,transparent)] !text-[var(--color-danger-strong)] hover:!bg-[color-mix(in_srgb,var(--color-danger-strong)_8%,transparent)]';

  return (
    <div
      className="pointer-events-none absolute inset-x-0 bottom-3 z-[var(--z-overlay)] flex justify-center px-3 sm:bottom-4"
      data-testid="admin-users-batch-bar"
    >
      <div className="pointer-events-auto flex max-w-[calc(100vw-24px)] flex-wrap items-center justify-center gap-2 rounded-[var(--radius-card)] border border-[var(--color-border)] bg-[var(--color-surface-elevated)] px-3 py-2 shadow-[var(--shadow-elevated)] sm:gap-3 sm:px-4">
        <span className="whitespace-nowrap text-[12px] font-medium tabular-nums text-[var(--color-text-secondary)]">
          {t('admin.users.batchSelected', { count: selectedCount })}
        </span>
        <UiButton
          variant="ghost"
          size="sm"
          disabled={busy}
          onClick={onClearSelection}
          className="tap-target sm:min-h-0 sm:min-w-0"
        >
          {t('admin.users.clearSelection')}
        </UiButton>
        <span
          aria-hidden
          className="h-4 w-px shrink-0 bg-[var(--color-border-subtle)]"
        />

        {single && only ? (
          <UiButton
            variant="secondary"
            size="sm"
            loading={busy}
            disabled={Boolean(only.disabled)}
            leadingIcon={
              busy ? <Loader2 size={14} className="animate-spin" /> : only.icon
            }
            onClick={only.onRun}
            className={`tap-target sm:min-h-0 sm:min-w-0 ${dangerOutline}`}
          >
            {only.label}
          </UiButton>
        ) : (
          <div className="relative" ref={menuRef}>
            <UiButton
              variant="secondary"
              size="sm"
              loading={busy}
              disabled={busy}
              aria-haspopup="menu"
              aria-expanded={open}
              onClick={() => setOpen((value) => !value)}
              leadingIcon={
                busy ? <Loader2 size={14} className="animate-spin" /> : undefined
              }
              trailingIcon={<ChevronDown size={14} />}
              className={`tap-target min-w-[112px] sm:min-h-0 ${dangerOutline}`}
            >
              {t('admin.users.batchMenu')}
            </UiButton>
            {open ? (
              <div
                role="menu"
                className="absolute bottom-full right-0 z-[var(--z-modal)] mb-1.5 w-full min-w-max overflow-hidden rounded-[var(--radius-card)] border border-[var(--color-border)] bg-[var(--color-surface-elevated)] py-1 shadow-[var(--shadow-elevated)]"
              >
                {actions.map((action) => (
                  <UiButton
                    key={action.id}
                    variant="unstyled"
                    role="menuitem"
                    disabled={action.disabled || busy}
                    onClick={() => {
                      setOpen(false);
                      action.onRun();
                    }}
                    className={`tap-target flex h-8 w-full items-center gap-2 px-3 text-left text-[13px] transition-colors sm:min-h-0 sm:min-w-0 disabled:cursor-not-allowed disabled:opacity-40 ${
                      action.danger
                        ? 'text-[var(--color-danger-strong)] hover:bg-[color-mix(in_srgb,var(--color-danger-strong)_10%,transparent)]'
                        : 'text-[var(--color-text-primary)] hover:bg-[var(--color-surface-hover)]'
                    }`}
                  >
                    {action.icon}
                    {action.label}
                  </UiButton>
                ))}
              </div>
            ) : null}
          </div>
        )}
      </div>
    </div>
  );
}
