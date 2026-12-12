/** 管理视图标识：由 URL pathname 派生（viewRoutes），阶段 B 后随路由表直读 */
export type ManageView =
  | 'chat'
  | 'knowledgeItems'
  | 'monitoring'
  | 'retrieval-logs'
  | 'admin-users'
  | 'knowledge-bases'
  | 'models';

/** 管理视图内二级页面：详情 / 导入。阶段 B 后由嵌套路由直接表达，随 viewRoutes 一起删除 */
export type ManageChildView = 'list' | 'detail' | 'import';
