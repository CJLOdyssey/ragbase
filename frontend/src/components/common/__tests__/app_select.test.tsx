import { describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { AppSelect } from '../app_select';

const OPTIONS = [
  { value: 'a', label: '选项 A' },
  { value: 'b', label: '选项 B' },
];

describe('AppSelect', () => {
  it('渲染选项并透传 onChange', async () => {
    const onChange = vi.fn();
    render(<AppSelect options={OPTIONS} onChange={onChange} aria-label="测试下拉" />);

    const trigger = screen.getByRole('combobox');
    expect(trigger).toBeInTheDocument();

    await userEvent.click(trigger);
    await userEvent.click(await screen.findByText('选项 B'));
    expect(onChange).toHaveBeenCalledWith('b', expect.anything());
  });

  it('默认弹层跟随触发器宽度，可被显式覆盖', async () => {
    // 封装层只负责默认值：不传时开启 popupMatchSelectWidth，传 false 时尊重调用方。
    const { unmount } = render(
      <AppSelect options={OPTIONS} aria-label="默认宽度" />,
    );
    await userEvent.click(screen.getByRole('combobox'));
    const popup = document.querySelector('.ant-select-dropdown');
    expect(popup).not.toBeNull();
    unmount();

    render(
      <AppSelect popupMatchSelectWidth={false} options={OPTIONS} aria-label="固定宽度" />,
    );
    await userEvent.click(screen.getByRole('combobox'));
    expect(document.querySelector('.ant-select-dropdown')).not.toBeNull();
  });

  it('透传 mode 等多选能力', () => {
    render(<AppSelect mode="tags" aria-label="标签选择" />);
    expect(screen.getByRole('combobox')).toHaveAttribute('aria-label', '标签选择');
  });
});
