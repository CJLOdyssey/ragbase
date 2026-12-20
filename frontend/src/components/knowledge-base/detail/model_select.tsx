import { useEffect, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { ProviderIcon } from '@/components/icons/model/ProviderIcon';
import { modelOptionIcon } from '../model_option_icon';
import { Box, Check, ChevronDown } from '@/components/icons/modules';
import type { ModelInfo } from '@/data/models';
import UiButton from '@/ui/button';

interface SelectOption {
  value: string;
  label: string;
  icon?: ReactNode;
}

export default function ModelSelect({
  label,
  value,
  icon,
  tone,
  options,
  onChange,
  disabled,
  required,
}: {
  label: string;
  value: string;
  icon: ReactNode;
  tone: string;
  options: SelectOption[];
  onChange?: (value: string) => void;
  disabled?: boolean;
  required?: boolean;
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

  // 当前值不在候选中时保留一项，避免触发器显示为空。
  const hasValue = options.some((option) => option.value === value);
  const merged = hasValue ? options : [{ value, label: value }, ...options];
  const selected = merged.find((option) => option.value === value);

  const closeMenu = () => {
    setOpen(false);
    setMenuPos(null);
  };

  const openMenu = () => {
    const trigger = triggerRef.current;
    if (!trigger) return;
    const rect = trigger.getBoundingClientRect();
    const width = rect.width;
    const estimated = Math.min(320, Math.max(64, merged.length * 34 + 8));
    const below = window.innerHeight - rect.bottom - 8;
    const above = rect.top - 8;
    const openUp = below < Math.min(estimated, 180) && above > below;
    const maxHeight = Math.max(96, Math.min(320, openUp ? above : below));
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

  return (
    <div className="kb-info__field">
      <span className={`kb-info__label${required ? ' is-required' : ''}`}>
        {required && (
          <span className="kb-info__req" aria-hidden="true">
            *
          </span>
        )}
        <span>{label}</span>
      </span>
      <div className="kb-info__select-wrap">
        <UiButton
          ref={triggerRef}
          type="button"
          className={`kb-info__select${open ? ' is-open' : ''}`}
          aria-label={label}
          aria-haspopup="listbox"
          aria-expanded={open}
          disabled={disabled}
          onClick={() => (open ? closeMenu() : openMenu())}
        >
          <span
            className="kb-info__model-badge"
            style={{
              background: `color-mix(in srgb, ${tone} 14%, transparent)`,
              color: tone,
            }}
            aria-hidden="true"
          >
            {icon}
          </span>
          <span className="kb-info__select-value">
            {selected?.label || value || '—'}
          </span>
          <ChevronDown className="kb-info__chev" size={14} aria-hidden="true" />
        </UiButton>

        {open &&
          menuPos &&
          createPortal(
            <div
              ref={menuRef}
              className="kb-info__menu"
              role="listbox"
              aria-label={label}
              style={{
                top: menuPos.top,
                left: menuPos.left,
                width: menuPos.width,
                maxHeight: menuPos.maxHeight,
              }}
            >
              {merged.length === 0 ? (
                <div className="kb-info__menu-empty">—</div>
              ) : (
                merged.map((option) => {
                  const active = option.value === value;
                  return (
                    <UiButton
                      key={option.value || '__none__'}
                      type="button"
                      role="option"
                      aria-selected={active}
                      className={`kb-info__menu-item${
                        active ? ' is-selected' : ''
                      }`}
                      onClick={() => {
                        onChange?.(option.value);
                        closeMenu();
                        triggerRef.current?.focus();
                      }}
                    >
                      <span className="kb-info__menu-icon" aria-hidden="true">
                        {option.icon ?? <Box size={16} strokeWidth={2} />}
                      </span>
                      <span className="kb-info__menu-label">
                        {option.label}
                      </span>
                      {active && (
                        <Check
                          size={14}
                          className="kb-info__menu-check"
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
    </div>
  );
}

export function modelOptions(
  models: ModelInfo[] | undefined,
  type: 'embedding' | 'llm',
  current: string,
  currentLabel: string,
): SelectOption[] {
  const list: SelectOption[] = (models ?? [])
    .filter((model) => model.type === type)
    .map((model) => ({
      value: model.id,
      label: model.label || model.id,
      icon: modelOptionIcon(model),
    }));
  if (current && !list.some((option) => option.value === current)) {
    list.unshift({ value: current, label: currentLabel });
  }
  return list;
}

/** 已选模型优先展示模型中心同款品牌图标；未选时保留字段语义图标。 */
export function modelGlyph(
  models: ModelInfo[] | undefined,
  modelId: string,
  fallback: ReactNode,
): ReactNode {
  const model = modelId
    ? (models ?? []).find((item) => item.id === modelId)
    : undefined;
  if (!model) return fallback;
  return <ProviderIcon provider={model.provider} label={model.label} />;
}
