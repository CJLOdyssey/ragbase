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

      <div className="kb-workbench-nav__tail" aria-hidden="true" />
    </header>
  );
}
