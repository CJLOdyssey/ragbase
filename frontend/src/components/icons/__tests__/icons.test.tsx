import { render } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { MODULE_ICON_SIZE, ModuleIcon, Search } from '../modules';
import { fileIconMap } from '../file/fileIconMap';
import { AppLogo } from '../logo/AppLogo';

describe('icon system', () => {
  it('gives module icons the navigation size and 1.5 stroke by default', () => {
    const { container } = render(<ModuleIcon icon={Search} size="nav" />);
    const svg = container.querySelector('svg');
    expect(MODULE_ICON_SIZE.nav).toBe(20);
    expect(svg?.getAttribute('width')).toBe('20');
    expect(svg?.getAttribute('height')).toBe('20');
    expect(svg?.getAttribute('stroke-width')).toBe('1.5');
    expect(svg?.getAttribute('aria-hidden')).toBe('true');
  });

  it('has one component for every attachment icon key', () => {
    expect(Object.keys(fileIconMap).sort()).toEqual(
      [
        'code',
        'csv',
        'generic',
        'image',
        'json',
        'markdown',
        'pdf',
        'slides',
        'text',
        'word',
      ].sort(),
    );
    expect(Object.values(fileIconMap).every(Boolean)).toBe(true);
  });

  it('keeps the app logo as a brand asset outside the Lucide set', () => {
    const { container } = render(<AppLogo size={40} />);
    const svg = container.querySelector('svg');
    expect(svg).toBeTruthy();
    expect(svg?.getAttribute('viewBox')).toBe('0 0 512 512');
    expect(svg?.getAttribute('width')).toBe('40');
  });
});
