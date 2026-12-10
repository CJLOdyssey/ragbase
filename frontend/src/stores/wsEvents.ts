/** 用于聊天流式传输的 WebSocket 事件类型 */

import type { RagSource } from '../types';

export interface WsStreamEvent {
  type: 'stream';
  content?: string;
  thinking?: string;
  agent_name?: string;
}

export interface WsThinkingStreamEvent {
  type: 'thinking_stream';
  content?: string;
  thinking?: string;
  agent_name?: string;
}

export interface WsMessageEvent {
  type: 'message';
  content?: string;
  thinking?: string;
  role?: string;
  agent_name?: string;
  round_number?: number;
  sources?: RagSource[];
}

export interface WsThinkingDoneEvent {
  type: 'thinking_done';
  thinking?: string;
  agent_name?: string;
}

export interface WsInfoEvent {
  type: 'info';
  content?: string;
  data?: string;
}

export interface WsErrorEvent {
  type: 'error';
  content?: string;
  /** 后端口径：错误文案放在 message 字段 */
  message?: string;
  code?: string;
}

export interface WsWarningEvent {
  type: 'warning';
  content?: string;
  message?: string;
  code?: string;
}

export interface WsBalanceWarningEvent {
  type: 'balance_warning';
  content?: string;
  message?: string;
}

export interface WsOpenUrlEvent {
  type: 'open_url';
  url?: string;
}

export interface WsBrowserFrameEvent {
  type: 'browser_frame';
  data: string;
}

export interface WsResultEvent {
  type: 'result';
  run_id?: string;
  [key: string]: unknown;
}

/** 来自 N1 团队后端的按角色判定（contract-N1）。 */
export interface TeamVerdict {
  role: string;
  approved: boolean;
  reason?: string;
  rounds: number;
}

export interface WsTeamResultEvent {
  type: 'team_result';
  artifacts?: Record<string, unknown>;
  display?: string;
  verdicts?: Record<string, TeamVerdict>;
  rounds?: number;
  [key: string]: unknown;
}

export interface WsApprovalRequestEvent {
  type: 'approval_request';
  run_id?: string;
  node?: string;
}

export interface WsThumbsEvent {
  type: 'thumbs';
  [key: string]: unknown;
}

export type WsEvent =
  | WsStreamEvent
  | WsThinkingStreamEvent
  | WsMessageEvent
  | WsThinkingDoneEvent
  | WsInfoEvent
  | WsErrorEvent
  | WsWarningEvent
  | WsBalanceWarningEvent
  | WsOpenUrlEvent
  | WsBrowserFrameEvent
  | WsResultEvent
  | WsTeamResultEvent
  | WsApprovalRequestEvent
  | WsThumbsEvent;
