import { memo, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Tooltip } from 'antd';
import type { Conversation } from '../../../types/studio';
import {
  Brain,
  Ellipsis,
  MessageCircle,
  MessageCircleMore,
  Pencil,
  Pin,
  Trash2,
} from '@/components/icons/modules';
import { useTranslation } from 'react-i18next';
import { Virtuoso } from 'react-virtuoso';
import { readSessionsCache, toConversation } from '../../../stores/sessionCache';
import ConfirmDialog from '../../shared/ConfirmDialog';
import UiButton from '@/ui/button';
import UiInput from '@/ui/input';

interface ConversationsListProps {
  conversations: Conversation[];
  activeConvId: string | null;
  onSelect: (conv: Conversation) => void;
  onDelete: (convId: string) => void;
  onRename?: (convId: string, title: string) => void;
  onPin?: (convId: string) => void;
  onMemories?: (sessionId: string) => void;
  /** 空态下的次级「新建对话」按钮 */
  onNewChat?: () => void;
}

// 回退：若 prop 为空但 localStorage 中有会话（例如
// React 状态未能跨 memo 边界传播时），直接读取
// 读取真实会话缓存（writeSessionsCache 落盘的数据源）。
function readLocalConversations(): Conversation[] | null {
  const cached = readSessionsCache();
  return cached.length > 0 ? cached.map(toConversation) : null;
}

// 菜单项统一 40 高，保证触控热区与行高同尺度
const MENU_ITEM =
  'flex items-center gap-2 w-full min-h-10 px-2.5 text-sm text-[var(--color-text-primary)] bg-transparent border-none rounded-md cursor-pointer transition-colors duration-100 text-left hover:bg-[var(--color-surface-hover)]';

