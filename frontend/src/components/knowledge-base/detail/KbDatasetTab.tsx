import type { KnowledgeBase } from '@/data/knowledge_bases';
import { KnowledgeItemsWorkspace } from '../../knowledge-items/KnowledgeItemsPage';

interface KbDatasetTabProps {
  kb: KnowledgeBase;
}

/**
 * 数据集 Tab：直接渲染扁平文件表。
 * 页级标题、统计卡和四组筛选已收敛到文件表工具栏，避免与顶部 Tab 重复。
 */
export default function KbDatasetTab({ kb }: KbDatasetTabProps) {
  return (
    <section
      className="kb-dataset-tab"
      id="kb-detail-panel-dataset"
      role="tabpanel"
      aria-labelledby="kb-detail-tab-dataset"
      data-testid="kb-dataset-tab"
    >
      <div className="kb-dataset-tab__workspace">
        <KnowledgeItemsWorkspace
          scopeKbId={kb.id}
          scopeKbName={kb.name}
          embedded
          datasetView
        />
      </div>
    </section>
  );
}
