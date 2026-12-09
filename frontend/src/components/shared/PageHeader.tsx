import type { ReactNode } from 'react';
import '../../styles/page-header.css';

export interface PageHeaderProps {
  /** 页面标题；置空时只渲染控制行（用于详情页嵌入）。 */
  title?: ReactNode;
  description?: ReactNode;
  /** 标题左侧图标或徽标。 */
  leading?: ReactNode;
  /** 右侧主行动区。 */
  actions?: ReactNode;
  /** 标题下方的搜索 / 筛选 / 日期等控制区。 */
  children?: ReactNode;
  /** 标题与控制区之间独占一行的附加块（如读数带），不影响既有页面。 */
  extra?: ReactNode;
  /** stacked：标题在上、控制行在下；inline：标题 / 控制 / 行动同排（知识库列表）。 */
  variant?: 'stacked' | 'inline';
  /** 去掉页头自身的内边距与分隔线（由外层容器负责）。 */
  flush?: boolean;
  className?: string;
}

export default function PageHeader({
  title,
  description,
  leading,
  actions,
  children,
  extra,
  variant = 'stacked',
  flush = false,
  className = '',
}: PageHeaderProps) {
  const hasHeading = Boolean(title || description || leading);
  const rootClass = [
    'page-header',
    `page-header--${variant}`,
    flush ? 'page-header--flush' : '',
    className,
  ]
    .filter(Boolean)
    .join(' ');

  const body = children ? (
    <div className="page-header__body">{children}</div>
  ) : null;
  const extraNode = extra ? (
    <div className="page-header__extra">{extra}</div>
  ) : null;
  const actionsNode = actions ? (
    <div className="page-header__actions">{actions}</div>
  ) : null;

  return (
    <div className={rootClass}>
      {hasHeading ? (
        <div className="page-header__heading">
          {leading}
          <div className="page-header__titles">
            {title ? <h1 className="page-header__title">{title}</h1> : null}
            {description ? (
              <p className="page-header__description">{description}</p>
            ) : null}
          </div>
        </div>
      ) : null}

      {extraNode}

      {variant === 'inline' ? (
        <>
          {body}
          {actionsNode}
        </>
      ) : (
        <div className="page-header__row">
          {body}
          {actionsNode}
        </div>
      )}
    </div>
  );
}
