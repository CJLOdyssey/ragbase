import { Fragment, useEffect, useRef } from 'react';
import { createPortal } from 'react-dom';
import ActionSheet, { type ActionSheetItem } from '../shared/ActionSheet';
import {
  Eye,
  KeyRound,
  Pencil,
  Power,
  Trash2,
} from '@/components/icons/modules';
import type { AdminUser } from '@/data/admin_users';
import UiButton from '@/ui/button';
import { useTranslation } from 'react-i18next';
import { useIsMobile } from '../../hooks/useMediaQuery';
import { getUserDisplayIdentity } from './userFormat';

export interface UserActionSheetProps {
  user: AdminUser | null;
  /** 触发按钮的视口矩形；桌面端据此把菜单锚在行内，移动端忽略。 */
  anchor?: DOMRect | null;
  onClose: () => void;
  onEditRole: (user: AdminUser) => void;
  onToggleStatus: (user: AdminUser) => void;
  onResetPassword: (user: AdminUser) => void;
  onView: (user: AdminUser) => void;
  onDelete: (user: AdminUser) => void;
}

const MENU_WIDTH = 184;
const ITEM_HEIGHT = 32;
const MENU_PADDING = 5;
const SEPARATOR_HEIGHT = 9;
const MENU_TITLE_HEIGHT = 22;
const ANCHOR_GAP = 6;
const VIEWPORT_MARGIN = 8;

/** 菜单几何：优先向下展开，下方放不下且上方够高时翻到按钮上方；右边缘与触发按钮对齐。 */
function menuPosition(anchor: DOMRect, itemCount: number, showTitle: boolean) {
  const height =
    (showTitle ? MENU_TITLE_HEIGHT : 0) +
    itemCount * ITEM_HEIGHT +
    SEPARATOR_HEIGHT +
    MENU_PADDING * 2;
  const spaceBelow = window.innerHeight - anchor.bottom;
  const openUp =
    spaceBelow < height + ANCHOR_GAP && anchor.top > height + ANCHOR_GAP;
  const rawTop = openUp
    ? anchor.top - ANCHOR_GAP - height
    : anchor.bottom + ANCHOR_GAP;
  return {
    top: Math.max(
      VIEWPORT_MARGIN,
      Math.min(rawTop, window.innerHeight - height - VIEWPORT_MARGIN),
    ),
    right: Math.max(VIEWPORT_MARGIN, window.innerWidth - anchor.right),
  };
}

/**
 * 桌面端行操作菜单：贴着「⋯」按钮弹出的锚定菜单（portal + fixed）。
 *
 * 与居中弹窗的区别不只是位置 —— 菜单不锁焦点、没有遮罩，Esc / 点外部 / 滚动 / 缩放即收起，
 * 连续处理多行时视线不用往返屏幕中央。
 */
