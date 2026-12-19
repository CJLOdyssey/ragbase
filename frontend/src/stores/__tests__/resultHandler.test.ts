import {
  handleResultEvent,
  handleThinkingDone,
  handleThinkingDoneEvent,
  handleThumbsEvent,
} from '../resultHandler';
import { describe, expect, it, vi } from 'vitest';

vi.mock('../utils/logger', () => ({
  default: { debug: vi.fn(), info: vi.fn(), warn: vi.fn(), error: vi.fn() },
  debug: vi.fn(),
  info: vi.fn(),
  warn: vi.fn(),
  error: vi.fn(),
}));

vi.mock('./uid', () => ({ uid: vi.fn(() => 'test-uid') }));

function makeMsg(id: string, overrides: Record<string, unknown> = {}) {
  return {
    id,
    role: 'assistant',
    content: 'content' + id,
    thinking: 'think' + id,
    sender_name: '助手',
    round_number: 0,
    created_at: new Date().toISOString(),
    ...overrides,
  };
}

function makeState(overrides: Record<string, unknown> = {}) {
  return {
    currentRunId: 'run-1',
    streamingId: null,
    messages: [makeMsg('msg-1')],
    status: 'streaming',
    currentRole: '助手',
    wsStatus: 'connected',
    skipThinking: false,
    continuingId: null,
    pendingVersions: null,
    pendingThinkingVersions: null,
    ...overrides,
  };
}

describe('handleThinkingDone', { tags: ['unit'] }, () => {
  it('returns empty object when no continuingId', () => {
    const s = makeState({ continuingId: null });
    const result = handleThinkingDone(s as never, {
      type: 'thinking_done',
      thinking: 'final thoughts',
    });
    expect(result).toEqual({});
  });

  it('creates new message replacing continuing message', () => {
    const s = makeState({
      continuingId: 'msg-1',
      messages: [makeMsg('msg-1')],
    });

    const result = handleThinkingDone(s as never, {
      type: 'thinking_done',
      thinking: 'final thoughts',
      sender_name: '助手',
    });

    expect(result.streamingId).toBeDefined();
    expect(result.continuingId).toBeNull();
    expect(result.messages).toBeDefined();
    expect(result.messages![0].thinking).toBe('final thoughts');
  });

  it('handles continuing message not found in messages', () => {
    const s = makeState({
      continuingId: 'nonexistent',
      messages: [makeMsg('other')],
    });

    const result = handleThinkingDone(s as never, {
      type: 'thinking_done',
      thinking: 'thoughts',
    });

    expect(result.messages).toBeDefined();
    expect(result.messages![0].sender_name).toBe('助手');
  });

  it('clears pendingVersions without archival (dead field in branch model)', () => {
    const s = makeState({
      continuingId: 'msg-1',
      pendingVersions: ['v1', 'v2'],
      pendingThinkingVersions: ['tv1'],
      messages: [
        makeMsg('msg-1', { content: 'old content', thinking: 'old think' }),
      ],
    });

    const result = handleThinkingDone(s as never, {
      type: 'thinking_done',
      thinking: 'new think',
    });

    expect(result.pendingVersions).toBeNull();
    expect(result.pendingThinkingVersions).toBeNull();
    expect(result.messages![0].versions).toBeUndefined();
  });
});

describe('handleThinkingDoneEvent', { tags: ['unit'] }, () => {
  it('marks thinkingDone on streaming message', () => {
    const s = makeState({
      streamingId: 'msg-1',
      messages: [makeMsg('msg-1')],
    });

    const set = vi.fn((fn: (state: typeof s) => Partial<typeof s>) => fn(s));
    handleThinkingDoneEvent(set as never, { type: 'thinking_done' });

    const result = set.mock.results[0].value as {
      messages: Array<{ thinkingDone?: boolean }>;
    };
    expect(result.messages![0].thinkingDone).toBe(true);
  });

  it('delegates to handleThinkingDone when no streamingId', () => {
    const s = makeState({
      streamingId: null,
      continuingId: 'msg-1',
      messages: [makeMsg('msg-1')],
    });

    const set = vi.fn((fn: (state: typeof s) => Partial<typeof s>) => fn(s));
    handleThinkingDoneEvent(set as never, {
      type: 'thinking_done',
      thinking: 'done',
    });

    const result = set.mock.results[0].value as { streamingId: string | null };
    expect(result.streamingId).toBeDefined();
  });
});

