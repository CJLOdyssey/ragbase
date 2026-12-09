import { useEffect, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { Box, Check, ChevronDown } from '@/components/icons/modules';
import type { ModelInfo } from '@/data/models';
import UiButton from '@/ui/button';
import { modelOptionIcon } from './model_option_icon';

export interface ModelOption {
  value: string;
  label: string;
  icon?: ReactNode;
}

export function modelOptions(
  models: ModelInfo[],
  current: string,
): ModelOption[] {
  const seen = new Set<string>();
  const options: ModelOption[] = models.map((model) => ({
    value: model.id,
    label: model.label || model.id,
    icon: modelOptionIcon(model),
  }));
  for (const option of options) seen.add(option.value);
  // 已绑定的模型可能不在当前密钥的模型列表里 —— 仍允许原值回显，
  // 否则编辑旧知识库会把模型静默清空。
  if (current && !seen.has(current)) {
    options.unshift({ value: current, label: current });
  }
  return options;
}

export default function ModelSelect({
  value,
  onChange,
  options,
  placeholder,
  label,
  icon,
  invalid,
}: {
  value: string;
  onChange: (value: string) => void;
  options: ModelOption[];
  placeholder?: string;
  label: string;
  icon: ReactNode;
  invalid?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const [menuPos, setMenuPos] = useState<{
    top: number;
    left: number;
    width: number;
    maxHeight: number;
  } | null>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);

  const closeMenu = () => {
    setOpen(false);
    setMenuPos(null);
  };

  const openMenu = () => {
    const trigger = triggerRef.current;
    if (!trigger) return;
    const rect = trigger.getBoundingClientRect();
    const width = rect.width;
    const estimated = Math.min(240, Math.max(64, options.length * 34 + 8));
    const below = window.innerHeight - rect.bottom - 8;
    const above = rect.top - 8;
    const openUp = below < Math.min(estimated, 160) && above > below;
    const maxHeight = Math.max(96, Math.min(240, openUp ? above : below));
    const top = openUp
      ? Math.max(8, rect.top - Math.min(estimated, maxHeight) - 4)
      : rect.bottom + 4;
    const left = Math.max(
      8,
      Math.min(rect.left, window.innerWidth - width - 8),
    );
    setMenuPos({ top, left, width, maxHeight });
    setOpen(true);
  };

  useEffect(() => {
    if (!open) return;
    const onPointerDown = (event: PointerEvent) => {
      const target = event.target as Node;
      if (
        triggerRef.current?.contains(target) ||
        menuRef.current?.contains(target)
      ) {
        return;
      }
      closeMenu();
    };
    const onViewportChange = () => closeMenu();
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') closeMenu();
    };
    document.addEventListener('pointerdown', onPointerDown, true);
    document.addEventListener('keydown', onKeyDown);
    window.addEventListener('resize', onViewportChange);
    window.addEventListener('scroll', onViewportChange);
    return () => {
      document.removeEventListener('pointerdown', onPointerDown, true);
      document.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('resize', onViewportChange);
      window.removeEventListener('scroll', onViewportChange);
    };
  }, [open]);

  const selected = options.find((option) => option.value === value);

  return (
    <div className="kb-create__select-wrap" data-field-label={label}>
      <UiButton
        ref={triggerRef}
        type="button"
        className={`kb-create__select${
          invalid ? ' is-error' : ''
        }${open ? ' is-open' : ''}`}
        aria-label={label}
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-invalid={invalid || undefined}
        onClick={() => (open ? closeMenu() : openMenu())}
      >
        <span className="kb-create__model-icon is-brand" aria-hidden="true">
          {icon}
        </span>
        <span
          className={`kb-create__select-value${
            selected ? '' : ' is-placeholder'
          }`}
        >
          {selected?.label || placeholder || value || '—'}
        </span>
        <ChevronDown size={13} className="kb-create__chev" aria-hidden="true" />
      </UiButton>

      {open &&
        menuPos &&
        createPortal(
          <div
            ref={menuRef}
            className="kb-create__menu"
            role="listbox"
            aria-label={label}
            style={{
              top: menuPos.top,
              left: menuPos.left,
              width: menuPos.width,
              maxHeight: menuPos.maxHeight,
            }}
          >
            {options.length === 0 ? (
              <div className="kb-create__menu-empty">{placeholder || '—'}</div>
            ) : (
              options.map((option) => {
                const active = option.value === value;
                return (
                  <UiButton
                    key={option.value || '__unset'}
                    type="button"
                    role="option"
                    aria-selected={active}
                    className={`kb-create__menu-item${
                      active ? ' is-selected' : ''
                    }`}
                    onClick={() => {
                      onChange(option.value);
                      closeMenu();
                      triggerRef.current?.focus();
                    }}
                  >
                    <span className="kb-create__menu-icon" aria-hidden="true">
                      {option.icon ?? <Box size={16} strokeWidth={2} />}
                    </span>
                    <span className="kb-create__menu-label">
                      {option.label}
                    </span>
                    {active && (
                      <Check
                        size={14}
                        className="kb-create__menu-check"
                        aria-hidden="true"
                      />
                    )}
                  </UiButton>
                );
              })
            )}
          </div>,
          document.body,
        )}
    </div>
  );
}
