import { useChatStore } from '../../../stores/chatStore';
import { setSessionCache } from '../../../stores/sessionCache';
import { TestProviders } from '../../../test/setup';
import ChatView from '../ChatView';
import {
  act,
  fireEvent,
  render,
  screen,
} from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  params: vi.fn(() => ({ sessionId: undefined })),
  listModels: vi.fn(),
  submitRequirement: vi.fn(),
  retry: vi.fn(),
  navigate: vi.fn(),
}));

vi.mock('react-i18next', () => ({
  useTranslation: () => ({
    t: (k: string) => k,
    i18n: { language: 'zh-CN' },
  }),
}));

vi.mock('react-router-dom', () => ({
  useNavigate: () => mocks.navigate,
  useParams: () => mocks.params(),
  useLocation: () => ({
    pathname: '/',
    search: '',
    hash: '',
    state: null,
    key: 'default',
  }),
}));

vi.mock('../../../api/client/models', () => ({
  listModels: mocks.listModels,
}));

vi.mock('../../../stores/chatActions', () => ({
  submitRequirement: mocks.submitRequirement,
  retry: mocks.retry,
  continueGeneration: vi.fn(),
  editAndRegenerate: vi.fn(),
  regenerateMessage: vi.fn(),
}));

vi.mock('../../input/InputToolbar', () => ({
  default: () => <div data-testid="mock-input-toolbar" />,
}));

function renderChatView() {
  return render(
    <TestProviders>
      <ChatView />
    </TestProviders>,
  );
}

describe('ChatView', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    localStorage.clear();
    mocks.params.mockReturnValue({ sessionId: undefined });
    mocks.listModels.mockResolvedValue([]);
    useChatStore.setState({
      status: 'idle',
      error: null,
      messages: [],
      interruptedMessageId: null,
      continuingId: null,
    });
    // 恢复 matchMedia 桌面默认（测试间不泄漏视口状态）
    (window.matchMedia as ReturnType<typeof vi.fn>).mockImplementation(() => ({
      matches: false,
      media: '',
      onchange: null,
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
      addListener: vi.fn(),
      removeListener: vi.fn(),
      dispatchEvent: vi.fn(),
    }));
  });

  it('renders HomeScreen when there are no messages', () => {
    renderChatView();
    expect(screen.getByText('home.subtitle')).toBeInTheDocument();
    expect(screen.getByTestId('mock-input-toolbar')).toBeInTheDocument();
  });

  it('renders messages panel when a conversation session is active', async () => {
    mocks.params.mockReturnValue({ sessionId: 's1' });
    setSessionCache('s1', {
      loaded: [
        {
          id: 'm1',
          role: 'user',
          sender_name: '',
          content: '存储里的消息',
          round_number: 1,
          created_at: '2026-01-01T00:00:00Z',
          userVersions: ['存储里的消息'],
          currentUserVersion: 0,
          answerVersions: ['a'],
          currentAnswerVersion: 0,
          attachments: [],
          thinkingDone: true,
        },
      ],
      active: 'r1',
    });
    renderChatView();
    expect(await screen.findByText('存储里的消息')).toBeInTheDocument();
    expect(screen.getByTestId('mock-input-toolbar')).toBeInTheDocument();
  });

  it('shows API error banner and retries on click', () => {
    renderChatView();
    act(() => {
      useChatStore.setState({ status: 'error', error: '连不上后端' });
    });
    expect(screen.getByRole('alert')).toHaveTextContent('连不上后端');
    fireEvent.click(screen.getByText('common.retry'));
    expect(mocks.retry).toHaveBeenCalled();
  });

  it('keeps theme switching out of the main header', () => {
    renderChatView();
    expect(
      screen.queryByRole('button', { name: 'Toggle dark mode' }),
    ).not.toBeInTheDocument();
  });
});
