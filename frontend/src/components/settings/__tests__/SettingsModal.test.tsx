import { changeLanguage } from '../../../i18n/index';
import { TestProviders } from '../../../test/setup';
import { STORAGE_KEYS } from '../../../utils/storage';
import SettingsModal from '../SettingsModal';
import { fireEvent, render, screen, within } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('react-i18next', () => ({
  useTranslation: () => ({
    t: (k: string) => k,
    i18n: { language: 'zh-CN' },
  }),
}));

vi.mock('../../../i18n/index', () => ({
  changeLanguage: vi.fn(),
  default: { t: (k: string) => k, language: 'zh-CN' },
}));

function renderModal(onClose = vi.fn()) {
  render(
    <TestProviders>
      <SettingsModal onClose={onClose} />
    </TestProviders>,
  );
  return onClose;
}

function storedSettings() {
  const raw = localStorage.getItem(STORAGE_KEYS.SETTINGS);
  return raw ? JSON.parse(raw) : null;
}

describe('SettingsModal', { tags: ['unit'] }, () => {
  beforeEach(() => {
    localStorage.clear();
    vi.clearAllMocks();
  });

  it('renders the five tabs and the trimmed general panel', () => {
    renderModal();
    const tabs = screen.getAllByRole('tab');
    expect(tabs.map((tab) => tab.id)).toEqual([
      'settings-tab-general',
      'settings-tab-chat',
      'settings-tab-appearance',
      'settings-tab-security',
      'settings-tab-about',
    ]);
    expect(screen.getByText('settings.language')).toBeInTheDocument();
    expect(screen.getByText('settings.reduceMotion')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('tab', { name: 'settings.chat' }));
    expect(screen.getByText('settings.sendMode')).toBeInTheDocument();
    // 不暴露无实际生效链路的设置项
    expect(screen.queryByText('settings.autoSave')).toBeNull();
    expect(screen.queryByText('settings.streamOutput')).toBeNull();
    // 未改动时保存按钮禁用，页脚不显示脏值文案
    expect(
      screen.getByRole('button', { name: 'settings.save' }),
    ).toBeDisabled();
    expect(screen.queryByText('settings.dirty')).toBeNull();
  });

  it('appearance tab exposes theme, accent and font size only', () => {
    renderModal();
    fireEvent.click(screen.getByRole('tab', { name: 'settings.appearance' }));
    expect(screen.getByText('settings.theme')).toBeInTheDocument();
    expect(screen.getByText('settings.accentColor')).toBeInTheDocument();
    expect(screen.getByText('settings.fontSize')).toBeInTheDocument();
    expect(screen.queryByText('settings.density')).toBeNull();
    expect(screen.getByText('14px')).toBeInTheDocument();
  });

  it('about tab shows app identity, version and build metadata', () => {
    renderModal();
    fireEvent.click(screen.getByRole('tab', { name: 'settings.about' }));
    expect(screen.getByText('RagBase')).toBeInTheDocument();
    expect(screen.getByText('MIT')).toBeInTheDocument();
    expect(screen.getByText('settings.version')).toBeInTheDocument();
    expect(screen.getByText('settings.buildNumber')).toBeInTheDocument();
    expect(screen.getByText('settings.buildTime')).toBeInTheDocument();
  });

  it('language select switches language immediately', () => {
    renderModal();
    fireEvent.change(screen.getByLabelText('settings.language'), {
      target: { value: 'en-US' },
    });
    expect(changeLanguage).toHaveBeenCalledWith('en-US');
  });

  it('editing a setting marks the modal dirty without persisting', () => {
    renderModal();
    expect(screen.queryByText('settings.dirty')).toBeNull();
    const toggle = screen.getByRole('switch');
    fireEvent.click(toggle);
    expect(toggle).toBeChecked();
    expect(screen.getByText('settings.dirty')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'settings.save' })).toBeEnabled();
    // 草稿只在内存预览，未保存前不落盘
    expect(storedSettings()?.reduceMotion ?? false).toBe(false);
  });

  it('font size slider previews immediately', () => {
    renderModal();
    fireEvent.click(screen.getByRole('tab', { name: 'settings.appearance' }));
    fireEvent.change(screen.getByRole('slider'), { target: { value: '18' } });
    expect(screen.getByText('18px')).toBeInTheDocument();
    expect(document.documentElement.style.getPropertyValue('--fs-scale')).toBe(
      '1.2857',
    );
  });

  it('cancel discards the draft', () => {
    const onClose = renderModal();
    fireEvent.click(screen.getByRole('tab', { name: 'settings.appearance' }));
    fireEvent.change(screen.getByRole('slider'), { target: { value: '20' } });
    fireEvent.click(screen.getByRole('button', { name: 'settings.cancel' }));
    expect(onClose).toHaveBeenCalledTimes(1);
    expect(storedSettings()?.fontSize ?? 14).toBe(14);
  });

  it('save commits the draft and closes', () => {
    const onClose = renderModal();
    fireEvent.click(screen.getByRole('switch'));
    fireEvent.click(screen.getByRole('button', { name: 'settings.save' }));
    expect(onClose).toHaveBeenCalledTimes(1);
    expect(storedSettings()?.reduceMotion).toBe(true);
  });

  it('row reset restores the default value', () => {
    renderModal();
    fireEvent.click(screen.getByRole('tab', { name: 'settings.appearance' }));
    fireEvent.change(screen.getByRole('slider'), { target: { value: '18' } });
    expect(screen.getByText('18px')).toBeInTheDocument();
    const row = screen.getByText('settings.fontSize').closest('.settings-row')!;
    fireEvent.click(within(row as HTMLElement).getByRole('button'));
    expect(screen.getByText('14px')).toBeInTheDocument();
  });

  it('searches across tabs and jumps to the matched panel', () => {
    renderModal();
    const search = screen.getByRole('searchbox');
    fireEvent.change(search, { target: { value: 'settings.fontSize' } });
    // 结果里带 Tab 归属，点击即跳到外观面板
    fireEvent.click(screen.getByRole('button', { name: /settings\.fontSize/ }));
    expect(
      screen.getByRole('tab', { name: 'settings.appearance' }),
    ).toHaveAttribute('aria-selected', 'true');
    expect(screen.getByText('settings.theme')).toBeInTheDocument();
  });

  it('matches aliases that are not part of the visible label', () => {
    renderModal();
    // 「字号」不在标题「字体大小」里，靠搜索别名命中
    fireEvent.change(screen.getByRole('searchbox'), {
      target: { value: '字号' },
    });
    fireEvent.click(screen.getByRole('button', { name: /settings\.fontSize/ }));
    expect(
      screen.getByRole('tab', { name: 'settings.appearance' }),
    ).toHaveAttribute('aria-selected', 'true');
  });

  it('indexes immediate settings such as language', () => {
    renderModal();
    fireEvent.change(screen.getByRole('searchbox'), {
      target: { value: 'settings.language' },
    });
    expect(
      screen.getByRole('button', { name: /settings\.language/ }),
    ).toBeInTheDocument();
  });

  it('reset all restores defaults after confirmation', () => {
    renderModal();
    fireEvent.click(screen.getByRole('tab', { name: 'settings.appearance' }));
    fireEvent.change(screen.getByRole('slider'), { target: { value: '18' } });
    fireEvent.click(screen.getByRole('tab', { name: 'settings.general' }));
    fireEvent.click(
      screen.getByRole('button', { name: 'settings.data.resetAll' }),
    );
    expect(screen.getByText('settings.data.resetAllTitle')).toBeInTheDocument();
    const resetButtons = screen.getAllByRole('button', {
      name: 'settings.data.resetAll',
    });
    fireEvent.click(resetButtons[resetButtons.length - 1]);
    // 草稿回到全部默认：保存按钮重新禁用、脏值文案消失
    expect(screen.queryByText('settings.dirty')).toBeNull();
    expect(
      screen.getByRole('button', { name: 'settings.save' }),
    ).toBeDisabled();
  });
});
