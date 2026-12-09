import { useCallback, useEffect, useRef, useState } from 'react';
import type * as React from 'react';
import { useAuth } from '../../auth/AuthContext';
import {
  ExternalLink,
  LogOut,
  Server,
  Settings,
  User,
} from '@/components/icons/modules';
import UiButton from '@/ui/button';
import { useTranslation } from 'react-i18next';

interface Props {
  isUserMenuOpen: boolean;
  setIsUserMenuOpen: (v: boolean) => void;
  setIsSettingsOpen: (v: boolean) => void;
  setIsApiOpen: (v: boolean) => void;
}

function PopoverItem({
  icon,
  label,
  aiId,
  disabled = false,
  onClick,
}: {
  icon: React.ReactNode;
  label: string;
  aiId?: string;
  disabled?: boolean;
  onClick: () => void;
}) {
  const { t } = useTranslation();
  return (
    <UiButton
      className={`flex items-center gap-3 w-full px-3 py-2.5 bg-transparent border-none rounded-md text-[var(--color-text-primary)] text-base cursor-pointer transition-[color,background] duration-150 text-left hover:bg-[var(--color-surface-hover)]${disabled ? ' opacity-40 cursor-not-allowed hover:bg-transparent' : ''}`}
      onClick={disabled ? undefined : onClick}
      disabled={disabled}
      data-ai={aiId}
      title={disabled ? t('user.loginToManage') : undefined}
    >
      {icon}
      <span>{label}</span>
    </UiButton>
  );
}

function UserAvatar({
  authLoading,
  isAuthenticated,
  user,
}: {
  authLoading: boolean;
  isAuthenticated: boolean;
  user: { username?: string | null; email?: string } | null;
}) {
  if (authLoading) {
    return (
      <div className="w-5 h-5 rounded-full bg-[var(--color-surface-hover)] animate-pulse" />
    );
  }
  if (isAuthenticated && user?.username) {
    return (
      <span className="text-sm font-semibold text-[var(--color-accent)] leading-none">
        {user.username.charAt(0).toUpperCase()}
      </span>
    );
  }
  return <User size={18} className="text-[var(--color-text-primary)]" />;
}

function UserRowLabel({
  authLoading,
  isAuthenticated,
  user,
}: {
  authLoading: boolean;
  isAuthenticated: boolean;
  user: { username?: string | null; email?: string } | null;
}) {
  const { t } = useTranslation();
  if (authLoading) {
    return (
      <span className="inline-block h-4 w-16 rounded bg-[var(--color-surface-hover)] animate-pulse align-middle" />
    );
  }
  if (isAuthenticated) {
    return <>{user?.username || user?.email}</>;
  }
  return <>{t('user.login')}</>;
}

/** 账号邮箱脱敏：本地部分保留前缀与尾缀，中间以 5 个星号替代，域名原样展示 */
function maskEmail(email: string): string {
  const at = email.lastIndexOf('@');
  if (at <= 0) return email;
  const local = email.slice(0, at);
  const domain = email.slice(at);
  if (local.length <= 2) return `${local.slice(0, 1)}*****${domain}`;
  if (local.length <= 4)
    return `${local.slice(0, 2)}*****${local.slice(-1)}${domain}`;
  return `${local.slice(0, 3)}*****${local.slice(-2)}${domain}`;
}

/**
 * UserMenu — 侧栏底部用户行 + 上弹菜单。
 * 移动端与桌面端保持同一形态：卡片浮层锚定在用户行上方（对齐参考稿
 * 02b 的 .popover：bottom:calc(100%+8px)、min-width:150px、max-width:calc(100%-24px)），
 * 不使用全屏底部 Sheet，避免遮住主区且与参考稿不一致。
 */
