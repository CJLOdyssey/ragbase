import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ChangeEvent,
  type KeyboardEvent as ReactKeyboardEvent,
} from 'react';
import { changeLanguage } from '../../i18n/index';
import { useAuth } from '../auth/AuthContext';
import ConfirmDialog from '../shared/ConfirmDialog';
import MobileModal from '../shared/MobileModal';
import {
  Download,
  Globe,
  Info,
  MessageCircle,
  Palette,
  RotateCcw,
  Search,
  Shield,
  Upload,
} from '@/components/icons/modules';
import UiButton from '@/ui/button';
import UiInput from '@/ui/input';
import UiSelect from '@/ui/select';
import { useTranslation } from 'react-i18next';
import { APP_VERSION, BUILD_SHA, formatBuildTime } from './buildInfo';
import ChangePasswordForm from './ChangePasswordForm';
import SettingsRow from './SettingsRow';
import {
  FIELDS_BY_TAB,
  SETTINGS_TABS,
  type SearchEntry,
  type SettingsTab,
} from './settingsSchema';
import SettingsSearchResults from './SettingsSearchResults';
import {
  parseSettingsFile,
  serializeSettings,
  settingsExportFileName,
} from './settingsTransfer';
import { useToast } from '../../utils/useToast';
import {
  defaultSettings,
  useSettings,
  type Settings,
} from '../../contexts/SettingsContext';

interface Props {
  onClose: () => void;
}

const TAB_META: { id: SettingsTab; icon: typeof Globe; labelKey: string }[] = [
  { id: 'general', icon: Globe, labelKey: 'settings.general' },
  { id: 'chat', icon: MessageCircle, labelKey: 'settings.chat' },
  { id: 'appearance', icon: Palette, labelKey: 'settings.appearance' },
  { id: 'security', icon: Shield, labelKey: 'settings.security' },
  { id: 'about', icon: Info, labelKey: 'settings.about' },
];

/** 语言是即时生效项；「恢复全部默认」把它一并回到产品默认语言。 */
const DEFAULT_LANGUAGE = 'zh-CN';
/** 搜索命中跳转后的高亮时长。 */
const HIGHLIGHT_MS = 1600;

const secondaryButtonClass =
  'inline-flex h-8 items-center gap-1.5 rounded-[var(--radius-btn)] border border-[var(--color-border)] px-2.5 text-xs text-[var(--color-text-secondary)] transition-colors hover:bg-[var(--color-surface-hover)] hover:text-[var(--color-text-primary)]';

