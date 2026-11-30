/**
 * useRowMenu —— “更多”行菜单状态机（SRP）。
 *
 * 负责：打开的 id、根据触发元素的 bounding rect 计算出的 portal 位置，
 * 以及点击外部关闭。定位/点击相关逻辑保留在此处，
 * 使列表行只需组合菜单项。
 */
import { useEffect, useRef, useState } from 'react';

export interface RowMenuPosition {
  top: number;
  right: number;
}

interface Options {
  /** 容器 ref —— 在其内部点击不会关闭菜单。 */
  containerRef?: React.RefObject<HTMLElement | null>;
  /** 菜单 ref —— 在 portal 菜单内部点击不会关闭它。 */
  menuRef?: React.RefObject<HTMLElement | null>;
}

export function useRowMenu({ containerRef, menuRef }: Options = {}) {
  const [openId, setOpenId] = useState<string | null>(null);
  const [pos, setPos] = useState<RowMenuPosition | null>(null);
  const triggerRefs = useRef<Map<string, HTMLElement>>(new Map());

  useEffect(() => {
    const handler = (e: MouseEvent) => {
      const target = e.target as Node;
      if (menuRef?.current && menuRef.current.contains(target)) return;
      if (containerRef?.current && containerRef.current.contains(target))
        return;
      setOpenId(null);
    };
    document.addEventListener('mousedown', handler);
    return () => document.removeEventListener('mousedown', handler);
  }, [containerRef, menuRef]);

  const registerTrigger = (id: string, el: HTMLElement | null) => {
    if (el) triggerRefs.current.set(id, el);
    else triggerRefs.current.delete(id);
  };

  /** 切换 `id` 对应菜单的开关，并根据其触发元素计算位置。 */
  const toggle = (id: string) => {
    const el = triggerRefs.current.get(id);
    if (el) {
      const rect = el.getBoundingClientRect();
      setPos({
        top: rect.bottom + 6,
        right: window.innerWidth - rect.right,
      });
    }
    setOpenId((cur) => (cur === id ? null : id));
  };

  const close = () => setOpenId(null);

  return { openId, pos, registerTrigger, toggle, close };
}
