// 注意：vi.mock 会被提升到所有导入之前——工厂函数不得引用
// 顶层绑定；异步工厂需重新导入共享助手。
import { editMessage, regenerateMessage, submitRequirement } from '../chatActions';
import { PROMPT_STORAGE_KEY } from '../selectedPrompt';
import { useChatStore } from '../chatStore';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  makeMsg,
  mockListKeys,
  mockResumeRun as _mockResumeRun,
  mockSubmitReq,
  resetMockDefaults,
} from './helpers/chatActionsTestUtils';

vi.mock('../../api/websocket', () => ({
  connectRun: vi.fn(() => vi.fn()),
  disconnectRun: vi.fn(),
}));

vi.mock('../../api/client', async () => {
  const h = await import('./helpers/chatActionsTestUtils');
  return {
    submitRequirement: h.mockSubmitReq,
    resumeRun: h.mockResumeRun,
    listKeys: h.mockListKeys,
    listAgents: vi.fn().mockResolvedValue([]),
  };
});

vi.mock('../chatStreaming', () => ({
  createStreamHandler: vi.fn(() => vi.fn()),
}));

beforeEach(async () => {
  await resetMockDefaults();
});

describe('editMessage', { tags: ['unit'] }, () => {
  it('updates content of message at given index', () => {
    const msg = makeMsg({ id: 'm1', content: 'old' });
    useChatStore.setState({ messages: [msg] });

    editMessage(0, 'new content');

    const updated = useChatStore.getState().messages[0];
    expect(updated.content).toBe('new content');
    expect(updated.id).toBe('m1');
  });

  it('handles out-of-bounds index by extending array', () => {
    const msg = makeMsg({ id: 'm1' });
    useChatStore.setState({ messages: [msg] });

    editMessage(5, 'new content');

    const messages = useChatStore.getState().messages;
    expect(messages).toHaveLength(6);
    expect(messages[5].content).toBe('new content');
    expect(messages[0].id).toBe('m1');
  });
});

describe('regenerateMessage', { tags: ['unit'] }, () => {
  it('does nothing if msgIndex < 1', async () => {
    const msg = makeMsg({ id: 'm2', content: 'hello' });
    useChatStore.setState({ messages: [msg], currentSessionId: 'sess-1' });

    await regenerateMessage(0);

    expect(mockSubmitReq).not.toHaveBeenCalled();
  });

  it('does nothing if user message at msgIndex-1 is missing', async () => {
    useChatStore.setState({ messages: [], currentSessionId: 'sess-1' });

    await regenerateMessage(1);

    expect(mockSubmitReq).not.toHaveBeenCalled();
  });

  it('disconnects current run, truncates messages, and re-submits', async () => {
    const { disconnectRun } = await import('../../api/websocket');
    const userMsg = makeMsg({ id: 'u1', role: 'user', content: 'original' });
    const agentMsg = makeMsg({ id: 'a1', role: 'agent', content: 'response' });
    useChatStore.setState({
      messages: [userMsg, agentMsg],
      currentSessionId: 'sess-1',
      currentRunId: 'old-run',
    });

    await regenerateMessage(1);

    expect(disconnectRun).toHaveBeenCalledWith('old-run');
    const state = useChatStore.getState();
    expect(state.messages).toHaveLength(1);
    // 用户消息 rebind 到新 run（版本链末跳）；userVersions 由加载时挂载，
    // 流式路径不写
    expect(state.messages[0].id).toBe('run-run-1-requirement');
    expect(state.messages[0].runId).toBe('run-1');
    expect(state.messages[0].versionRunIds).toEqual(['run-1']);
    expect(state.messages[0].userVersions).toBeUndefined();
    expect(state.pendingRegenerate).toMatchObject({
      userMsgId: 'u1',
      oldRunIds: [],
      requirement: 'original',
    });
    expect(mockSubmitReq).toHaveBeenCalledWith(
      'original',
      'sess-1',
      'key-1',
      'deepseek-chat',
      null,
      undefined,
      undefined, // prompt_id
    );
  });

  it('routes to the key whose models contain the UI-selected model (SiliconFlow case)', async () => {
    // 两个启用密钥，均非默认：较早的 DeepSeek 密钥和较新的 SiliconFlow 密钥。
    mockListKeys.mockResolvedValue([
      {
        id: 'deepseek-key',
        is_default: false,
        is_active: true,
        models: ['deepseek-v4-flash'],
      },
      {
        id: 'siliconflow-key',
        is_default: false,
        is_active: true,
        models: ['Qwen/Qwen3-8B', 'deepseek-ai/DeepSeek-V4-Flash'],
      },
    ]);
    localStorage.setItem('ragbase-selected-model', 'Qwen/Qwen3-8B');

    const userMsg = makeMsg({ id: 'u1', role: 'user', content: 'original' });
    const agentMsg = makeMsg({ id: 'a1', role: 'agent', content: 'response' });
    useChatStore.setState({
      messages: [userMsg, agentMsg],
      currentSessionId: 'sess-1',
      currentRunId: 'old-run',
    });

    await regenerateMessage(1);

    expect(mockSubmitReq).toHaveBeenCalledWith(
      'original',
      'sess-1',
      'siliconflow-key',
      'Qwen/Qwen3-8B',
      null,
      undefined,
      undefined, // prompt_id
    );
  });

  it('passes parent_run_id from the user message parentRunId (sibling branch)', async () => {
    const userMsg = makeMsg({
      id: 'u1',
      role: 'user',
      content: 'original',
      parentRunId: 'run-2',
    });
    const agentMsg = makeMsg({ id: 'a1', role: 'agent', content: 'response' });
    useChatStore.setState({
      messages: [userMsg, agentMsg],
      currentSessionId: 'sess-1',
      currentRunId: 'old-run',
    });

    await regenerateMessage(1);

    expect(mockSubmitReq).toHaveBeenCalledWith(
      'original',
      'sess-1',
      'key-1',
      'deepseek-chat',
      'run-2',
      undefined,
      undefined, // prompt_id
    );
  });

  it('re-branches at the turn parent, not the turn itself (synthetic id ignored)', async () => {
    const userMsg = makeMsg({
      id: 'run-run-abc-requirement',
      role: 'user',
      content: 'original',
      parentRunId: 'run-1',
    });
    const agentMsg = makeMsg({ id: 'a1', role: 'agent', content: 'response' });
    useChatStore.setState({
      messages: [userMsg, agentMsg],
      currentSessionId: 'sess-1',
      currentRunId: 'old-run',
    });

    await regenerateMessage(1);

    expect(mockSubmitReq).toHaveBeenCalledWith(
      'original',
      'sess-1',
      'key-1',
      'deepseek-chat',
      'run-1',
      undefined,
      undefined, // prompt_id
    );
  });
});

