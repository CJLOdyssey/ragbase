import type { ChatMessage } from '../../../types';
import { vi } from 'vitest';

// chatActions 测试文件共用的 mock 函数。注意：直接导出 vi.fn() 会
// （不能用 vi.hoisted）——vitest 4 禁止导出提升的变量
// 报错（"Cannot export hoisted variable"）。测试文件必须先导入本模块
// （在 ../chatActions 之前），使 mock 在任何引用它们的 vi.mock
// 工厂执行前完成初始化。
export const mockListKeys = vi.fn().mockResolvedValue([
  {
    id: 'key-1',
    is_default: true,
    is_active: true,
    models: ['deepseek-chat'],
  },
]);

export const mockSubmitReq = vi.fn().mockResolvedValue({
  run_id: 'run-1',
  status: 'running',
  session_id: 'sess-1',
});

export const mockResumeRun = vi.fn().mockResolvedValue({
  run_id: 'run-2',
  status: 'running',
  session_id: 'sess-1',
});

export function makeMsg(overrides: Partial<ChatMessage> = {}): ChatMessage {
  return {
    id: 'msg-1',
    role: 'user' as const,
    agent_name: '\u6211',
    content: 'test content',
    round_number: 0,
    created_at: new Date().toISOString(),
    ...overrides,
  };
}

export const initialState = {
  currentRunId: null as string | null,
  activeRunId: null as string | null,
  currentSessionId: null as string | null,
  currentConvId: null as string | null,
  messages: [] as ChatMessage[],
  status: 'idle' as const,
  result: null,
  currentRole: null as string | null,
  error: null as string | null,
  streamingId: null as string | null,
  lastAbandonedRunId: null as string | null,
  interruptedMessageId: null as string | null,
  continuingId: null as string | null,
  skipThinking: false,
  pendingVersions: null as string[] | null,
  pendingThinkingVersions: null as string[] | null,
  wsStatus: 'disconnected' as const,
  submissionConvId: null as string | null,
  activeTeamId: null as string | null,
  selectedAgentId: null as string | null,
};

// chatActions 测试文件共用的 beforeEach 逻辑。chatStore 采用动态导入，
// 因此导入本模块不会在测试文件的 vi.mock 工厂注册前
// 引入 chatStore（以及 api/client）。
export async function resetMockDefaults(): Promise<void> {
  const { useChatStore } = await import('../../chatStore');
  useChatStore.setState(initialState);
  vi.clearAllMocks();
  localStorage.clear();
  mockListKeys.mockResolvedValue([
    {
      id: 'key-1',
      is_default: true,
      is_active: true,
      models: ['deepseek-chat'],
    },
  ]);
  mockSubmitReq.mockResolvedValue({
    run_id: 'run-1',
    status: 'running',
    session_id: 'sess-1',
  });
  mockResumeRun.mockResolvedValue({
    run_id: 'run-2',
    status: 'running',
    session_id: 'sess-1',
  });
  localStorage.clear();
}
