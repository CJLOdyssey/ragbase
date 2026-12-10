import { disconnectRun } from '../api/websocket';
import type { ChatState } from './chatTypes';
import {
  handleBalanceWarningEvent,
  handleErrorEvent,
  handleInfoEvent,
  handleMessageEvent,
  handleOpenUrlEvent,
  handleWarningEvent,
} from './messageHandler';
import {
  handleResultEvent,
  handleTeamResultEvent,
  handleThinkingDoneEvent,
  handleThumbsEvent,
} from './resultHandler';
import {
  handleApprovalRequest,
  handleStreamEvent,
  handleTeamResultMeta,
  handleThinkingStreamEvent,
} from './streamHandler';
import type { WsEvent } from './wsEvents';

type SetFn = (fn: (state: ChatState) => Partial<ChatState>) => void;
type GetFn = () => ChatState;

const _activeStreamMsgIds = new Set<string>();

/** 释放已结束/被取消 run 的流式消息 id 记录（result/error 之外的清理入口）。 */
export function releaseActiveStreamMsgIds(runId: string): void {
  if (runId) _activeStreamMsgIds.delete(runId);
}

/**
 * 次要事件分派（不影响主流程状态机的几类）：warning / open_url / thumbs。
 *
 * 单独抽出是为了压住 `createStreamHandler` 的分支复杂度（ESLint complexity
 * 上限 15）——每新增一种事件都往主函数里塞 if 会很快超限。
 * 返回 true 表示事件已被消费。
 */
function dispatchSecondaryEvent(set: SetFn, msg: WsEvent): boolean {
  if (msg.type === 'warning') {
    // 非阻断提示（例如回答被输出上限截断）：不断开 WS，继续接收后续事件。
    handleWarningEvent(set, msg);
    return true;
  }
  if (msg.type === 'open_url') {
    handleOpenUrlEvent(msg);
    return true;
  }
  if (msg.type === 'thumbs') {
    handleThumbsEvent(set, msg);
    return true;
  }
  return false;
}

export function createStreamHandler(set: SetFn, get: GetFn) {
  return (data: unknown) => {
    const msg = data as WsEvent;

    if (msg.type === 'stream') {
      handleStreamEvent(set, get, _activeStreamMsgIds, msg);
      return;
    }

    if (msg.type === 'thinking_stream') {
      handleThinkingStreamEvent(set, get, _activeStreamMsgIds, msg);
      return;
    }

    if (msg.type === 'message') {
      handleMessageEvent(set, msg);
      return;
    }

    if (msg.type === 'thinking_done') {
      handleThinkingDoneEvent(set, msg);
      return;
    }

    if (msg.type === 'info') {
      handleInfoEvent(set, msg);
      return;
    }

    if (msg.type === 'error') {
      handleErrorEvent(set, msg);
      // 后端 error 事件后 run 已终态：主动断开 WS。subscribe_run 只在
      // result 时关闭流，否则挂到 60s idle——每次 error 占 pubsub 一分钟，
      // 与 Redis 泄漏治理目标相悖。
      disconnectRun(get().currentRunId || '');
      return;
    }

    if (dispatchSecondaryEvent(set, msg)) {
      return;
    }

    if (msg.type === 'balance_warning') {
      handleBalanceWarningEvent(set, msg);
      disconnectRun(get().currentRunId || '');
      return;
    }

    if (msg.type === 'result') {
      handleResultEvent(set, get, _activeStreamMsgIds, msg);
      return;
    }

    if (msg.type === 'team_result') {
      handleTeamResultEvent(set, get, _activeStreamMsgIds, msg);
      handleTeamResultMeta(set, msg);
      return;
    }

    if (msg.type === 'approval_request') {
      handleApprovalRequest(set, msg);
    }
  };
}