describe('editAndRegenerate', { tags: ['unit'] }, () => {
  it('merges into the following agent answer and activates the new run', async () => {
    const userMsg = makeMsg({
      id: 'u1',
      role: 'user',
      content: 'old question',
    });
    const agentMsg = makeMsg({ id: 'a1', role: 'pm', content: 'old answer' });
    useChatStore.setState({
      messages: [userMsg, agentMsg],
      currentSessionId: 'sess-1',
      currentRunId: 'old-run',
    });

    const { editAndRegenerate } = await import('../chatActions');
    await editAndRegenerate('u1', 'new question');

    const s = useChatStore.getState();
    expect(s.editTargetId).toBe('a1');
    expect(s.activeRunId).toBe('run-1');
    const updatedUser = s.messages[0];
    expect(updatedUser.content).toBe('new question');
    // 编辑历史归档在用户消息上（版本链驱动分支导航）。
    expect(updatedUser.userVersions).toEqual(['old question', 'new question']);
    expect(updatedUser.currentUserVersion).toBe(1);
    // 旧回答不会被删除 —— 它保留为流的合并目标。
    // （用户消息 id 会被 submitRequirement 改写为合成 id
    // run-{run_id}-requirement，用于编辑路由。）
    expect(s.messages.map((m) => m.id)).toEqual([
      'run-run-1-requirement',
      'a1',
    ]);
    expect(mockSubmitReq).toHaveBeenCalledWith(
      'new question',
      'sess-1',
      'key-1',
      'deepseek-chat',
      null,
      undefined,
      undefined, // prompt_id
    );
  });

  it('regenerates even when the edited user message has no following agent answer', async () => {
    useChatStore.setState({
      messages: [makeMsg({ id: 'u1', role: 'user', content: 'solo' })],
      currentSessionId: 'sess-1',
    });

    const { editAndRegenerate } = await import('../chatActions');
    await editAndRegenerate('u1', 'edited solo');

    const s = useChatStore.getState();
    expect(s.editTargetId).toBeNull();
    expect(s.activeRunId).toBe('run-1');
    expect(s.messages[0].content).toBe('edited solo');
    expect(s.messages[0].userVersions).toEqual(['solo', 'edited solo']);
    expect(s.messages[0].currentUserVersion).toBe(1);
    expect(mockSubmitReq).toHaveBeenCalledWith(
      'edited solo',
      'sess-1',
      'key-1',
      'deepseek-chat',
      null,
      undefined,
      undefined, // prompt_id
    );
  });

  it('does nothing when content is unchanged', async () => {
    useChatStore.setState({
      messages: [makeMsg({ id: 'u1', role: 'user', content: 'same' })],
      currentSessionId: 'sess-1',
    });

    const { editAndRegenerate } = await import('../chatActions');
    await editAndRegenerate('u1', '  same  ');

    expect(mockSubmitReq).not.toHaveBeenCalled();
    expect(useChatStore.getState().messages[0].userVersions).toBeUndefined();
  });

  it('appends to the version chain on a second edit', async () => {
    // 每次编辑都会增长版本链：[v1, v2] → [v1, v2, v3]。
    useChatStore.setState({
      messages: [
        makeMsg({
          id: 'u1',
          role: 'user',
          content: 'v2 content',
          userVersions: ['v1 content', 'v2 content'],
        }),
      ],
      currentSessionId: 'sess-1',
    });

    const { editAndRegenerate } = await import('../chatActions');
    await editAndRegenerate('u1', 'v3 content');

    const msg = useChatStore.getState().messages[0];
    expect(msg.content).toBe('v3 content');
    expect(msg.userVersions).toEqual([
      'v1 content',
      'v2 content',
      'v3 content',
    ]);
    expect(msg.currentUserVersion).toBe(2);
  });

  it('uses parentRunId from the loaded message (not synthetic id parsing)', async () => {
    // 加载的用户消息带有 parent_run_id（buildPathTurns）；编辑会从它
    // 生成兄弟分支。已移除合成 id "run-{id}-requirement" 的解析。
    useChatStore.setState({
      messages: [
        makeMsg({
          id: 'run-abc123-requirement',
          role: 'user',
          content: 'old',
          parentRunId: 'parent-7',
        }),
      ],
      currentSessionId: 'sess-1',
    });

    const { editAndRegenerate } = await import('../chatActions');
    await editAndRegenerate('run-abc123-requirement', 'edited');

    expect(mockSubmitReq).toHaveBeenCalledWith(
      'edited',
      'sess-1',
      'key-1',
      'deepseek-chat',
      'parent-7',
      undefined,
      undefined, // prompt_id
    );
  });
});

