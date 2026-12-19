import { ProviderIcon } from '@/components/icons/model/ProviderIcon';
import { render } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

const PROVIDERS = [
  'openai',
  'deepseek',
  'moonshot',
  'zhipu',
  'minimax',
  'baichuan',
  'stepfun',
  'yi',
  'iflytek',
  'sensenova',
  'mimo',
  'dashscope',
  'aliyun',
  'volcengine',
  'tencent',
  'qianfan',
  'huawei',
  'siliconflow',
  'infinigence',
  'ppio',
  'azure',
];

describe('ProviderIcon', () => {
  it.each(PROVIDERS)('renders a Lobe icon for %s', (provider) => {
    const { container } = render(<ProviderIcon provider={provider} />);
    const mark = container.querySelector('.v6-mark');
    expect(mark).toBeTruthy();
    expect(mark?.querySelector('svg')).toBeTruthy();
  });

  it('renders the local Huawei and Xiaomi marks with brand colors', () => {
    const { container } = render(
      <>
        <ProviderIcon provider="huawei" />
        <ProviderIcon provider="mimo" />
      </>,
    );
    const titles = Array.from(container.querySelectorAll('svg title')).map(
      (title) => title.textContent,
    );
    expect(titles).toContain('Huawei');
    expect(titles).toContain('XiaomiMiMo');
    expect(
      container.querySelector('.v6-mark-huawei')?.getAttribute('data-brand-tone'),
    ).toBe('brand');
    expect(
      container.querySelector('.v6-mark-mimo')?.getAttribute('data-brand-tone'),
    ).toBe('brand');
    expect(
      (container.querySelector('.v6-mark-huawei .v7-brand-raw') as HTMLElement)
        ?.style.color,
    ).toBe('rgb(207, 10, 44)');
  });

  it('uses the native brand fill for multi-color providers', () => {
    const { container } = render(<ProviderIcon provider="deepseek" size={18} />);
    const mark = container.querySelector('.v6-mark-deepseek');
    expect(mark?.getAttribute('data-brand-tone')).toBe('brand');
    expect(mark?.querySelector('path')?.getAttribute('fill')).toBe('#4D6BFE');
  });

  it('keeps mono brands theme-aware instead of forcing a color', () => {
    const { container } = render(<ProviderIcon provider="openai" />);
    const mark = container.querySelector('.v6-mark-openai');
    expect(mark?.getAttribute('data-brand-tone')).toBe('mono');
  });

  it('falls back to the model cube icon for custom providers', () => {
    const { container } = render(
      <ProviderIcon provider="custom" label="自建模型" />,
    );
    expect(container.querySelector('.v6-mark-txt')).toBeNull();
    expect(container.querySelector('.v6-mark-custom')).toBeTruthy();
    expect(container.querySelector('.v6-mark-box')).toBeTruthy();
  });
});
