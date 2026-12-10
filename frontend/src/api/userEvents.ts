import Logger from '../utils/logger';

export type UserEventType =
  'session.created' | 'session.updated' | 'session.deleted';

export interface UserEvent {
  type: UserEventType;
  session_id: string;
  ts: number;
}

export type UserEventHandler = (event: UserEvent) => void;

const EVENTS_URL = `${window.location.protocol === 'https:' ? 'wss:' : 'ws:'}//${window.location.host}/api/ws/events`;

let ws: WebSocket | null = null;
const listeners = new Set<UserEventHandler>();
const reconnectHandlers = new Set<() => void>();
let reconnectTimer: ReturnType<typeof setTimeout> | undefined;
let attempts = 0;
// 主动断开标志：close() 的 onclose 在真实浏览器中是异步派发的，
// 若无此标志，最后一个监听器离开后 onclose 仍会重新武装重连定时器，
// 造成无监听器的 WebSocket 无限重连循环。
let stopped = false;

function open(): void {
  if (stopped) return;
  try {
    ws = new WebSocket(EVENTS_URL);
  } catch {
    return;
  }
  ws.onopen = () => {
    attempts = 0;
    reconnectHandlers.forEach((h) => h());
  };
  ws.onmessage = (raw) => {
    try {
      const data = JSON.parse(raw.data) as UserEvent;
      if (data && typeof data.type === 'string' && data.session_id) {
        listeners.forEach((l) => l(data));
      }
    } catch {
      // 忽略格式错误的帧
    }
  };
  ws.onclose = () => {
    if (stopped) return;
    scheduleReconnect();
  };
  ws.onerror = () => {
    // onclose 触发重连
  };
}

function scheduleReconnect(): void {
  if (stopped) return;
  if (reconnectTimer) clearTimeout(reconnectTimer);
  attempts += 1;
  const delay = Math.min(1000 * 2 ** attempts, 30000);
  reconnectTimer = setTimeout(open, delay);
}

export function connectUserEvents(
  onEvent: UserEventHandler,
  onReconnect?: () => void,
): void {
  stopped = false;
  listeners.add(onEvent);
  if (onReconnect) reconnectHandlers.add(onReconnect);
  if (!ws || ws.readyState === WebSocket.CLOSED) {
    open();
  }
}

export function disconnectUserEvents(
  onEvent: UserEventHandler,
  onReconnect?: () => void,
): void {
  listeners.delete(onEvent);
  if (onReconnect) reconnectHandlers.delete(onReconnect);
  if (listeners.size === 0 && ws) {
    stopped = true;
    const socket = ws;
    ws = null;
    if (reconnectTimer) clearTimeout(reconnectTimer);
    reconnectTimer = undefined;
    // CONNECTING 状态下调用 close() 会抛
    // "WebSocket is closed before the connection is established"
    //（React StrictMode 快速挂载/卸载时出现）。尚未打开时改为待 open 后关闭，
    // 其余状态直接 close，并统一吞掉异常，避免影响卸载流程。
    try {
      if (socket.readyState === WebSocket.CONNECTING) {
        socket.onopen = () => {
          try {
            socket.close();
          } catch {
            /* noop */
          }
        };
      } else {
        socket.close();
      }
    } catch {
      /* noop */
    }
  }
}

// 保留模块 logger 引用，保持日志风格一致。
void Logger;
