import { useTranslation } from 'react-i18next';
import type { KbDetailTab } from './kbDetailTypes';
import UiButton from '@/ui/button';

interface KbDetailTabsProps {
  active: KbDetailTab;
  onChange: (tab: KbDetailTab) => void;
  /** 搜索测试需要 admin/auditor；无权限时不展示该 Tab。 */
  canSearch?: boolean;
}

const TABS: Array<{
  id: KbDetailTab;
  labelKey: string;
  fallback: string;
}> = [
  { id: 'dataset', labelKey: 'kb.detail.tabDataset', fallback: '数据集' },
  { id: 'search', labelKey: 'kb.detail.tabSearch', fallback: '搜索测试' },
];

export default function KbDetailTabs({
  active,
  onChange,
  canSearch = true,
}: KbDetailTabsProps) {
  const { t } = useTranslation();
  const visibleTabs = canSearch
    ? TABS
    : TABS.filter((tab) => tab.id !== 'search');
  return (
    <div
      className="kb-workbench-tabs"
      role="tablist"
      aria-label={t('kb.detail.tabsLabel', { defaultValue: '知识库视图' })}
    >
      {visibleTabs.map((tab) => {
        const selected = active === tab.id;
        return (
          <UiButton
            key={tab.id}
            type="button"
            role="tab"
            aria-selected={selected}
            aria-controls={`kb-detail-panel-${tab.id}`}
            id={`kb-detail-tab-${tab.id}`}
            className={`kb-workbench-tab${selected ? ' is-active' : ''}`}
            onClick={() => onChange(tab.id)}
          >
            {t(tab.labelKey, { defaultValue: tab.fallback })}
          </UiButton>
        );
      })}
    </div>
  );
}
