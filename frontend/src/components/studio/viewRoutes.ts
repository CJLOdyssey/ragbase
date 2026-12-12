import type { ManageChildView, ManageView } from './viewTypes';

export type { ManageChildView, ManageView } from './viewTypes';

const VIEW_PATH_MAP: Record<Exclude<ManageView, 'chat'>, string> = {
  knowledgeItems: '/knowledge-items',
  monitoring: '/monitoring',
  'retrieval-logs': '/retrieval-logs',
  'admin-users': '/admin-users',
  'knowledge-bases': '/knowledge-bases',
  models: '/models',
};

/** 管理视图 → URL 路径 */
export function viewToPath(view: ManageView): string {
  if (view === 'chat') return '/';
  return VIEW_PATH_MAP[view];
}

/** URL path → 管理视图（找不到时回落 chat） */
export function pathToView(pathname: string): ManageView {
  const entry = (Object.entries(VIEW_PATH_MAP) as [string, string][]).find(
    ([, p]) => p === pathname,
  );
  if (entry) return entry[0] as Exclude<ManageView, 'chat'>;

  // /chat/:sessionId → 聊天页
  if (pathname.startsWith('/chat/')) return 'chat';

  // /knowledge-bases/:kbId → 知识库详情（归属知识库视图）
  if (pathname.startsWith('/knowledge-bases/')) return 'knowledge-bases';

  // /knowledge-items/:id → 资源详情（归属知识条目视图）
  if (pathname.startsWith('/knowledge-items/')) return 'knowledgeItems';

  return 'chat';
}

/** 视图内二级页：详情 vs 列表 vs 导入。阶段 B 后由嵌套路由直读，本函数随之删除 */
export function pathToChildView(pathname: string): ManageChildView {
  if (pathname.endsWith('/import')) return 'import';
  if (
    pathname.startsWith('/knowledge-bases/') ||
    pathname.startsWith('/knowledge-items/')
  ) {
    return 'detail';
  }
  return 'list';
}
