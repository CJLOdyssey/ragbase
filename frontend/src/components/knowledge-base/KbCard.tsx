import { useEffect, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import {
  Check,
  Clock3,
  Download,
  FileText,
  Link2,
  MoreHorizontal,
  Pencil,
  Trash2,
} from '@/components/icons/modules';
import { useTranslation } from 'react-i18next';
import type { KnowledgeBase } from '@/data/knowledge_bases';
import KbAvatar from './KbAvatar';
import UiButton from '@/ui/button';

const CARD_ACCENTS = ['var(--color-accent)'];

function accentFor(id: string): string {
  let hash = 0;
  for (const ch of id) hash = (hash * 31 + ch.charCodeAt(0)) >>> 0;
  return CARD_ACCENTS[hash % CARD_ACCENTS.length];
}

function minuteLabel(
  iso: string,
  t: (key: string, options?: Record<string, unknown>) => string,
): string {
  const ts = new Date(iso).getTime();
  if (Number.isNaN(ts)) return '—';
  const diff = Math.max(0, Date.now() - ts);
  const minute = 60_000;
  const hour = 60 * minute;
  const day = 24 * hour;

  if (diff < hour) {
    return t('kb.list.time.minutes', {
      count: Math.max(1, Math.round(diff / minute)),
    });
  }
  if (diff < day) {
    return t('kb.list.time.hours', { count: Math.floor(diff / hour) });
  }
  if (diff < 2 * day) return t('kb.list.time.yesterday');
  if (diff < 7 * day) {
    return t('kb.list.time.days', { count: Math.floor(diff / day) });
  }
  if (diff < 30 * day) {
    return t('kb.list.time.weeks', { count: Math.floor(diff / (7 * day)) });
  }
  if (diff < 365 * day) {
    return t('kb.list.time.months', { count: Math.floor(diff / (30 * day)) });
  }
  return t('kb.list.time.years', { count: Math.floor(diff / (365 * day)) });
}

function CardMenuItem({
  icon,
  label,
  danger,
  onSelect,
}: {
  icon: ReactNode;
  label: string;
  danger?: boolean;
  onSelect: () => void;
}) {
  return (
    <UiButton
      type="button"
      role="menuitem"
      className={`flex w-full cursor-pointer items-center gap-2.5 rounded-md px-2.5 py-2 text-left text-sm leading-5 transition-colors ${
        danger
          ? 'text-[var(--color-danger)] hover:bg-[var(--danger-10)]'
          : 'text-[var(--kb-muted)] hover:bg-[var(--kb-tag-bg)]'
      }`}
      onClick={onSelect}
    >
      <span
        className={`flex w-4 shrink-0 items-center justify-center ${
          danger ? 'text-[var(--color-danger)]' : 'text-[var(--kb-muted)] opacity-75'
        }`}
      >
        {icon}
      </span>
      <span className="whitespace-nowrap">{label}</span>
    </UiButton>
  );
}

/** 卡片底部元信息：关联数、索引健康度、更新时间。 */
function KbCardMeta({
  knowledgeItemCount,
  indexedCount,
  timeLabel,
}: {
  knowledgeItemCount: number;
  indexedCount: number;
  timeLabel: string;
}) {
  const { t } = useTranslation();
  return (
    <div className="mt-auto flex h-5 items-center justify-between gap-2 pt-1 text-xs text-[var(--kb-muted)]">
      <span className="inline-flex min-w-0 items-center gap-1 whitespace-nowrap">
        <Link2 size={12} />
        {t('kb.list.related', { count: knowledgeItemCount })}
        {knowledgeItemCount > 0 && (
          <span className="text-[var(--kb-muted)] opacity-80">
            ·{' '}
            {t('kb.list.indexedOf', {
              indexed: indexedCount,
              total: knowledgeItemCount,
              defaultValue: '已索引 {{indexed}} / {{total}}',
            })}
          </span>
        )}
      </span>

      <span className="kb-time items-center gap-1 whitespace-nowrap">
        <Clock3 size={12} />
        {timeLabel}
      </span>
    </div>
  );
}

export interface KbCardProps {
  kb: KnowledgeBase;
  knowledgeItemCount: number;
  indexedCount?: number;
  batchMode: boolean;
  selected: boolean;
  onOpen: () => void;
  onEdit: () => void;
  onExport: () => void;
  onExportArchive?: () => void;
  onDelete: () => void;
  onToggleSelect: () => void;
}

export default function KbCard({
  kb,
  knowledgeItemCount,
  indexedCount = 0,
  batchMode,
  selected,
  onOpen,
  onEdit,
  onExport,
  onExportArchive,
  onDelete,
  onToggleSelect,
}: KbCardProps) {
  const { t } = useTranslation();
  const [menuOpen, setMenuOpen] = useState(false);
  // container 与坐标一起在「打开菜单」的点击回调里算好：
  // 渲染期读 moreRef.current 属于渲染阶段访问 ref（React 编译器规则会报错，
  // 且首帧 ref 尚为 null，portal 会退化挂到 document.body 后不再更新）。
  const [menuPos, setMenuPos] = useState<{
    top: number;
    left: number;
    container: HTMLElement;
  } | null>(null);
  const moreRef = useRef<HTMLButtonElement>(null);
  const accent = accentFor(kb.id);
  const timeLabel = minuteLabel(kb.updatedAt || kb.createdAt, t);

  const closeMenu = () => {
    setMenuOpen(false);
    setMenuPos(null);
  };

  const openMenu = () => {
    const anchor = moreRef.current;
    if (!anchor) return;
    const rect = anchor.getBoundingClientRect();
    const menuWidth = 180;
    const menuHeight = (onExportArchive ? 4 : 3) * 36 + 9 + 12;
    const gap = 6;

    let top = rect.bottom + gap;
    if (top + menuHeight > window.innerHeight - 8) {
      top = Math.max(8, rect.top - menuHeight - gap);
    }
    const left = Math.min(
      Math.max(8, rect.right - menuWidth),
      window.innerWidth - menuWidth - 8,
    );
    const container =
      (anchor.closest('.kb-list-page') as HTMLElement | null) ?? document.body;
    setMenuPos({ top, left, container });
    setMenuOpen(true);
  };

  useEffect(() => {
    if (!menuOpen) return;
    const close = () => closeMenu();
    const id = window.setTimeout(() => document.addEventListener('click', close), 0);
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') close();
    };
    document.addEventListener('keydown', onKeyDown);
    window.addEventListener('resize', close);
    window.addEventListener('scroll', close, true);
    return () => {
      window.clearTimeout(id);
      document.removeEventListener('click', close);
      document.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('resize', close);
      window.removeEventListener('scroll', close, true);
    };
  }, [menuOpen]);

  const activate = () => {
    if (batchMode) onToggleSelect();
    else onOpen();
  };

  return (
    <article
      className={`kb-list-card group relative flex min-h-[118px] cursor-pointer flex-col rounded-lg border p-3.5 pb-2.5 shadow-[var(--shadow-sm)] transition-shadow focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--color-accent)] hover:shadow-[var(--shadow-sm)] ${
        selected ? 'ring-2 ring-[var(--color-accent)] ring-inset' : ''
      }`}
      role="button"
      tabIndex={0}
      aria-label={t('kb.detail.open', { name: kb.name })}
      aria-pressed={batchMode ? selected : undefined}
      onClick={activate}
      onKeyDown={(event) => {
        if (event.key === 'Enter' || event.key === ' ') {
          event.preventDefault();
          activate();
        }
      }}
    >
      {batchMode && (
        <span
          aria-hidden="true"
          className={`absolute right-3 top-3 flex h-4 w-4 items-center justify-center rounded border-2 ${
            selected
              ? 'border-[var(--color-accent)] bg-[var(--color-accent)] text-white'
              : 'border-[var(--kb-muted)] bg-[var(--kb-card-bg)]'
          }`}
        >
          {selected && <Check size={11} strokeWidth={3} />}
        </span>
      )}

      <div className="flex min-w-0 items-center gap-2.5">
        <KbAvatar
          avatar={kb.parserConfig?.avatar}
          size={30}
          radius={7}
          background={accent}
          fallback={<FileText size={16} strokeWidth={2} />}
        />
        <h3
          className="min-w-0 flex-1 truncate text-base font-semibold leading-[22px] text-[var(--kb-text)]"
          title={`${kb.name} · ${kb.id.slice(0, 8)}`}
        >
          {kb.name}
        </h3>
        {!batchMode && (
          <>
            <UiButton
              ref={moreRef}
              type="button"
              className="kb-more relative h-6 w-6 shrink-0 cursor-pointer items-center justify-center rounded text-[var(--kb-muted)] before:absolute before:-inset-1.5 before:content-[''] hover:bg-[var(--kb-tag-bg)] hover:text-[var(--kb-text)]"
              aria-label={t('kb.list.more')}
              aria-haspopup="menu"
              aria-expanded={menuOpen}
              onClick={(event) => {
                event.stopPropagation();
                if (menuOpen) closeMenu();
                else openMenu();
              }}
            >
              <MoreHorizontal size={16} />
            </UiButton>
            {menuOpen &&
              menuPos &&
              createPortal(
                <div
                  role="menu"
                  aria-label={t('kb.list.more')}
                  className="fixed z-30 w-[180px] origin-top-right animate-[kb-menu-in_0.12s_ease-out] rounded-lg border border-[var(--kb-card-border)] bg-[var(--kb-card-bg)] p-1.5 shadow-[var(--shadow-lg)]"
                  style={{ top: menuPos.top, left: menuPos.left }}
                  onClick={(event) => event.stopPropagation()}
                >
                  <CardMenuItem
                    icon={<Pencil size={16} strokeWidth={1.8} />}
                    label={t('kb.list.editInfo', { defaultValue: '编辑信息' })}
                    onSelect={() => {
                      closeMenu();
                      onEdit();
                    }}
                  />
                  <CardMenuItem
                    icon={<Download size={16} strokeWidth={1.8} />}
                    label={t('kb.list.export', { defaultValue: '导出元数据' })}
                    onSelect={() => {
                      closeMenu();
                      onExport();
                    }}
                  />
                  {onExportArchive && (
                    <CardMenuItem
                      icon={<Download size={16} strokeWidth={1.8} />}
                      label={t('kb.transfer.exportEntry', { defaultValue: '导出知识库归档' })}
                      onSelect={() => {
                        closeMenu();
                        onExportArchive();
                      }}
                    />
                  )}
                  <div
                    role="separator"
                    className="mx-1.5 my-1 h-px bg-[var(--kb-card-border)]"
                  />
                  <CardMenuItem
                    danger
                    icon={<Trash2 size={16} strokeWidth={1.8} />}
                    label={t('confirm.delete')}
                    onSelect={() => {
                      closeMenu();
                      onDelete();
                    }}
                  />
                </div>,
                menuPos.container,
              )}
          </>
        )}
      </div>

      <p className="mt-1.5 line-clamp-2 text-xs leading-[18px] text-[var(--kb-muted)]">
        {kb.description || t('kb.noDescription')}
      </p>

      <KbCardMeta
        knowledgeItemCount={knowledgeItemCount}
        indexedCount={indexedCount}
        timeLabel={timeLabel}
      />
    </article>
  );
}
