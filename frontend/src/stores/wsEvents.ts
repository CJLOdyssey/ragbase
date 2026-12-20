/** 用于聊天流式传输的 WebSocket 事件类型 */

import type { RagSource } from '../types';

export interface WsStreamEvent {
  type: 'stream';
  content?: string;
  thinking?: string;
}

export interface WsThinkingStreamEvent {
  type: 'thinking_stream';
  content?: string;
  thinking?: string;
}

export interface WsMessageEvent {
  type: 'message';
  content?: string;
  thinking?: string;
  role?: string;
  sources?: RagSource[];
}

export interface WsThinkingDoneEvent {
  type: 'thinking_done';
  thinking?: string;
}

export interface WsErrorEvent {
  type: 'error';
  message?: string;
}

export interface WsWarningEvent {
  type: 'warning';
  message?: string;
}

export interface WsBalanceWarningEvent {
  type: 'balance_warning';
  content?: string;
}

export interface WsResultEvent {
  type: 'result';
  run_id?: string;
  content?: string;
  status?: string;
  [key: string]: unknown;
}

export type WsEvent =
  | WsStreamEvent
  | WsThinkingStreamEvent
  | WsMessageEvent
  | WsThinkingDoneEvent
  | WsErrorEvent
  | WsWarningEvent
  | WsBalanceWarningEvent
  | WsResultEvent;
