import { useEffect, useRef, useState } from 'react';
import { ChevronDown } from '@/components/icons/modules';
import type { WizardParserConfig } from './import_wizard_types';

export type ChunkCondition = WizardParserConfig['chunkCondition'];

interface ChunkConditionSelectProps {
  value: ChunkCondition;
  onChange: (value: ChunkCondition) => void;
  options: { value: ChunkCondition; label: string }[];
}

/**
 * 分块条件下的自绘下拉——对齐参考实现的三选项面板。
 *
 * 原生 <select> 的展开面板由系统绘制、无法统一视觉，这里改为轻量浮层：
 * 点击外部或按 Esc 关闭；选项高亮当前值。
 */
export default function ChunkConditionSelect({
  value,
  onChange,
  options,
}: ChunkConditionSelectProps) {
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);
  const current = options.find((item) => item.value === value) ?? options[0];

  useEffect(() => {
    if (!open) return;
    const onPointerDown = (event: MouseEvent) => {
      if (!rootRef.current?.contains(event.target as Node)) setOpen(false);
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setOpen(false);
    };
    document.addEventListener('mousedown', onPointerDown);
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('mousedown', onPointerDown);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [open]);

  return (
    <div className="relative w-64" ref={rootRef}>
      <button
        type="button"
        aria-haspopup="listbox"
        aria-expanded={open}
        data-testid="wizard-chunkCondition"
        onClick={() => setOpen((prev) => !prev)}
        className="flex h-9 w-full items-center justify-between gap-2 rounded-lg border border-[var(--color-border)] bg-[var(--color-surface)] px-3 text-left text-sm text-[var(--color-text-primary)] hover:border-[var(--color-border-strong)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--color-accent)]"
      >
        <span className="truncate">{current?.label}</span>
        <ChevronDown
          size={14}
          aria-hidden="true"
          className={`shrink-0 text-[var(--color-text-muted)] transition-transform ${open ? 'rotate-180' : ''}`}
        />
      </button>

      {open && (
        <ul
          role="listbox"
          aria-label="分块条件"
          data-testid="wizard-chunkCondition-menu"
          className="absolute left-0 top-[calc(100%+4px)] z-30 m-0 w-full list-none rounded-lg border border-[var(--color-border)] bg-[var(--color-surface-raised)] p-1 shadow-lg"
        >
          {options.map((item) => {
            const active = item.value === value;
            return (
              <li key={item.value}>
                <button
                  type="button"
                  role="option"
                  aria-selected={active}
                  data-testid={`wizard-chunkCondition-${item.value}`}
                  onClick={() => {
                    onChange(item.value);
                    setOpen(false);
                  }}
                  className={`flex w-full items-center rounded-md px-3 py-2 text-left text-sm transition-colors ${
                    active
                      ? 'bg-[var(--color-surface-hover)] font-medium text-[var(--color-text-primary)]'
                      : 'text-[var(--color-text-secondary)] hover:bg-[var(--color-surface-hover)]'
                  }`}
                >
                  {item.label}
                </button>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
