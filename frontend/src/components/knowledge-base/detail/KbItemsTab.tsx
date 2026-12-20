import type { KnowledgeBase } from '@/data/knowledge_bases';
import { KnowledgeItemsPanel } from '../../knowledge-items/KnowledgeItemsPage';

interface KbItemsTabProps {
  kb: KnowledgeBase;
}

/**
 * 知识条目 Tab：直接渲染扁平文件表。
 * 页级标题、统计卡和四组筛选已收敛到文件表工具栏，避免与顶部 Tab 重复。
 */
export default function KbItemsTab({ kb }: KbItemsTabProps) {
  return (
    <section
      className="kb-items-tab"
      id="kb-view-panel-items"
      role="tabpanel"
      aria-labelledby="kb-detail-tab-items"
      data-testid="kb-items-tab"
    >
      <div className="kb-items-tab__body">
        <KnowledgeItemsPanel
          scopeKbId={kb.id}
          scopeKbName={kb.name}
          embedded
          listView
        />
      </div>
    </section>
  );
}