const ConversationsList = memo(function ConversationsList({
  conversations: conversationsProp,
  activeConvId,
  onSelect,
  onDelete,
  onRename,
  onPin,
  onMemories,
  onNewChat,
}: ConversationsListProps) {
  const { t } = useTranslation();
  const [openMenuConvId, setOpenMenuConvId] = useState<string | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<Conversation | null>(null);
  // 更多菜单用 portal 渲染到 body（fixed 定位）：会话列表是可滚动容器，
  // absolute 弹窗在列表底部会被 overflow 裁剪。下方空间不足时向上展开。
  const [menuAnchor, setMenuAnchor] = useState<{
    top?: number;
    bottom?: number;
    right: number;
  } | null>(null);
  const [editingConvId, setEditingConvId] = useState<string | null>(null);
  const [editName, setEditName] = useState('');
  // 标题提示统一走 antd Tooltip（全局主题统一外观），只在标题被截断时才弹
  const [tipConvId, setTipConvId] = useState<string | null>(null);
  const titleEls = useRef(new Map<string, HTMLElement>());
  const isTitleTruncated = (convId: string) => {
    const el = titleEls.current.get(convId);
    return !!el && el.scrollWidth > el.clientWidth + 1;
  };
  const editInputRef = useRef<HTMLInputElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!openMenuConvId) return;
    const h = (e: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) {
        setOpenMenuConvId(null);
      }
    };
    document.addEventListener('mousedown', h);
    return () => document.removeEventListener('mousedown', h);
  }, [openMenuConvId]);

  const [localFallback, setLocalFallback] = useState<Conversation[] | null>(
    null,
  );
  useEffect(() => {
    if (conversationsProp.length === 0) {
      setLocalFallback(readLocalConversations());
    } else {
      setLocalFallback(null);
    }
  }, [conversationsProp]);
  const conversations = localFallback ?? conversationsProp;

  const groupedConversations = useMemo(() => {
    const groups = {
      today: [] as Conversation[],
      yesterday: [] as Conversation[],
      threeDays: [] as Conversation[],
      sevenDays: [] as Conversation[],
      month: [] as Conversation[],
      older: [] as Conversation[],
    };

    const now = new Date();
    const todayStart = new Date(
      now.getFullYear(),
      now.getMonth(),
      now.getDate(),
    ).getTime();
    const oneDay = 24 * 60 * 60 * 1000;

    conversations.forEach((conv) => {
      const convDate = new Date(conv.updatedAt);
      const convStart = new Date(
        convDate.getFullYear(),
        convDate.getMonth(),
        convDate.getDate(),
      ).getTime();
      const diffDays = Math.floor((todayStart - convStart) / oneDay);

      if (diffDays <= 0) {
        groups.today.push(conv);
      } else if (diffDays === 1) {
        groups.yesterday.push(conv);
      } else if (diffDays <= 3) {
        groups.threeDays.push(conv);
      } else if (diffDays <= 7) {
        groups.sevenDays.push(conv);
      } else if (diffDays <= 30) {
        groups.month.push(conv);
      } else {
        groups.older.push(conv);
      }
    });

    return groups;
  }, [conversations]);

  const nonEmptyGroups = useMemo(() => {
    const pinnedIds = new Set(
      conversations.filter((c) => c.isPinned).map((c) => c.id),
    );
    const timeGroups = [
      { label: t('sidebar.today'), items: groupedConversations.today },
      { label: t('sidebar.yesterday'), items: groupedConversations.yesterday },
      { label: t('sidebar.threeDays'), items: groupedConversations.threeDays },
      { label: t('sidebar.sevenDays'), items: groupedConversations.sevenDays },
      { label: t('sidebar.month'), items: groupedConversations.month },
      { label: t('sidebar.older'), items: groupedConversations.older },
    ].map((g) => ({
      ...g,
      items: g.items.filter((c) => !pinnedIds.has(c.id)),
    }));
    const pinned = conversations.filter((c) => c.isPinned);
    const pinnedGroup =
      pinned.length > 0 ? [{ label: t('sidebar.pinned'), items: pinned }] : [];
    return [...pinnedGroup, ...timeGroups].filter((g) => g.items.length > 0);
  }, [groupedConversations, conversations, t]);

  // 空态与空分组都交给下方统一渲染，避免提前 return 吞掉空态提示
  const flatItems = nonEmptyGroups.flatMap((g) => [
    { type: 'group' as const, label: g.label },
    ...g.items.map((conv) => ({ type: 'item' as const, conv })),
  ]);

  const startRename = (conv: Conversation) => {
    setEditingConvId(conv.id);
    setEditName(conv.title);
    setOpenMenuConvId(null);
    requestAnimationFrame(() => {
      editInputRef.current?.focus();
      editInputRef.current?.select();
    });
  };

  const saveRename = (convId: string) => {
    const name = editName.trim();
    setEditingConvId(null);
    if (name) onRename?.(convId, name);
  };

  const renderTitle = (conv: Conversation) => {
    const isEditing = editingConvId === conv.id;
    return (
      <>
        {!isEditing && (
          <span className="shrink-0 flex items-center text-[var(--color-text-primary)]">
            <MessageCircleMore size={15} />
          </span>
        )}
        {isEditing ? (
          <UiInput
            ref={editInputRef}
            className="flex-1 min-w-0 w-full h-7 px-2 bg-[var(--color-surface-raised)] border border-[var(--color-accent)] rounded-md text-sm text-[var(--color-text-primary)] outline-none"
            value={editName}
            onChange={(e) => setEditName(e.target.value)}
            onClick={(e) => e.stopPropagation()}
            onBlur={() => saveRename(conv.id)}
            onKeyDown={(e) => {
              e.stopPropagation();
              if (e.key === 'Enter') saveRename(conv.id);
              if (e.key === 'Escape') setEditingConvId(null);
            }}
          />
        ) : (
          <span
            data-session-title
            ref={(el) => {
              if (el) titleEls.current.set(conv.id, el);
              else titleEls.current.delete(conv.id);
            }}
            className="min-w-0 flex-1 truncate text-sm leading-5 text-[var(--color-text-primary)]"
          >
            {conv.title}
          </span>
        )}
      </>
    );
  };

  const renderConversationItem = (conv: Conversation) => {
    const isActive = activeConvId === conv.id;
    const isEditing = editingConvId === conv.id;
    // 未产生过助手回复即视为待回复，行内只用圆点提示，不再文字化
    const isPending =
      !conv.messages.some((m) => m.role !== 'user') && (conv.runCount ?? 0) === 0;

    const body = (
      <>
        {renderTitle(conv)}
        {!isEditing && isPending && (
          <span
            role="img"
            data-ai="session.pending"
            aria-label={t('sidebar.pendingReply')}
            className="shrink-0 w-1.5 h-1.5 rounded-full bg-[var(--color-accent)]"
          />
        )}
      </>
    );

    // 行高 40 与一级导航行同规格，标题 14/20 垂直居中
    const rowBodyClass =
      'flex flex-1 min-w-0 items-center gap-2 h-10 pl-2 pr-11 rounded-md text-left';

    return (
      <div
        key={conv.id}
        data-ai="session.row"
        className={`group relative flex items-center mb-0.5 rounded-md transition-colors duration-150 ${
          isActive
            ? 'bg-[var(--color-accent)]/10'
            : 'hover:bg-[var(--color-surface-hover)]'
        }`}
      >
        {isEditing ? (
          <div className={rowBodyClass}>{body}</div>
        ) : (
          <Tooltip
            title={conv.title}
            placement="bottom"
            trigger={['hover', 'focus']}
            mouseEnterDelay={0.4}
            open={tipConvId === conv.id}
            onOpenChange={(next) => {
              if (!next) {
                setTipConvId((cur) => (cur === conv.id ? null : cur));
                return;
              }
              if (isTitleTruncated(conv.id)) setTipConvId(conv.id);
            }}
          >
            <UiButton
              type="button"
              className={`${rowBodyClass} bg-transparent border-none cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-[var(--color-accent)]`}
              onClick={() => {
                setTipConvId(null);
                onSelect(conv);
              }}
              aria-current={isActive ? 'true' : undefined}
            >
              {body}
            </UiButton>
          </Tooltip>
        )}
        <UiButton
          type="button"
          data-ai="session.more"
          className="absolute right-0 top-1/2 -translate-y-1/2 grid place-items-center w-10 h-10 bg-transparent border-none rounded-full text-[var(--color-text-primary)] cursor-pointer transition-[color,opacity] duration-150 before:content-[''] before:absolute before:left-1/2 before:top-1/2 before:-translate-x-1/2 before:-translate-y-1/2 before:w-7 before:h-7 before:rounded-full before:bg-transparent before:transition-colors hover:before:bg-[var(--color-surface-hover)] focus-visible:outline-2 focus-visible:outline-offset-[-6px] focus-visible:outline-[var(--color-accent)] opacity-100 md:opacity-0 md:group-hover:opacity-100 md:focus-visible:opacity-100 aria-expanded:opacity-100"
          onClick={(e) => {
            setTipConvId(null);
            if (openMenuConvId === conv.id) {
              setOpenMenuConvId(null);
            } else {
              setOpenMenuConvId(conv.id);
              const r = (e.currentTarget as HTMLElement).getBoundingClientRect();
              // 菜单高约 130px：下方空间不足则向上展开，避免超视口被截。
              if (window.innerHeight - r.bottom >= 134) {
                setMenuAnchor({
                  top: r.bottom + 4,
                  right: window.innerWidth - r.right,
                });
              } else {
                setMenuAnchor({
                  bottom: window.innerHeight - r.top + 4,
                  right: window.innerWidth - r.right,
                });
              }
            }
          }}
          aria-label={t('sidebar.more')}
          aria-haspopup="menu"
          aria-expanded={openMenuConvId === conv.id}
        >
          <Ellipsis size={16} />
        </UiButton>
        {openMenuConvId === conv.id &&
          menuAnchor &&
          createPortal(
            <div
              ref={menuRef}
              role="menu"
              className="fixed z-[var(--z-dropdown)] min-w-[136px] bg-[var(--color-surface-card)] border border-[var(--color-border)] rounded-lg shadow-[var(--shadow-md)] flex flex-col p-1 origin-top-right animate-[popoverScaleIn_0.12s_cubic-bezier(0.16,1,0.3,1)]"
              style={{
                top: menuAnchor.top,
                bottom: menuAnchor.bottom,
                right: menuAnchor.right,
              }}
              onClick={(e) => e.stopPropagation()}
            >
              <UiButton
                role="menuitem"
                className={MENU_ITEM}
                onClick={() => startRename(conv)}
              >
                <Pencil size={13} />
                {t('sidebar.rename')}
              </UiButton>
              <UiButton
                role="menuitem"
                className={MENU_ITEM}
                onClick={() => {
                  setOpenMenuConvId(null);
                  onPin?.(conv.id);
                }}
              >
                <Pin size={13} />
                {conv.isPinned ? t('sidebar.unpin') : t('sidebar.pin')}
              </UiButton>
              {conv.sessionId && (
                <UiButton
                  role="menuitem"
                  className={MENU_ITEM}
                  onClick={() => {
                    setOpenMenuConvId(null);
                    onMemories?.(conv.sessionId!);
                  }}
                >
                  <Brain size={13} />
                  {t('memory.title')}
                </UiButton>
              )}
              <div className="h-px bg-[var(--color-border-subtle)] mx-2 my-1" />
              <UiButton
                role="menuitem"
                className={`${MENU_ITEM} text-[var(--color-danger)] hover:bg-[var(--color-danger)]/10`}
                onClick={() => {
                  setOpenMenuConvId(null);
                  setDeleteTarget(conv);
                }}
              >
                <Trash2 size={13} />
                {t('confirm.delete')}
              </UiButton>
            </div>,
            document.body,
          )}
      </div>
    );
  };

  if (conversations.length === 0 || nonEmptyGroups.length === 0) {
    return (
      <div className="flex flex-col items-center justify-center gap-3 px-3 py-10 text-center">
        <MessageCircle
          size={26}
          className="text-[var(--color-text-tertiary)] opacity-60"
        />
        <p className="m-0 text-sm leading-relaxed text-[var(--color-text-tertiary)]">
          {t('sidebar.empty')}
        </p>
        {onNewChat && (
          <UiButton
            type="button"
            onClick={onNewChat}
            data-ai="sidebar.emptyNewChat"
            className="inline-flex items-center gap-1.5 h-8 px-3 bg-transparent border border-[var(--color-border)] rounded-full text-xs text-[var(--color-text-secondary)] cursor-pointer transition-colors duration-150 hover:text-[var(--color-text-primary)] hover:bg-[var(--color-surface-hover)]"
          >
            <MessageCircle size={13} />
            {t('sidebar.newChat')}
          </UiButton>
        )}
      </div>
    );
  }

  return (
    <>
      <div className="flex flex-col gap-2 mb-1 min-h-0 flex-1">
        <Virtuoso
          style={{ height: '100%' }}
          data={flatItems}
          itemContent={(index: number, item: (typeof flatItems)[number]) =>
            item.type === 'group' ? (
              <div
                data-ai="session.group"
                className={`shrink-0 px-2 pb-0.5 text-xs font-medium leading-[1.4] tracking-[0.03em] text-[var(--color-text-subtle)] ${
                  index === 0 ? 'pt-0.5' : 'pt-2.5'
                }`}
              >
                {item.label}
              </div>
            ) : (
              renderConversationItem(item.conv)
            )
          }
        />
      </div>
      {deleteTarget && (
        <ConfirmDialog
          danger
          title={t('confirm.title')}
          message={t('sidebar.deleteConfirm')}
          confirmLabel={t('confirm.delete')}
          onConfirm={() => {
            onDelete(deleteTarget.id);
            setDeleteTarget(null);
          }}
          onCancel={() => setDeleteTarget(null)}
        />
      )}
    </>
  );
});

export default ConversationsList;
