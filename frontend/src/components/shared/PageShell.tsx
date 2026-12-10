import type { ReactNode } from 'react';
import '../../styles/page-shell.css';

export interface PageShellProps {
  children: ReactNode;
  /** 追加到白色面板上的类名，仅在需要页面级微调时使用。 */
  className?: string;
}

/**
 * 一级管理页统一外壳：12px 灰框 + 一整块白色圆角面板。
 *
 * 页头、筛选行、列表都放进同一块白板里，页面底色只在最外圈露出一条细边，
 * 不再出现「灰底 + 若干独立白卡」导致的大片裸灰。
 * 与知识库详情页的 .kb-workbench-page 同一套视觉逻辑。
 */
export default function PageShell({ children, className }: PageShellProps) {
  return (
    <div className="page-shell">
      <div
        className={
          className ? `page-shell__panel ${className}` : 'page-shell__panel'
        }
      >
        {children}
      </div>
    </div>
  );
}
