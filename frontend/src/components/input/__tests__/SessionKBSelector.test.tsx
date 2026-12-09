import SessionKBSelector from '@/components/input/SessionKBSelector';
import { TestProviders } from '@/test/setup';
import { render, waitFor } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

vi.mock('@/api/client/knowledgeBases', () => ({
  listKnowledgeBases: vi.fn().mockResolvedValue([]),
}));

vi.mock('@/api/client/sessions', () => ({
  updateSessionKBs: vi.fn(),
}));

describe('SessionKBSelector', { tags: ['unit'] }, () => {
  it('uses aria-label instead of a native title tooltip', async () => {
    render(
      <TestProviders>
        <SessionKBSelector
          sessionId={null}
          knowledgeBaseIds={[]}
          onChange={vi.fn()}
        />
      </TestProviders>,
    );

    await waitFor(() => {
      const trigger = document.querySelector('[data-ai="composer.kb"]');
      expect(trigger).not.toBeNull();
      expect(trigger).not.toHaveAttribute('title');
      expect(trigger).toHaveAttribute('aria-label');
    });
  });
});
