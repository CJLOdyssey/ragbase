import { useEffect, useRef, type RefObject } from 'react';
import { type AuthModalView } from './AuthContext';

/**
 * 认证弹窗的内容区焦点管理。
 *
 * 弹窗壳层的滚动锁定、Esc、Tab 循环与焦点归还交给 antd Modal；
 * 这里只处理 antd 不知道的业务细节：打开或切换视图时聚焦首个输入框。
 */
export function useAuthDialog(view: AuthModalView): RefObject<HTMLDivElement> {
  const contentRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const content = contentRef.current;
    if (!content) return;

    const active = document.activeElement;
    if (
      active instanceof HTMLElement &&
      active.getAttribute('role') === 'tab' &&
      content.contains(active)
    ) {
      return;
    }

    const target = content.querySelector<HTMLElement>(
      '[data-autofocus], input:not([disabled])',
    );
    target?.focus();
  }, [view]);

  return contentRef;
}
