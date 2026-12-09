import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import PageHeader from '../PageHeader';

describe('PageHeader', { tags: ['unit'] }, () => {
  it('renders title, description, controls and actions', () => {
    render(
      <PageHeader
        title="知识库"
        description="管理企业知识资产"
        actions={<button type="button">新建</button>}
      >
        <input aria-label="搜索" />
      </PageHeader>,
    );
    expect(screen.getByRole('heading', { level: 1, name: '知识库' })).toBeInTheDocument();
    expect(screen.getByText('管理企业知识资产')).toBeInTheDocument();
    expect(screen.getByLabelText('搜索')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: '新建' })).toBeInTheDocument();
  });

  it('supports flush and inline variants', () => {
    const { container } = render(
      <PageHeader variant="inline" flush actions={<span>action</span>}>
        <span>control</span>
      </PageHeader>,
    );
    const root = container.querySelector('.page-header');
    expect(root?.className).toContain('page-header--inline');
    expect(root?.className).toContain('page-header--flush');
    expect(screen.queryByRole('heading')).not.toBeInTheDocument();
  });
});
