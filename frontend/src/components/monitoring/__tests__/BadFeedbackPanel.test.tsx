import type {
  BadFeedbackItem,
  BadFeedbackResponse,
} from '../../../types/monitoring';
import BadFeedbackPanel from '../BadFeedbackPanel';
import { fetchBadFeedback, reviewBadFeedback } from '@/data/monitoring';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter, useLocation } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('react-i18next', () => ({
  useTranslation: () => ({
    t: (key: string, options?: { defaultValue?: string }) =>
      options?.defaultValue ?? key,
  }),
}));

vi.mock('@/data/monitoring', () => ({
  fetchBadFeedback: vi.fn(),
  reviewBadFeedback: vi.fn(),
}));

const timeQuery = { window_hours: 24 };

const feedback: BadFeedbackItem = {
  feedback_id: 'fb-1',
  run_id: 'run-1',
  query: '如何重置密码？',
  answer: '请在安全设置中重置密码。',
  created_at: '2026-12-10T00:00:00Z',
  sources: [
    {
      knowledge_item_id: 'ki-1',
      knowledge_item_name: '密码重置',
      similarity: 0.82,
      text: '重置密码的操作步骤。',
    },
  ],
  related_knowledge_bases: [{ id: 'kb-1', name: '帮助中心' }],
  review: null,
};

function response(items: BadFeedbackItem[] = [feedback]): BadFeedbackResponse {
  return { items, total: items.length, page: 1, page_size: 50 };
}

function LocationProbe() {
  const location = useLocation();
  return <span data-testid="location-search">{location.search}</span>;
}

function renderPanel(initialEntry = '/monitoring') {
  const queryClient = new QueryClient({
    defaultOptions: {
      queries: { retry: false, gcTime: 0 },
      mutations: { retry: false },
    },
  });
  return render(
    <QueryClientProvider client={queryClient}>
      <MemoryRouter initialEntries={[initialEntry]}>
        <BadFeedbackPanel timeQuery={timeQuery} />
        <LocationProbe />
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

describe('BadFeedbackPanel filters and review flow', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(fetchBadFeedback).mockResolvedValue(response());
    vi.mocked(reviewBadFeedback).mockResolvedValue({
      status: 'resolved',
      root_cause: 'retrieval_miss',
      note: '补充语料',
      updated_at: '2026-12-10T00:01:00Z',
    });
  });

  it('loads pending feedback and renders the extracted filter controls', async () => {
    renderPanel();

    expect(await screen.findByText('如何重置密码？')).toBeInTheDocument();
    expect(fetchBadFeedback).toHaveBeenCalledWith(
      expect.objectContaining({
        window_hours: 24,
        status: 'pending',
        root_cause: undefined,
        page_size: 50,
      }),
    );
    expect(screen.getByTestId('review-status-pending')).toBeInTheDocument();
    expect(screen.getByTestId('review-cause-filter')).toBeInTheDocument();
  });

  it('switches a cause filter to all statuses and writes it to the URL', async () => {
    renderPanel();
    await screen.findByText('如何重置密码？');

    fireEvent.click(
      screen.getByRole('button', {
        name: 'monitoring.review.causeRetrievalMiss',
      }),
    );

    await waitFor(() =>
      expect(fetchBadFeedback).toHaveBeenCalledWith(
        expect.objectContaining({
          status: undefined,
          root_cause: 'retrieval_miss',
        }),
      ),
    );
    expect(screen.getByTestId('location-search')).toHaveTextContent(
      '?cause=retrieval_miss',
    );
  });

  it('hydrates the cause filter from the URL and disables the status filter', async () => {
    renderPanel('/monitoring?cause=wrong_answer');

    await screen.findByText('如何重置密码？');
    expect(fetchBadFeedback).toHaveBeenCalledWith(
      expect.objectContaining({
        status: undefined,
        root_cause: 'wrong_answer',
      }),
    );
    expect(
      screen.getByRole('button', {
        name: 'monitoring.review.causeWrongAnswer',
      }),
    ).toHaveClass('text-[var(--color-accent)]');
  });

  it('renders the empty state when the queue has no items', async () => {
    vi.mocked(fetchBadFeedback).mockResolvedValue(response([]));
    renderPanel();

    expect(
      await screen.findByText('monitoring.review.empty'),
    ).toBeInTheDocument();
    expect(screen.queryByTestId('review-list')).not.toBeInTheDocument();
  });

  it('submits the inline cause and note through the review mutation', async () => {
    renderPanel();
    const noteInput = await screen.findByTestId('review-note-input-fb-1');

    fireEvent.change(noteInput, { target: { value: '补充语料' } });
    fireEvent.change(
      screen.getByRole('combobox', {
        name: 'monitoring.review.selectCause',
      }),
      { target: { value: 'retrieval_miss' } },
    );
    fireEvent.click(
      screen.getByRole('button', { name: 'monitoring.review.resolve' }),
    );

    await waitFor(() =>
      expect(reviewBadFeedback).toHaveBeenCalledWith('fb-1', {
        status: 'resolved',
        root_cause: 'retrieval_miss',
        note: '补充语料',
      }),
    );
  });
});