describe('submitRequirement user-message binding', { tags: ['unit'] }, () => {
  it('rewrites the added user message id to run-{run_id}-requirement for edit routing', async () => {
    useChatStore.setState({
      messages: [makeMsg({ id: 'existing', role: 'agent', content: 'prev' })],
      currentSessionId: 'sess-1',
    });
    mockSubmitReq.mockResolvedValue({
      run_id: 'e69b278c-1234-4b6c-994c-f83084d5b4f3',
      status: 'running',
      session_id: 'sess-1',
    });

    const { submitRequirement } = await import('../chatActions');
    await submitRequirement('hello new session');

    const msgs = useChatStore.getState().messages;
    const last = msgs[msgs.length - 1];
    expect(last.role).toBe('user');
    expect(last.id).toBe(
      'run-e69b278c-1234-4b6c-994c-f83084d5b4f3-requirement',
    );
  });
});

describe('prompt persona forwarding', { tags: ['unit'] }, () => {
  it('forwards selected active prompt id to the runs API', async () => {
    localStorage.setItem(PROMPT_STORAGE_KEY, 'prompt-9');
    try {
      useChatStore.setState({
        messages: [makeMsg({ id: 'u1', role: 'user', content: 'original' })],
        currentSessionId: 'sess-1',
      });

      await submitRequirement('original', 'sess-1');

      expect(mockSubmitReq).toHaveBeenCalledWith(
        'original',
        'sess-1',
        'key-1',
        'deepseek-chat',
        null,
        undefined,
        'prompt-9',
      );
    } finally {
      localStorage.removeItem(PROMPT_STORAGE_KEY);
    }
  });

  it('omits prompt_id when nothing is selected', async () => {
    localStorage.removeItem(PROMPT_STORAGE_KEY);
    useChatStore.setState({
      messages: [makeMsg({ id: 'u1', role: 'user', content: 'original' })],
      currentSessionId: 'sess-1',
    });

    await submitRequirement('original', 'sess-1');

    expect(mockSubmitReq).toHaveBeenCalledWith(
      'original',
      'sess-1',
      'key-1',
      'deepseek-chat',
      null,
      undefined,
      undefined,
    );
  });
});