export default function UserMenu({
  isUserMenuOpen,
  setIsUserMenuOpen,
  setIsSettingsOpen,
  setIsApiOpen,
}: Props) {
  const { t } = useTranslation();
  const {
    user,
    isAuthenticated,
    loading: authLoading,
    logout,
    openLoginModal,
  } = useAuth();
  const menuRef = useRef<HTMLDivElement>(null);
  /** 未登录时不锁死入口：鼠标悬停账号行即预览菜单卡片，点击行仍直接拉起登录 */
  const [isGuestMenuOpen, setIsGuestMenuOpen] = useState(false);

  const closeMenu = useCallback(
    () => setIsUserMenuOpen(false),
    [setIsUserMenuOpen],
  );

  useEffect(() => {
    if (!isUserMenuOpen) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        closeMenu();
      }
    };
    document.addEventListener('keydown', handleKeyDown);
    return () => document.removeEventListener('keydown', handleKeyDown);
  }, [isUserMenuOpen, closeMenu]);

  useEffect(() => {
    if (!isUserMenuOpen) return;
    const handleClick = (e: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) {
        closeMenu();
      }
    };
    document.addEventListener('mousedown', handleClick);
    return () => document.removeEventListener('mousedown', handleClick);
  }, [isUserMenuOpen, closeMenu]);

  useEffect(() => {
    if (!isGuestMenuOpen) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setIsGuestMenuOpen(false);
      }
    };
    document.addEventListener('keydown', handleKeyDown);
    return () => document.removeEventListener('keydown', handleKeyDown);
  }, [isGuestMenuOpen]);

  const handleItemClick = (action: () => void) => {
    closeMenu();
    setIsGuestMenuOpen(false);
    action();
  };

  const handleMouseEnter = () => {
    if (!authLoading && !isAuthenticated) setIsGuestMenuOpen(true);
  };

  const handleMouseLeave = () => {
    setIsGuestMenuOpen(false);
  };

  const isMenuVisible =
    !authLoading && (isAuthenticated ? isUserMenuOpen : isGuestMenuOpen);

  return (
    <div
      className="shrink-0 p-4 relative"
      ref={menuRef}
      onMouseEnter={handleMouseEnter}
      onMouseLeave={handleMouseLeave}
    >
      {isMenuVisible && (
        <div
          data-ai="userMenu.popover"
          className="absolute bottom-[calc(100%+8px)] left-3 right-auto w-max min-w-[150px] max-w-[calc(100%-24px)] bg-[var(--color-surface-card)] border border-[var(--color-border)] rounded-[var(--radius-modal)] shadow-[0_4px_16px_rgba(0,0,0,0.18)] z-[var(--z-modal)] flex flex-col p-1 origin-bottom animate-[popoverScaleIn_0.15s_cubic-bezier(0.16,1,0.3,1)]"
        >
          <PopoverItem
            icon={<Server size={16} className="w-4 h-4 mr-1" />}
            label={t('sidebar.modelCenter')}
            aiId="userMenu.modelCenter"
            onClick={() => handleItemClick(() => setIsApiOpen(true))}
          />
          <PopoverItem
            icon={<Settings size={16} className="w-4 h-4 mr-1" />}
            label={t('sidebar.settings')}
            aiId="userMenu.settings"
            onClick={() => handleItemClick(() => setIsSettingsOpen(true))}
          />
          <PopoverItem
            icon={<ExternalLink size={16} className="w-4 h-4 mr-1" />}
            label={t('sidebar.help')}
            aiId="userMenu.help"
            onClick={() => closeMenu()}
          />

          {/* 登录动作只保留在底部用户行，卡片内不再重复入口 */}
          {isAuthenticated ? (
            <>
              <div className="h-px bg-[var(--color-border)] my-1" />
              <PopoverItem
                icon={<LogOut size={16} className="w-4 h-4 mr-1" />}
                label={t('sidebar.logout')}
                aiId="userMenu.logout"
                onClick={() => handleItemClick(logout)}
              />
            </>
          ) : null}
        </div>
      )}

      <UiButton
        className="flex items-center justify-between w-full p-2.5 bg-transparent border border-transparent rounded-lg text-[var(--color-text-primary)] cursor-pointer transition-[color,background] duration-150 hover:bg-[var(--color-surface-hover)]"
        onClick={() => {
          if (authLoading) return;
          if (!isAuthenticated) {
            setIsGuestMenuOpen(false);
            openLoginModal();
            return;
          }
          if (isUserMenuOpen) {
            closeMenu();
          } else {
            setIsUserMenuOpen(true);
          }
        }}
        aria-expanded={isAuthenticated ? isUserMenuOpen : undefined}
        aria-haspopup={isAuthenticated ? 'menu' : undefined}
        data-ai="userMenu.trigger"
      >
        {!authLoading && isAuthenticated && user ? (
          <div
            data-ai="userMenu.account"
            className="flex items-center gap-3 overflow-hidden w-full"
          >
            <div className="w-9 h-9 rounded-full bg-[color-mix(in_srgb,var(--color-text-primary)_12%,transparent)] flex items-center justify-center shrink-0">
              <span className="text-sm font-medium uppercase leading-none text-[var(--color-text-muted)]">
                {(user.username || user.email || '?').trim().charAt(0)}
              </span>
            </div>
            <span className="min-w-0 truncate text-[13px] text-[var(--color-text-muted)]">
              {user.email ? maskEmail(user.email) : user.username}
            </span>
          </div>
        ) : (
          <div
            data-ai="userMenu.login"
            className="flex items-center gap-3 overflow-hidden"
          >
            <div className="w-9 h-9 bg-[var(--color-accent)]/15 rounded-full flex items-center justify-center shrink-0">
              <UserAvatar
                authLoading={authLoading}
                isAuthenticated={isAuthenticated}
                user={user}
              />
            </div>
            <div className="min-w-0 truncate text-left text-base font-semibold text-[var(--color-text-primary)]">
              <UserRowLabel
                authLoading={authLoading}
                isAuthenticated={isAuthenticated}
                user={user}
              />
            </div>
          </div>
        )}
      </UiButton>
    </div>
  );
}
