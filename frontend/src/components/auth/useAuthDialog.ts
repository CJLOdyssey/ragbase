import { useEffect, useRef, type RefObject } from 'react';
import { type AuthModalView } from './AuthContext';

const FOCUSABLE_SELECTOR =
  'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

/**
 * 认证弹窗的可访问性副作用：
 * - 打开时锁定页面滚动
 * - Esc 关闭
 * - Tab / Shift+Tab 在弹窗内循环
 * - 关闭后把焦点归还给触发元素
 */
export function useAuthDialog(
  onClose: () => void,
  view: AuthModalView,
): RefObject<HTMLDivElement> {
  const dialogRef = useRef<HTMLDivElement>(null);
  const previouslyFocused = useRef<HTMLElement | null>(null);
  const onCloseRef = useRef(onClose);

  useEffect(() => {
    onCloseRef.current = onClose;
  }, [onClose]);

  useEffect(() => {
    previouslyFocused.current =
      document.activeElement instanceof HTMLElement
        ? document.activeElement
        : null;
    const bodyOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';

    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === 'Escape') {
        event.preventDefault();
        onCloseRef.current();
        return;
      }

      if (event.key !== 'Tab') return;

      const dialog = dialogRef.current;
      if (!dialog) return;

      const focusable = Array.from(
        dialog.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR),
      ).filter((element) => element.getClientRects().length > 0);

      if (focusable.length === 0) {
        event.preventDefault();
        dialog.focus();
        return;
      }

      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      const active = document.activeElement;

      if (event.shiftKey) {
        if (active === first || !dialog.contains(active)) {
          event.preventDefault();
          last.focus();
        }
      } else if (active === last || !dialog.contains(active)) {
        event.preventDefault();
        first.focus();
      }
    }

    document.addEventListener('keydown', handleKeyDown);

    return () => {
      document.removeEventListener('keydown', handleKeyDown);
      document.body.style.overflow = bodyOverflow;
      previouslyFocused.current?.focus?.();
    };
  }, []);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;

    // 通过 Tab 键或鼠标切换登录/注册时，焦点应停留在 Tab 上；
    // 仅在打开弹窗、切换到忘记密码等非 Tab 场景下聚焦首个输入框。
    const active = document.activeElement;
    if (
      active instanceof HTMLElement &&
      active.getAttribute('role') === 'tab' &&
      dialog.contains(active)
    ) {
      return;
    }

    const target = dialog.querySelector<HTMLElement>(
      '[data-autofocus], input:not([disabled])',
    );
    target?.focus();
  }, [view]);

  return dialogRef;
}
