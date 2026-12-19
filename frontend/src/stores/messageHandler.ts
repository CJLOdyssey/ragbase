import i18n from '../i18n';
import Logger from '../utils/logger';
import type { ChatState } from './chatTypes';
import { uid } from './uid';
import type {
  WsBalanceWarningEvent,
  WsBrowserFrameEvent,
  WsErrorEvent,
  WsInfoEvent,
  WsMessageEvent,
  WsOpenUrlEvent,
  WsWarningEvent,
} from './wsEvents';

type SetFn = (fn: (state: ChatState) => Partial<ChatState>) => void;

export function handleMessageEvent(set: SetFn, msg: WsMessageEvent): void {
  set((s) => {
    // 运行结束（result → status idle）：WebSocket 重连会重放缓冲事件。
    // 忽略这些事件——追加会导致已完成的对话重复。
    if (s.status !== 'running') return {};
    if (s.streamingId) {
      return {
        messages: s.messages.map((m) => {
          if (m.id !== s.streamingId) return m;
          return {
            ...m,
            content: msg.content!,
            thinking: msg.thinking ?? m.thinking,
            sources: msg.sources ?? m.sources,
          };
        }),
        currentRole: msg.role!,
        wsStatus: 'connected' as ChatState['wsStatus'],
      };
    }
    Logger.warn('[chat] message event with no streamingId — creating new msg');
    const m = {
      id: crypto.randomUUID?.() || uid(),
      role: msg.role === 'user' ? ('user' as const) : ('assistant' as const),
      sender_name: msg.sender_name || '助手',
      content: msg.content!,
      thinking: msg.thinking,
      round_number: msg.round_number ?? 0,
      sources: msg.sources,
      created_at: new Date().toISOString(),
    };
    return {
      messages: [...s.messages, m],
      currentRole: msg.role!,
      wsStatus: 'connected' as ChatState['wsStatus'],
    };
  });
}

export function handleInfoEvent(set: SetFn, msg: WsInfoEvent): void {
  set((s) => {
    // content 优先；data 仅在 content 缺失时兜底（运算符优先级：先求值
    // typeof 分支再参与 ||，否则 content 有值而 data 缺失时会追加 undefined）。
    const infoContent =
      msg.content || (typeof msg.data === 'string' ? msg.data : '');
    if (s.streamingId) {
      return {
        messages: s.messages.map((m) =>
          m.id === s.streamingId
            ? {
                ...m,
                content: m.content + (infoContent ? `\n[${infoContent}]` : ''),
              }
            : m,
        ),
      };
    }
    return {};
  });
}

export function handleErrorEvent(set: SetFn, msg: WsErrorEvent): void {
  // 后端 error 事件把文案放在 message 字段（历史代码读 content），
  // 两者都兼容，避免用户看到 "Unknown error"。
  const text = msg.content || msg.message;
  Logger.error('[chat] error event:', text);
  set((_s) => ({
    status: 'error' as ChatState['status'],
    error: text || 'Unknown error',
    streamingId: null,
    // 失败即终止流程：清理续写/编辑挂起状态，避免 UI 卡在「继续生成中…」。
    continuingId: null,
    editTargetId: null,
    pendingVersions: null,
    pendingThinkingVersions: null,
    wsStatus: 'connected' as ChatState['wsStatus'],
  }));
}

export function handleBalanceWarningEvent(
  set: SetFn,
  msg: WsBalanceWarningEvent,
): void {
  const text = msg.content || msg.message;
  Logger.error('[chat] balance warning:', text);
  set((_s) => ({
    status: 'error' as ChatState['status'],
    error: text || i18n.t('chat.insufficientBalance'),
    streamingId: null,
    continuingId: null,
    editTargetId: null,
    pendingVersions: null,
    pendingThinkingVersions: null,
    wsStatus: 'connected' as ChatState['wsStatus'],
  }));
}

/** 非阻断提示（如回答被输出上限截断）：只设置 notice，不改运行状态。 */
export function handleWarningEvent(set: SetFn, msg: WsWarningEvent): void {
  const text = msg.content || msg.message;
  if (!text) return;
  Logger.warn('[chat] warning event:', text);
  set((_s) => ({ notice: text }));
}

let _lastBrowserFrame = '';

export function getLastBrowserFrame(): string {
  return _lastBrowserFrame;
}

let _pendingBrowserUrl = '';

export function getPendingBrowserUrl(): string {
  return _pendingBrowserUrl;
}

export function clearPendingBrowserUrl(): void {
  _pendingBrowserUrl = '';
}

export function handleOpenUrlEvent(msg: WsOpenUrlEvent): void {
  const targetUrl: string = msg.url || '';
  if (!targetUrl) return;
  Logger.info('[chat] open_url: %s', targetUrl);
  _pendingBrowserUrl = targetUrl;
  window.dispatchEvent(
    new CustomEvent('browser-open-url', { detail: targetUrl }),
  );
}

export function handleBrowserFrameEvent(msg: WsBrowserFrameEvent): void {
  _lastBrowserFrame = msg.data;
  window.dispatchEvent(new CustomEvent('browser-frame', { detail: msg.data }));
}