function RowActionMenu({
  title,
  items,
  anchor,
  onClose,
  showTitle = true,
}: {
  title: string;
  items: ActionSheetItem[];
  anchor: DOMRect;
  onClose: () => void;
  showTitle?: boolean;
}) {
  const panelRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const onPointerDown = (event: MouseEvent) => {
      if (!panelRef.current?.contains(event.target as Node)) onClose();
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose();
    };
    // 行会随滚动/缩放离开原位，菜单不做跟随，直接收起更安全。
    const onViewportChange = () => onClose();
    document.addEventListener('mousedown', onPointerDown);
    document.addEventListener('keydown', onKeyDown);
    window.addEventListener('resize', onViewportChange);
    window.addEventListener('scroll', onViewportChange, true);
    panelRef.current?.focus();
    return () => {
      document.removeEventListener('mousedown', onPointerDown);
      document.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('resize', onViewportChange);
      window.removeEventListener('scroll', onViewportChange, true);
    };
  }, [onClose]);

  const pos = menuPosition(anchor, items.length, showTitle);

  return createPortal(
    <div
      ref={panelRef}
      tabIndex={-1}
      role="menu"
      aria-label={title}
      style={{
        position: 'fixed',
        top: pos.top,
        right: pos.right,
        width: MENU_WIDTH,
      }}
      className="z-50 rounded-[10px] border border-[var(--color-border)] bg-[var(--color-surface-raised)] p-[5px] shadow-xl outline-none"
    >
      {showTitle ? (
        <div className="mb-0.5 mt-1 truncate px-2.5 text-[11px] leading-4 text-[var(--color-text-muted)]">
          {title}
        </div>
      ) : null}
      {items.map((item, index) => (
        <Fragment key={item.key}>
          {item.danger && index > 0 ? (
            <div
              role="separator"
              className="my-1 h-px bg-[var(--color-border-subtle)]"
            />
          ) : null}
          <UiButton
            type="button"
            role="menuitem"
            disabled={item.disabled}
            onClick={() => {
              item.onClick();
              onClose();
            }}
            className={`flex h-8 w-full items-center gap-2.5 rounded-md border-none bg-transparent px-2.5 text-left text-[13px] transition-colors disabled:cursor-not-allowed disabled:opacity-40 ${
              item.danger
                ? 'text-[var(--color-danger)] hover:bg-[color-mix(in_srgb,var(--color-danger)_10%,transparent)]'
                : 'text-[var(--color-text-secondary)] hover:bg-[var(--color-surface-hover)] hover:text-[var(--color-text-primary)]'
            }`}
          >
            {item.icon ? <span className="shrink-0">{item.icon}</span> : null}
            <span className="truncate">{item.label}</span>
          </UiButton>
        </Fragment>
      ))}
    </div>,
    document.body,
  );
}

/**
 * 用户行操作菜单 —— 整张列表只挂载一个，按当前行渲染。
 *
 * 端形态由视口决定：≥768px 用锚定菜单（贴着行内按钮），<768px 用底部 ActionSheet。
 * 旧实现两种情况都走居中弹窗，桌面端点第 17 行就得把视线拉到屏幕中央再回到行上。
 */
export default function UserActionSheet({
  user,
  anchor,
  onClose,
  onEditRole,
  onToggleStatus,
  onResetPassword,
  onView,
  onDelete,
}: UserActionSheetProps) {
  const { t } = useTranslation();
  const isMobile = useIsMobile();
  if (!user) return null;

  const items: ActionSheetItem[] = [
    {
      key: 'edit',
      icon: <Pencil size={16} />,
      label: t('admin.users.role'),
      onClick: () => onEditRole(user),
    },
    {
      key: 'toggle',
      icon: <Power size={16} />,
      label: user.isActive ? t('admin.users.disable') : t('admin.users.enable'),
      onClick: () => onToggleStatus(user),
    },
    {
      key: 'reset',
      icon: <KeyRound size={16} />,
      label: t('admin.users.resetPassword'),
      onClick: () => onResetPassword(user),
    },
    {
      key: 'view',
      icon: <Eye size={16} />,
      label: t('admin.users.viewDetails'),
      onClick: () => onView(user),
    },
    {
      key: 'delete',
      icon: <Trash2 size={16} />,
      label: t('admin.users.delete'),
      danger: true,
      onClick: () => onDelete(user),
    },
  ];

  const identity = getUserDisplayIdentity(user.name, user.email);

  if (!isMobile && anchor) {
    // 桌面菜单贴着触发行，空间上下文已经说明对象，不再重复显示用户名。
    return (
      <RowActionMenu
        title={t('admin.users.moreActions')}
        showTitle={false}
        items={items}
        anchor={anchor}
        onClose={onClose}
      />
    );
  }

  // 移动 Bottom Sheet 会盖住来源行，标题必须保留身份；用派生规则避免重复邮箱。
  return (
    <ActionSheet
      open
      onClose={onClose}
      items={items}
      title={identity.primary}
    />
  );
}
