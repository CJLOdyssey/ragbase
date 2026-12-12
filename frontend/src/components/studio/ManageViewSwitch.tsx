import { lazy } from 'react';

const KnowledgeItemsPage = lazy(
  () => import('../knowledge-items/KnowledgeItemsPage'),
);
const KnowledgeItemDetailPage = lazy(
  () => import('../knowledge-items/KnowledgeItemDetailPage'),
);
const QualityMonitor = lazy(() => import('../monitoring/QualityMonitor'));
const RetrievalLogPage = lazy(
  () => import('../retrieval-logs/RetrievalLogPage'),
);
const AdminUsersPage = lazy(() => import('../admin/AdminUsersPage'));
const KnowledgeBasePage = lazy(
  () => import('../knowledge-base/KnowledgeBasePage'),
);
const KnowledgeBaseDetailPage = lazy(
  () => import('../knowledge-base/KnowledgeBaseDetailPage'),
);
const KnowledgeImportPage = lazy(
  () => import('../knowledge-items/import-page/KnowledgeImportPage'),
);
const ModelCenterPage = lazy(() => import('../settings/model-center/ModelCenterPage'));

/**
 * 管理页分派：把 `视图/二级页 → 页面` 的映射从主组件里抽出来。
 * 主组件原本已贴着复杂度上限（15），每加一个页面都会溢出；
 * 用 switch 集中表达，新增页面只需在这里加一个 case。
 *
 * TODO(issue #TODO, P1, @frontend): 阶段 B 中本组件连同 viewRoutes 一起删除——
 * 各管理页改由 App.tsx 嵌套路由直接渲染（详情/导入并入父路由）；移除条件：管理页
 * 路由全部落地。
 */
export default function ManageViewSwitch({
  activeView,
  childView,
}: {
  activeView: import('./viewRoutes').ManageView;
  childView: import('./viewRoutes').ManageChildView;
}) {
  switch (activeView) {
    case 'knowledgeItems':
      return childView === 'detail' ? (
        <KnowledgeItemDetailPage />
      ) : (
        <KnowledgeItemsPage />
      );
    case 'monitoring':
      return <QualityMonitor />;
    case 'retrieval-logs':
      return <RetrievalLogPage />;
    case 'admin-users':
      return <AdminUsersPage />;
    case 'models':
      return <ModelCenterPage />;
    case 'knowledge-bases':
      if (childView === 'import') return <KnowledgeImportPage />;
      return childView === 'detail' ? (
        <KnowledgeBaseDetailPage />
      ) : (
        <KnowledgeBasePage />
      );
    default:
      return null;
  }
}
