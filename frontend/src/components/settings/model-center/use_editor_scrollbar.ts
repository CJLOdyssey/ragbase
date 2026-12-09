import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type PointerEvent as ReactPointerEvent,
  type RefObject,
} from 'react';

export function useEditorScrollbar(
  formRef: RefObject<HTMLFormElement | null>,
  railRef: RefObject<HTMLDivElement | null>,
) {
  const [scrollbar, setScrollbar] = useState({
    visible: false,
    top: 0,
    height: 0,
  });
  const dragRef = useRef<{
    startY: number;
    startScrollTop: number;
    max: number;
    thumbHeight: number;
  } | null>(null);

  const syncScrollbar = useCallback(() => {
    const form = formRef.current;
    if (!form) return;
    const max = form.scrollHeight - form.clientHeight;
    const height =
      max > 0
        ? Math.max(
            36,
            Math.round(
              (form.clientHeight * form.clientHeight) / form.scrollHeight,
            ),
          )
        : 0;
    const top =
      max > 0
        ? Math.round(
            (form.scrollTop / max) * (form.clientHeight - height),
          )
        : 0;
    setScrollbar((current) => {
      const visible = max > 0;
      if (
        current.visible === visible &&
        current.top === top &&
        current.height === height
      ) {
        return current;
      }
      return { visible, top, height };
    });
  }, [formRef]);

  useEffect(() => {
    const form = formRef.current;
    if (!form) return;
    const frame = requestAnimationFrame(syncScrollbar);
    form.addEventListener('scroll', syncScrollbar, { passive: true });
    const observer = new ResizeObserver(syncScrollbar);
    observer.observe(form);
    return () => {
      cancelAnimationFrame(frame);
      form.removeEventListener('scroll', syncScrollbar);
      observer.disconnect();
    };
  }, [formRef, syncScrollbar]);

  const startThumbDrag = (event: ReactPointerEvent<HTMLDivElement>) => {
    const form = formRef.current;
    if (!form || event.button !== 0) return;
    const max = form.scrollHeight - form.clientHeight;
    if (max <= 0) return;
    event.preventDefault();
    event.stopPropagation();
    dragRef.current = {
      startY: event.clientY,
      startScrollTop: form.scrollTop,
      max,
      thumbHeight: scrollbar.height,
    };
    event.currentTarget.setPointerCapture(event.pointerId);
  };

  const moveThumbDrag = (event: ReactPointerEvent<HTMLDivElement>) => {
    const form = formRef.current;
    const drag = dragRef.current;
    if (!form || !drag) return;
    const travel = form.clientHeight - drag.thumbHeight;
    if (travel <= 0) return;
    form.scrollTop =
      drag.startScrollTop +
      ((event.clientY - drag.startY) / travel) * drag.max;
  };

  const endThumbDrag = (event: ReactPointerEvent<HTMLDivElement>) => {
    dragRef.current = null;
    if (event.currentTarget.hasPointerCapture(event.pointerId)) {
      event.currentTarget.releasePointerCapture(event.pointerId);
    }
  };

  const jumpToTrackPoint = (event: ReactPointerEvent<HTMLDivElement>) => {
    const form = formRef.current;
    const rail = railRef.current;
    if (!form || !rail || event.button !== 0) return;
    const max = form.scrollHeight - form.clientHeight;
    if (max <= 0) return;
    event.preventDefault();
    const rect = rail.getBoundingClientRect();
    const ratio = Math.min(1, Math.max(0, (event.clientY - rect.top) / rect.height));
    form.scrollTop = ratio * max;
  };

  useEffect(() => {
    const frame = requestAnimationFrame(syncScrollbar);
    return () => cancelAnimationFrame(frame);
  });

  return {
    scrollbar,
    startThumbDrag,
    moveThumbDrag,
    endThumbDrag,
    jumpToTrackPoint,
  };
}
