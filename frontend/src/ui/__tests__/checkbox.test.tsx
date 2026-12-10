import { describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { createRef } from 'react';
import Checkbox from '../checkbox';

describe('Checkbox', () => {
  it('渲染原生勾选框并透传 onChange', async () => {
    const onChange = vi.fn();
    render(<Checkbox aria-label="选择行" onChange={onChange} />);

    const box = screen.getByRole('checkbox', { name: '选择行' });
    await userEvent.click(box);

    expect(onChange).toHaveBeenCalledTimes(1);
  });

  it('children 渲染成 label 文案，点击文案可切换', async () => {
    render(<Checkbox>仅显示空召回</Checkbox>);

    const box = screen.getByRole('checkbox');
    await userEvent.click(screen.getByText('仅显示空召回'));

    expect(box).toBeChecked();
  });

  it('indeterminate 落到 DOM 属性上（表头半选）', () => {
    const ref = createRef<HTMLInputElement>();
    render(<Checkbox ref={ref} indeterminate aria-label="全选" />);

    expect(ref.current?.indeterminate).toBe(true);
  });

  it('受控 checked 与 indeterminate 可同时使用', () => {
    render(<Checkbox checked indeterminate readOnly aria-label="全选" />);

    const box = screen.getByRole('checkbox', { name: '全选' }) as HTMLInputElement;
    expect(box.checked).toBe(true);
    expect(box.indeterminate).toBe(true);
  });
});
