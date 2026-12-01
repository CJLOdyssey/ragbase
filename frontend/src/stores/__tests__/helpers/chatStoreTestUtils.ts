import type { AppStatus } from '../../../types';
import { vi } from 'vitest';

// chatStore 测试文件共用的 mock 函数。注意：直接导出 vi.fn() 会
// （不能用 vi.hoisted）——vitest 4 禁止导出提升的变量
// 报错（"Cannot export hoisted variable"）。测试文件通过 vi.mock 工厂中的
// 异步动态导入引用它们（见测试文件）。
export const chatStoreMocks = {
  connectRun: vi.fn(() => vi.fn()),
  disconnectRun: vi.fn(),
  submitRequirement: vi.fn(),
  cancelRun: vi
    .fn()
    .mockResolvedValue({ run_id: 'run-1', status: 'cancelled' }),
  listKeys: vi.fn().mockResolvedValue([
    {
      id: 'key-1',
      is_default: true,
      is_active: true,
      models: ['deepseek-chat'],
    },
  ]),
};

export const chatStoreInitialState = {
  currentRunId: null,
  currentSessionId: null,
  messages: [],
  status: 'idle' as AppStatus,
  result: null,
  currentRole: null,
  error: null,
  wsStatus: 'disconnected' as const,
};

// 多数 chatStore 测试文件共用的 beforeEach 逻辑（软重置）。chatStore
// 采用动态导入，因此导入本模块不会在测试文件的 vi.mock 工厂注册前
// 引入 chatStore（以及 api/client）。
// are registered.
export async function resetChatStoreState(): Promise<void> {
  const { useChatStore } = await import('../../chatStore');
  useChatStore.setState(chatStoreInitialState);
}

// 分支状态测试使用的硬重置。
export async function resetChatStoreHard(): Promise<void> {
  const { useChatStore } = await import('../../chatStore');
  useChatStore.getState().reset();
}