describe('handleResultEvent', { tags: ['unit'] }, () => {
  it('sets status to idle and clears streamingId', () => {
    const s = makeState({
      streamingId: 'msg-1',
      messages: [makeMsg('msg-1', { thinking: 't', content: 'old' })],
    });
    const get = vi.fn(() => s);
    const set = vi.fn((fn: (state: typeof s) => Partial<typeof s>) => fn(s));
    const activeStreams = new Set<string>();

    handleResultEvent(set as never, get, activeStreams, {
      type: 'result',
      content: 'result code',
    });

    const result = set.mock.results[0].value as {
      status: string;
      streamingId: null;
      result: { content: string };
    };
    expect(result.status).toBe('idle');
    expect(result.streamingId).toBeNull();
  });

  it('updates content with result content when streamingId matches', () => {
    const s = makeState({
      streamingId: 'msg-1',
      messages: [makeMsg('msg-1', { thinking: 't', content: 'old' })],
    });
    const get = vi.fn(() => s);
    const set = vi.fn((fn: (state: typeof s) => Partial<typeof s>) => fn(s));
    const activeStreams = new Set<string>(['run-1']);

    handleResultEvent(set as never, get, activeStreams, {
      type: 'result',
      content: 'final code',
      run_id: 'run-1',
    });

    const result = set.mock.results[0].value as {
      messages: Array<{ content: string; thinkingDone: boolean }>;
    };
    expect(result.messages![0].content).toBe('final code');
    expect(result.messages![0].thinkingDone).toBe(true);
  });

  it('handles result without content', () => {
    const s = makeState({
      streamingId: 'msg-1',
      messages: [makeMsg('msg-1', { thinking: 't', content: 'old' })],
    });
    const get = vi.fn(() => s);
    const set = vi.fn((fn: (state: typeof s) => Partial<typeof s>) => fn(s));
    const activeStreams = new Set<string>();

    handleResultEvent(set as never, get, activeStreams, {
      type: 'result',
      content: '',
    });

    const result = set.mock.results[0].value as {
      messages: Array<{ content: string }>;
    };
    expect(result.messages![0].content).toBe('old');
  });

  it('handles empty thinking becoming undefined on result', () => {
    const s = makeState({
      streamingId: 'msg-1',
      messages: [makeMsg('msg-1', { thinking: '', content: 'old' })],
    });
    const get = vi.fn(() => s);
    const set = vi.fn((fn: (state: typeof s) => Partial<typeof s>) => fn(s));
    const activeStreams = new Set<string>();

    handleResultEvent(set as never, get, activeStreams, {
      type: 'result',
      content: '',
    });

    const result = set.mock.results[0].value as {
      messages: Array<{ thinking: string | undefined; thinkingDone: boolean }>;
    };
    expect(result.messages![0].thinking).toBeUndefined();
  });

  it('result 终态无条件清理 continuingId/pendingRegenerate（与 error 对称）', () => {
    const s = makeState({
      streamingId: null,
      continuingId: 'msg-old',
      pendingRegenerate: { userMsgId: 'u1', oldRunIds: ['r-old'], requirement: 'q' },
      messages: [makeMsg('msg-old', { content: 'old answer' })],
    });
    const get = vi.fn(() => s);
    const set = vi.fn((fn: (state: typeof s) => Partial<typeof s>) => fn(s));
    const activeStreams = new Set<string>();

    handleResultEvent(set as never, get, activeStreams, {
      type: 'result',
      content: '',
    });

    const result = set.mock.results[0].value as {
      continuingId: string | null;
      pendingRegenerate: unknown;
    };
    expect(result.continuingId).toBeNull();
    expect(result.pendingRegenerate).toBeNull();
  });
});

describe('handleThumbsEvent', { tags: ['unit'] }, () => {
  it('sets thumbs value on matching message', () => {
    const s = makeState({
      messages: [makeMsg('msg-1'), makeMsg('msg-2')],
    });
    const set = vi.fn((fn: (state: typeof s) => Partial<typeof s>) => fn(s));

    handleThumbsEvent(set as never, {
      type: 'thumbs',
      msgId: 'msg-1',
      value: 'up',
    });

    const updateFn = set.mock.calls[0][0];
    const result = updateFn(s) as { messages: Array<{ thumbs?: string }> };
    expect(result.messages![0].thumbs).toBe('up');
    expect(result.messages![1].thumbs).toBeUndefined();
  });
});
