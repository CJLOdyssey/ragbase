import SidebarToggle from '../../studio/SidebarToggle';
import type { KnowledgeBase } from '@/data/knowledge_bases';
import UiButton from '@/ui/button';
import { useTranslation } from 'react-i18next';
import KbDetailTabs from './KbDetailTabs';
import type { KbDetailTab } from './kbDetailTypes';

interface KbDetailTopBarProps {
  kb: KnowledgeBase;
  active: KbDetailTab;
  onBack: () => void;
  onChange: (tab: KbDetailTab) => void;
  canSearch?: boolean;
  onExport?: () => void;
}

/**
 * 详情页顶部导航 —— 对应参考 HTML 的 .d-nav：
 * 左侧面包屑、中央 Tab、右侧留白；窄屏改为面包屑独占一行。
 */
export default function KbDetailTopBar({
  kb,
  active,
  onBack,
  onChange,
  canSearch = true,
  onExport,
}: KbDetailTopBarProps) {
  const { t } = useTranslation();

  return (
    <header className="kb-workbench-nav">
      <nav
        className="kb-workbench-crumbs"
        aria-label={t('kb.detail.breadcrumbLabel', {
          defaultValue: '知识库路径',
        })}
      >
        {/* 侧栏收起时在此处提供唯一入口，页面因此不再需要顶部通栏 */}
        <SidebarToggle />
        <UiButton type="button" onClick={onBack}>
          {t('kb.detail.root', { defaultValue: '根目录' })}
        </UiButton>
        <span className="kb-workbench-crumbs__sep" aria-hidden="true">
          /
        </span>
        <span className="kb-workbench-crumbs__current" title={kb.name}>
          {kb.name}
        </span>
      </nav>

      <KbDetailTabs active={active} onChange={onChange} canSearch={canSearch} />

      <div className="kb-workbench-nav__tail">
        {onExport && (
          <UiButton
            type="button"
            onClick={onExport}
            className="inline-flex h-8 items-center gap-1.5 rounded-md border border-[var(--kb-card-border)] bg-[var(--kb-card-bg)] px-2.5 text-xs font-medium text-[var(--kb-text)] hover:border-[var(--color-accent-muted)]"
            data-testid="kb-detail-export"
          >
            {t('kb.transfer.exportEntry', { defaultValue: '导出知识库归档' })}
          </UiButton>
        )}
      </div>
    </header>
  );
}
