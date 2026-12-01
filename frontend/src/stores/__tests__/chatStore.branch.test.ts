// 注意：助手模块必须最先导入，使其共享的 mock 函数
// 在任何 vi.mock 工厂执行前完成初始化。chatStore 仅以
// 动态方式导入（绝不静态），以免触发模块加载时的 mock
// ——该 mock 会在本文件求值完成前生效。
import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  chatStoreMocks as _chatStoreMocks,
  resetChatStoreHard,
} from './helpers/chatStoreTestUtils';

vi.mock('../../api/websocket', async () => {
  const h = await import('./helpers/chatStoreTestUtils');
  return {
    connectRun: h.chatStoreMocks.connectRun,
    disconnectRun: h.chatStoreMocks.disconnectRun,
  };
});

vi.mock('../../api/client', async () => {
  const h = await import('./helpers/chatStoreTestUtils');
  return {
    submitRequirement: h.chatStoreMocks.submitRequirement,
    cancelRun: h.chatStoreMocks.cancelRun,
    listKeys: h.chatStoreMocks.listKeys,
  };
});

describe('branch state', () => {
  beforeEach(async () => {
    await resetChatStoreHard();
  });

  it('setActiveRunId updates activeRunId', async () => {
    const { useChatStore } = await import('../chatStore');
    useChatStore.getState().setActiveRunId('run-1');
    expect(useChatStore.getState().activeRunId).toBe('run-1');
    useChatStore.getState().setActiveRunId(null);
    expect(useChatStore.getState().activeRunId).toBeNull();
  });

  it('loadConversation clears activeRunId', async () => {
    const { useChatStore } = await import('../chatStore');
    useChatStore.getState().setActiveRunId('run-1');
    useChatStore.getState().loadConversation([]);
    expect(useChatStore.getState().activeRunId).toBeNull();
  });
});
