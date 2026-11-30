import { useEffect, useRef } from 'react';
import { useAuth } from '../auth/AuthContext';
import {
  connectUserEvents,
  disconnectUserEvents,
  type UserEventHandler,
} from '../../api/userEvents';

/**
 * 跨客户端实时同步：连接已认证用户的 events 频道，
 * 并将会话 CRUD 事件 + 重连转发给调用者。
 */
export function useUserEvents(
  onEvent: UserEventHandler,
  onReconnect?: () => void,
) {
  const { isAuthenticated } = useAuth();
  const onEventRef = useRef(onEvent);
  const onReconnectRef = useRef(onReconnect);
  useEffect(() => {
    onEventRef.current = onEvent;
    onReconnectRef.current = onReconnect;
  });

  useEffect(() => {
    if (!isAuthenticated) return;
    const handler: UserEventHandler = (e) => onEventRef.current(e);
    const reconnect = () => onReconnectRef.current?.();
    connectUserEvents(handler, reconnect);
    return () => {
      disconnectUserEvents(handler, reconnect);
    };
  }, [isAuthenticated]);
}