export default function SettingsModal({ onClose }: Props) {
  const { t, i18n } = useTranslation();
  const { toast } = useToast();
  const { logout } = useAuth();
  const { settings, draft, beginDraft, patchDraft, commitDraft, discardDraft } =
    useSettings();

  const [activeTab, setActiveTab] = useState<SettingsTab>('general');
  const [query, setQuery] = useState('');
  const [highlightKey, setHighlightKey] = useState<string | null>(null);
  const [resetAllOpen, setResetAllOpen] = useState(false);
  const tabsRef = useRef<(HTMLButtonElement | null)[]>([]);
  const paneRef = useRef<HTMLDivElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  // 打开时的语言作为回滚基线；用 state 保存，避免渲染期读 ref
  const [initialLang] = useState(i18n.language);

  useEffect(() => {
    beginDraft();
    return () => discardDraft();
  }, [beginDraft, discardDraft]);

  // 打开后焦点落在内容面板而不是右上角关闭按钮：
  // 面板本身 tabIndex=0 且无描边，键盘用户按 Tab 直接进入首个控件。
  useEffect(() => {
    const timer = window.setTimeout(() => {
      paneRef.current?.focus({ preventScroll: true });
    }, 0);
    return () => window.clearTimeout(timer);
  }, []);

  // 关闭后把焦点交还给设置入口：入口菜单项在打开弹窗时已卸载，
  // antd 的焦点恢复找不到锚点会落到 body，键盘用户会丢失当前位置。
  useEffect(() => {
    return () => {
      window.setTimeout(() => {
        document
          .querySelector<HTMLElement>('[data-ai="userMenu.trigger"]')
          ?.focus({ preventScroll: true });
      }, 0);
    };
  }, []);

  // 语言是即时生效项、不进 Settings 草稿，切换后单独计入「有未保存更改」，
  // 否则切完语言保存按钮仍是禁用态。
  const dirtyCount = useMemo(() => {
    const fieldDirty = draft
      ? (Object.keys(draft) as (keyof Settings)[]).filter(
          (key) => draft[key] !== settings[key],
        ).length
      : 0;
    return fieldDirty + (i18n.language !== initialLang ? 1 : 0);
  }, [draft, settings, i18n.language, initialLang]);

  const current = draft ?? settings;

  const close = useCallback(() => {
    // 语言是即时生效项，取消时回滚到打开前的语言
    if (i18n.language !== initialLang) {
      changeLanguage(initialLang);
    }
    discardDraft();
    onClose();
  }, [discardDraft, i18n.language, initialLang, onClose]);

  const save = useCallback(() => {
    commitDraft();
    toast(t('settings.saved'), 'success');
    onClose();
  }, [commitDraft, onClose, t, toast]);

  // 后端改密会吊销全部 refresh token：关闭设置并主动登出，
  // 否则用户会停在一个「看起来还登录着、下一次请求才 401」的失效会话里。
  const handlePasswordChanged = useCallback(() => {
    close();
    void logout();
  }, [close, logout]);

  useEffect(() => {
    const focusablesInModal = () => {
      const container = document.querySelector<HTMLElement>('.settings-modal');
      if (!container) return [];
      return Array.from(
        container.querySelectorAll<HTMLElement>(
          'button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])',
        ),
      ).filter((el) => el.getClientRects().length > 0);
    };

    const onKeyDown = (event: KeyboardEvent) => {
      // 二次确认弹窗叠在设置之上时，Esc 与焦点陷阱归确认框，避免一次 Esc 连关两层。
      if (resetAllOpen) return;
      if (event.key === 'Escape') {
        event.stopPropagation();
        close();
        return;
      }
      // 焦点陷阱：Tab 走到弹窗边界时回到另一端，避免焦点跑到遮罩后的页面。
      if (event.key !== 'Tab') return;
      const focusables = focusablesInModal();
      if (focusables.length === 0) return;
      const first = focusables[0];
      const last = focusables[focusables.length - 1];
      const active = document.activeElement as HTMLElement | null;
      const inside =
        !!active && document.querySelector('.settings-modal')?.contains(active);
      if (!inside) {
        event.preventDefault();
        (event.shiftKey ? last : first).focus();
        return;
      }
      if (!event.shiftKey && active === last) {
        event.preventDefault();
        first.focus();
      } else if (event.shiftKey && active === first) {
        event.preventDefault();
        last.focus();
      }
    };
    document.addEventListener('keydown', onKeyDown, true);
    return () => document.removeEventListener('keydown', onKeyDown, true);
  }, [close, resetAllOpen]);

  const activateTab = useCallback((tab: SettingsTab, focus = false) => {
    // 手动切 Tab 即退出搜索结果，避免「切到对话却看到没有匹配」的错位。
    setQuery('');
    setActiveTab(tab);
    if (focus) {
      tabsRef.current[SETTINGS_TABS.indexOf(tab)]?.focus();
    }
  }, []);

  const handleTabKeyDown = (
    event: ReactKeyboardEvent<HTMLButtonElement>,
    index: number,
  ) => {
    const last = SETTINGS_TABS.length - 1;
    let next: number | null = null;
    if (event.key === 'ArrowDown' || event.key === 'ArrowRight')
      next = index === last ? 0 : index + 1;
    else if (event.key === 'ArrowUp' || event.key === 'ArrowLeft')
      next = index === 0 ? last : index - 1;
    else if (event.key === 'Home') next = 0;
    else if (event.key === 'End') next = last;
    if (next === null) return;
    event.preventDefault();
    activateTab(SETTINGS_TABS[next], true);
  };

  // 搜索跨全部 5 个 Tab：索引包含语言这类不在草稿里的即时生效项。
  const normalizedQuery = query.trim().toLowerCase();

  const jumpToEntry = useCallback((entry: SearchEntry) => {
    setQuery('');
    setActiveTab(entry.tab);
    setHighlightKey(entry.id);
    // 结果按钮会随搜索关闭而卸载：把焦点交回面板，避免落到 body 丢失位置。
    window.setTimeout(() => paneRef.current?.focus({ preventScroll: true }), 0);
  }, []);

  useEffect(() => {
    if (!highlightKey) return;
    const timer = window.setTimeout(() => setHighlightKey(null), HIGHLIGHT_MS);
    return () => window.clearTimeout(timer);
  }, [highlightKey]);

  const renderRows = (tab: SettingsTab) =>
    FIELDS_BY_TAB[tab].map((field) => (
      <SettingsRow
        key={field.key}
        field={field}
        value={current[field.key]}
        modified={current[field.key] !== defaultSettings[field.key]}
        highlight={highlightKey === field.key}
        t={t}
        onChange={(value) =>
          patchDraft({ [field.key]: value } as Partial<Settings>)
        }
        onReset={() =>
          patchDraft({
            [field.key]: defaultSettings[field.key],
          } as Partial<Settings>)
        }
      />
    ));

  const handleExport = useCallback(() => {
    try {
      const blob = new Blob([serializeSettings(settings)], {
        type: 'application/json',
      });
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = settingsExportFileName();
      link.rel = 'noopener';
      document.body.appendChild(link);
      link.click();
      link.remove();
      // 部分浏览器需要等下载开始后再回收 objectURL
      window.setTimeout(() => {
        try {
          URL.revokeObjectURL(url);
        } catch {
          // objectURL 回收失败不影响已发起的下载
        }
      }, 0);
      toast(t('settings.data.exported'), 'success');
    } catch {
      toast(t('settings.data.exportFailed'), 'error');
    }
  }, [settings, t, toast]);

  const handleImportFile = useCallback(
    async (event: ChangeEvent<HTMLInputElement>) => {
      const file = event.target.files?.[0];
      // 同一个文件连续导入两次也要触发 change
      event.target.value = '';
      if (!file) return;
      try {
        const text = await file.text();
        const imported = parseSettingsFile(text);
        // 落到草稿而不是直接提交：用户还能检查、取消，和手动修改同一条路径。
        patchDraft(imported);
        toast(t('settings.data.imported'), 'success');
      } catch {
        toast(t('settings.data.importFailed'), 'error');
      }
    },
    [patchDraft, t, toast],
  );

  const handleResetAll = useCallback(() => {
    patchDraft(defaultSettings);
    if (i18n.language !== DEFAULT_LANGUAGE) {
      changeLanguage(DEFAULT_LANGUAGE);
    }
    setResetAllOpen(false);
  }, [i18n.language, patchDraft]);

  return (
    <>
      <MobileModal
        title={
          <span className="text-base font-semibold text-[var(--color-text-primary)]">
            {t('settings.title')}
          </span>
        }
        open
        onClose={close}
        size="lg"
        width={760}
        className="settings-modal"
        classNames={{ container: 'flex flex-col overflow-hidden' }}
        styles={{
          container: { height: 520 },
          // 让 body 成为可约束的弹性容器，内部内容区自己滚动
          body: { flex: 1, minHeight: 0, display: 'flex', overflow: 'hidden' },
        }}
        footer={
          <div className="settings-footer flex w-full items-center justify-between gap-3">
            <span
              className="min-w-0 truncate text-xs text-[var(--color-text-muted)]"
              aria-live="polite"
            >
              {dirtyCount > 0
                ? t('settings.dirty', { count: dirtyCount })
                : null}
            </span>
            <div className="flex items-center gap-2">
              <UiButton
                type="button"
                onClick={close}
                className="inline-flex h-9 items-center justify-center rounded-[var(--radius-btn)] px-3.5 text-sm font-medium text-[var(--color-text-secondary)] transition-colors hover:bg-[var(--color-surface-hover)] hover:text-[var(--color-text-primary)]"
              >
                {t('settings.cancel')}
              </UiButton>
              <UiButton
                type="button"
                onClick={save}
                disabled={dirtyCount === 0}
                className="inline-flex h-9 items-center justify-center rounded-[var(--radius-btn)] bg-[var(--color-accent)] px-3.5 text-sm font-medium text-[var(--color-text-on-accent)] transition-colors hover:bg-[var(--color-accent-hover)] disabled:cursor-not-allowed disabled:bg-[var(--color-surface-hover)] disabled:text-[var(--color-text-muted)]"
              >
                {t('settings.save')}
              </UiButton>
            </div>
          </div>
        }
      >
        <div className="settings-body flex min-h-0 w-full flex-1 flex-col md:flex-row">
          <nav
            role="tablist"
            aria-orientation="vertical"
            aria-label={t('settings.title')}
            className="settings-tabs flex shrink-0 gap-0.5 overflow-x-auto border-b border-[var(--color-border)] px-2 py-2 md:w-[168px] md:flex-col md:overflow-x-hidden md:border-b-0 md:border-r md:border-r-[var(--color-border-subtle)] md:px-3 md:py-4"
          >
            {TAB_META.map((tab, index) => {
              const selected = activeTab === tab.id;
              const Icon = tab.icon;
              return (
                <UiButton
                  key={tab.id}
                  ref={(node) => {
                    tabsRef.current[index] = node;
                  }}
                  type="button"
                  role="tab"
                  id={`settings-tab-${tab.id}`}
                  aria-selected={selected}
                  aria-controls={`settings-panel-${tab.id}`}
                  tabIndex={selected ? 0 : -1}
                  onClick={() => activateTab(tab.id)}
                  onKeyDown={(event) => handleTabKeyDown(event, index)}
                  className={`settings-tab relative flex shrink-0 items-center gap-2 whitespace-nowrap rounded-[var(--radius-btn)] px-3 py-2 text-left text-sm transition-colors md:gap-3 ${
                    selected
                      ? 'bg-[color-mix(in_srgb,var(--color-accent)_12%,transparent)] font-medium text-[var(--color-text-primary)] md:shadow-[inset_2px_0_0_0_var(--color-accent)]'
                      : 'text-[var(--color-text-secondary)] hover:bg-[var(--color-surface-hover)] hover:text-[var(--color-text-primary)]'
                  }`}
                >
                  <Icon
                    size={16}
                    className={selected ? 'text-[var(--color-accent)]' : ''}
                  />
                  <span>{t(tab.labelKey)}</span>
                </UiButton>
              );
            })}
          </nav>

          <div className="settings-content min-h-0 flex-1 overflow-y-auto px-6 py-3">
            <div
              ref={paneRef}
              id={`settings-panel-${activeTab}`}
              role="tabpanel"
              aria-labelledby={`settings-tab-${activeTab}`}
              tabIndex={0}
              className="settings-pane flex flex-col gap-3 outline-none"
            >
              <h3 className="m-0 text-sm font-semibold tracking-tight text-[var(--color-text-primary)]">
                {t(
                  activeTab === 'security'
                    ? 'settings.changePassword.title'
                    : activeTab === 'about'
                      ? 'settings.aboutTitle'
                      : `settings.${activeTab}`,
                )}
              </h3>

              <div className="relative">
                <Search
                  size={14}
                  className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-[var(--color-text-muted)]"
                />
                <UiInput
                  type="search"
                  value={query}
                  onChange={(event) => setQuery(event.target.value)}
                  placeholder={t('settings.search', {
                    defaultValue: '搜索设置项',
                  })}
                  aria-label={t('settings.search', {
                    defaultValue: '搜索设置项',
                  })}
                  className="h-9 w-full rounded-lg border border-[var(--color-border)] bg-[var(--color-surface)] pl-9 pr-3 text-sm text-[var(--color-text-primary)] placeholder:text-[var(--color-text-muted)] focus-visible:border-[var(--color-accent)] focus-visible:outline-none"
                />
              </div>

              {normalizedQuery ? (
                <SettingsSearchResults query={query} onSelect={jumpToEntry} />
              ) : (
                <>
                  {activeTab === 'general' && (
                    <div className="flex flex-col">
                      <div
                        data-setting="language"
                        className={`settings-row flex items-center justify-between gap-6 rounded-[var(--radius-btn)] px-2 py-3 transition-colors ${
                          highlightKey === 'language'
                            ? 'bg-[color-mix(in_srgb,var(--color-accent)_10%,transparent)] ring-1 ring-[color-mix(in_srgb,var(--color-accent)_35%,transparent)]'
                            : ''
                        }`}
                      >
                        <div className="min-w-0 flex-1">
                          <label
                            htmlFor="settings-language"
                            className="text-sm text-[var(--color-text-primary)]"
                          >
                            {t('settings.language')}
                          </label>
                          <p className="mt-0.5 text-xs text-[var(--color-text-muted)]">
                            {t('settings.languageDesc')}
                          </p>
                        </div>
                        <UiSelect
                          id="settings-language"
                          className="h-[34px] min-w-[140px] cursor-pointer rounded-[var(--radius-btn)] border border-[var(--color-border)] bg-[var(--color-surface-raised)] px-2 text-sm text-[var(--color-text-primary)] focus:border-[var(--color-accent)] focus:outline-none"
                          value={i18n.language}
                          onChange={(event) =>
                            changeLanguage(event.target.value)
                          }
                        >
                          <option value="zh-CN">{t('lang.zh')}</option>
                          <option value="en-US">{t('lang.en')}</option>
                        </UiSelect>
                      </div>
                      {renderRows('general')}

                      <div className="mt-1 flex flex-col gap-2.5 rounded-[var(--radius-card)] border border-[var(--color-border)] bg-[var(--color-surface-raised)] px-4 py-3">
                        <div>
                          <p className="text-sm text-[var(--color-text-primary)]">
                            {t('settings.data.title')}
                          </p>
                          <p className="mt-0.5 text-xs leading-relaxed text-[var(--color-text-muted)]">
                            {t('settings.data.description')}
                          </p>
                        </div>
                        <div className="flex flex-wrap gap-2">
                          <UiButton
                            type="button"
                            onClick={handleExport}
                            className={secondaryButtonClass}
                          >
                            <Download size={14} />
                            {t('settings.data.export')}
                          </UiButton>
                          <UiButton
                            type="button"
                            onClick={() => fileInputRef.current?.click()}
                            className={secondaryButtonClass}
                          >
                            <Upload size={14} />
                            {t('settings.data.import')}
                          </UiButton>
                          <UiButton
                            type="button"
                            onClick={() => setResetAllOpen(true)}
                            className={`${secondaryButtonClass} text-[var(--color-danger)] hover:text-[var(--color-danger)]`}
                          >
                            <RotateCcw size={14} />
                            {t('settings.data.resetAll')}
                          </UiButton>
                        </div>
                        <input
                          ref={fileInputRef}
                          type="file"
                          accept="application/json,.json"
                          className="hidden"
                          onChange={handleImportFile}
                          aria-hidden="true"
                          tabIndex={-1}
                        />
                      </div>
                    </div>
                  )}

                  {activeTab === 'chat' && (
                    <div className="flex flex-col">{renderRows('chat')}</div>
                  )}

                  {activeTab === 'appearance' && (
                    <div className="flex flex-col">
                      {renderRows('appearance')}
                    </div>
                  )}

                  {activeTab === 'security' && (
                    <ChangePasswordForm onSuccess={handlePasswordChanged} />
                  )}

                  {activeTab === 'about' && (
                    <>
                      <div className="flex w-full flex-wrap items-center gap-4 rounded-[var(--radius-card)] border border-[var(--color-border)] bg-[var(--color-surface-raised)] px-5 py-4">
                        <div className="grid h-12 w-12 shrink-0 place-items-center rounded-[14px] bg-[color-mix(in_srgb,var(--color-accent)_18%,transparent)] text-[var(--color-accent)]">
                          <Info size={24} />
                        </div>
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center gap-2">
                            <span className="text-lg font-semibold tracking-tight text-[var(--color-text-primary)]">
                              RagBase
                            </span>
                            <span className="rounded bg-[color-mix(in_srgb,var(--color-accent)_12%,transparent)] px-1.5 py-0.5 text-[11px] font-medium text-[var(--color-accent-soft)]">
                              v {APP_VERSION}
                            </span>
                          </div>
                          <p className="mt-0.5 text-xs text-[var(--color-text-muted)]">
                            {t('settings.aboutDesc')}
                          </p>
                        </div>
                      </div>

                      <div className="flex flex-col">
                        {[
                          ['settings.version', APP_VERSION],
                          [
                            'settings.buildNumber',
                            BUILD_SHA ||
                              t('settings.notInjected', {
                                defaultValue: '未注入',
                              }),
                          ],
                          [
                            'settings.buildTime',
                            formatBuildTime() ||
                              t('settings.notInjected', {
                                defaultValue: '未注入',
                              }),
                          ],
                          ['settings.license', 'MIT'],
                        ].map(([labelKey, value]) => (
                          <div
                            key={labelKey}
                            className="flex items-center justify-between gap-4 border-b border-[var(--color-border-subtle)] py-2.5 last:border-b-0"
                          >
                            <span className="text-xs text-[var(--color-text-muted)]">
                              {t(labelKey)}
                            </span>
                            <span className="text-[13px] text-[var(--color-text-primary)]">
                              {value}
                            </span>
                          </div>
                        ))}
                      </div>
                    </>
                  )}
                </>
              )}
            </div>
          </div>
        </div>
      </MobileModal>

      {resetAllOpen && (
        <ConfirmDialog
          title={t('settings.data.resetAllTitle')}
          message={t('settings.data.resetAllMessage')}
          confirmLabel={t('settings.data.resetAll')}
          danger
          width={420}
          onConfirm={handleResetAll}
          onCancel={() => setResetAllOpen(false)}
        />
      )}
    </>
  );
}
