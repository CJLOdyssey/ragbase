import { handleStreamStart } from '../streamHandler';
import { describe, expect, it, vi } from 'vitest';
import { makeMsg, makeState } from './helpers/streamHandlerTestUtils';

vi.mock('../utils/logger', () => ({
  default: { debug: vi.fn(), info: vi.fn(), warn: vi.fn(), error: vi.fn() },
  debug: vi.fn(),
  info: vi.fn(),
  warn: vi.fn(),
  error: vi.fn(),
}));

vi.mock('./uid', () => ({ uid: vi.fn(() => 'uid-fixed') }));

describe('handleStreamStart', { tags: ['unit'] }, () => {
  it('creates new message with chunk when no continuingId', () => {
    const s = makeState();
    const msg = { type: 'stream' as const, content: '', sender_name: '助手' };
    const result = handleStreamStart(s as never, msg, 'hello');

    expect(result.streamingId).toBeDefined();
    expect(result.messages![0].content).toBe('hello');
    expect(result.messages![0].sender_name).toBe('助手');
    expect(result.currentRole).toBe('助手');
  });

  it('defaults sender name to 助手', () => {
    const s = makeState();
    const result = handleStreamStart(s as never, { type: 'stream' }, 'hi');

    expect(result.messages![0].sender_name).toBe('助手');
  });

  it('replaces continuing message when continuingId present', () => {
    const s = makeState({
      continuingId: 'msg-1',
      messages: [
        makeMsg('msg-1', { content: 'interrupted', thinking: 'was thinking' }),
      ],
    });

    const result = handleStreamStart(
      s as never,
      { type: 'stream', sender_name: '助手' },
      ' continues',
    );

    expect(result.continuingId).toBeNull();
    expect(result.messages![0].content).toBe('interrupted continues');
    expect(result.messages![0].sender_name).toBe('助手');
  });

  it('clears pendingVersions during continuation (no archival in branch model)', () => {
    // 分支模型（编辑=新分支 run）：pendingVersions 是废弃字段 ——
    // 被中断的消息会被续写流替换，而不会
    // 归档到版本中。
    const s = makeState({
      continuingId: 'msg-1',
      pendingVersions: ['v1'],
      pendingThinkingVersions: ['t1'],
      messages: [makeMsg('msg-1', { content: 'old', thinking: 'old-think' })],
    });

    const result = handleStreamStart(s as never, { type: 'stream' }, ' new');

    expect(result.pendingVersions).toBeNull();
    expect(result.messages![0].versions).toBeUndefined();
    expect(result.messages![0].content).toBe('old new');
  });

  it('clears pendingVersions for new stream (no continuingId)', () => {
    const s = makeState({
      pendingVersions: ['v0'],
      pendingThinkingVersions: ['t0'],
    });

    const result = handleStreamStart(s as never, { type: 'stream' }, 'first');

    expect(result.pendingVersions).toBeNull();
    expect(result.messages![0].versions).toBeUndefined();
    expect(result.messages![0].content).toBe('first');
  });

  it('merges edit-regenerate answer into the target message (keeps other messages)', () => {
    const s = makeState({
      editTargetId: 'a1',
      messages: [
        makeMsg('u1', { role: 'user', content: 'new question' }),
        makeMsg('a1', { content: 'old answer', thinking: 'old think' }),
        makeMsg('a2', { content: 'later message' }),
      ],
    });

    const result = handleStreamStart(
      s as never,
      { type: 'stream', sender_name: '助手' },
      ' fresh',
    );

    expect(result.editTargetId).toBeNull();
    // 编辑 = 新建分支 run：目标消息会映射到新 run 的消息，
    // 流从头开始 —— 旧回答不会归档为
    // 版本（分支导航会替换它，数据库仍保留）。
    expect(result.messages![1].versions).toBeUndefined();
    expect(result.messages![1].content).toBe(' fresh');
    expect(result.messages![1].thinking).toBe('');
    expect(result.messages![1].currentVersion).toBeUndefined();
    // 其他消息保持不变 —— 不做删除。
    expect(result.messages!.map((m) => m.id)).toEqual([
      'u1',
      result.messages![1].id,
      'a2',
    ]);
  });
});
