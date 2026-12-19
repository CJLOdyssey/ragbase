import { markdownComponents, ThinkingMarkdown } from '../thinking';
import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

const t = (k: string) => k;

describe('markdownComponents / ThinkingMarkdown', () => {
  it('renders markdown with linkified bare http urls', () => {
    render(
      <ThinkingMarkdown t={t}>see https://example.com link</ThinkingMarkdown>,
    );
    const link = screen.getByRole('link');
    expect(link).toHaveAttribute('href', 'https://example.com');
  });

  it('renders markdown with linkified /api/attachments/ urls', () => {
    render(<ThinkingMarkdown t={t}>{'/api/attachments/42'}</ThinkingMarkdown>);
    const link = screen.getByRole('link');
    expect(link).toHaveAttribute('href', '/api/attachments/42');
  });

  it('keeps plain text without urls unlinked', () => {
    render(<ThinkingMarkdown t={t}>just plain text</ThinkingMarkdown>);
    expect(screen.queryByRole('link')).not.toBeInTheDocument();
    expect(screen.getByText('just plain text')).toBeInTheDocument();
  });

  it('renders inline code via CodeBlock', () => {
    render(<ThinkingMarkdown t={t}>{'`const a = 1`'}</ThinkingMarkdown>);
    expect(screen.getByText('const a = 1')).toBeInTheDocument();
  });

  it('exposes a code component from markdownComponents', () => {
    const comps = markdownComponents(t);
    expect(comps.code).toBeTypeOf('function');
    expect(comps.p).toBeTypeOf('function');
    expect(comps.ul).toBeTypeOf('function');
  });
});
