import { forwardRef, useEffect, useRef } from 'react';
import type { InputHTMLAttributes, MutableRefObject, ReactNode } from 'react';
import { Check } from '@/components/icons/modules';

export interface CheckboxProps
  extends Omit<InputHTMLAttributes<HTMLInputElement>, 'type'> {
  /** 三态：部分选中（表格全选表头用）。原生 input 没有该属性，这里落到 DOM 属性上。 */
  indeterminate?: boolean;
  /** 有内容时渲染成「勾选框 + 文案」的 label，间距与 antd Checkbox 一致（8px / 14px）。 */
  children?: ReactNode;
}

/**
 * 勾选框原子。原生 input + 令牌配色，替代 antd Checkbox：
 * - 尺寸 16×16、圆角 4px、选中用 --color-accent，与 AntD 默认视觉对齐；
 * - 支持 indeterminate（表头全选）与 children 文案；
 * - `aria-label` 等原生属性全透传，测试可用 getByRole('checkbox') / getByLabelText。
 */
const Checkbox = forwardRef<HTMLInputElement, CheckboxProps>(function Checkbox(
  { indeterminate = false, className = '', children, ...rest },
  ref,
) {
  const innerRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (innerRef.current) innerRef.current.indeterminate = indeterminate;
  }, [indeterminate]);

  const setRefs = (node: HTMLInputElement | null) => {
    innerRef.current = node;
    if (typeof ref === 'function') ref(node);
    else if (ref) (ref as MutableRefObject<HTMLInputElement | null>).current = node;
  };

  const box = (
    <span className="relative inline-flex h-4 w-4 shrink-0 items-center justify-center align-middle">
      <input
        ref={setRefs}
        type="checkbox"
        className={`peer h-4 w-4 shrink-0 cursor-pointer appearance-none rounded-[4px] border border-[var(--color-border)] bg-transparent transition-colors duration-150 checked:border-[var(--color-accent)] checked:bg-[var(--color-accent)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--color-accent)]/40 disabled:cursor-not-allowed disabled:opacity-50 ${className}`}
        {...rest}
      />
      <Check
        aria-hidden="true"
        strokeWidth={4}
        className={`pointer-events-none absolute h-3 w-3 text-white ${
          indeterminate ? 'hidden' : 'hidden peer-checked:block'
        }`}
      />
      {indeterminate ? (
        <span
          aria-hidden="true"
          className="pointer-events-none absolute h-[2px] w-2 rounded-full bg-[var(--color-accent)]"
        />
      ) : null}
    </span>
  );

  if (!children) return box;

  return (
    <label className="inline-flex cursor-pointer items-center gap-2 text-sm text-[var(--color-text-primary)]">
      {box}
      <span>{children}</span>
    </label>
  );
});

export default Checkbox;
