import {
  useCallback,
  useMemo,
  useState,
  type Dispatch,
  type SetStateAction,
} from 'react';
import { useNavigate } from 'react-router-dom';
import type { SessionItem } from '../../types';
import type { Conversation } from '../../types/studio';
import {
  deleteSession,
  listSessions,
  pinSession,
  renameSession,
} from '@/data/sessions';
import {
  persistActiveConvId,
  toConversation,
  writeSessionsCache,
} from '../../stores/sessionCache';
import { mergeSessions } from '../../stores/sessionMerge';
import { useChatStore } from '../../stores/chatStore';
import Logger from '../../utils/logger';

interface SessionOpsParams {
  cachedSessions: SessionItem[];
  setCachedSessions: Dispatch<SetStateAction<SessionItem[]>>;
  activeConvId: string | null;
  setRestoring: (restoring: boolean) => void;
}

// 会话列表增删改（本地乐观 tweak + 后端同步）。localTweaks/deletedIds 是
// 仅前端生效的轻量覆盖（重命名/置顶/删除），刷新后以后端数据为准。
export function useSessionOps({
  cachedSessions,
  setCachedSessions,
  activeConvId,
  setRestoring,
}: SessionOpsParams) {
  const navigate = useNavigate();
  const [localTweaks, setLocalTweaks] = useState<
    Record<string, { title?: string; isPinned?: boolean }>
  >({});
  const [deletedIds, setDeletedIds] = useState<Set<string>>(new Set());

  // 乐观更新失败时以 server 为准纠正本地列表（回滚 tweak/deletedIds 的残留）。
  const refetchSessions = useCallback(() => {
    listSessions(100)
      .then((data) => {
        // 唯一化归并：保留发送中的乐观占位（temp）
        setCachedSessions((prev) => {
          const merged = mergeSessions(prev, data);
          writeSessionsCache(merged);
          return merged;
        });
      })
      .catch(() => {
        // 纠正请求也失败：tweak/deletedIds 已回滚，列表维持本地状态，
        // 待下一次 sessions 重查或 WS 事件再与 server 对齐。
      });
  }, [setCachedSessions]);

  const dropTweak = useCallback((convId: string) => {
    setLocalTweaks((prev) => {
      if (!(convId in prev)) return prev;
      const next = { ...prev };
      delete next[convId];
      return next;
    });
  }, []);

  const conversations: Conversation[] = useMemo(() => {
    return cachedSessions
      .map(toConversation)
      .filter((c) => !deletedIds.has(c.id))
      .map((c) => {
        const tweak = localTweaks[c.id];
        return tweak
          ? {
              ...c,
              ...(tweak.title !== undefined ? { title: tweak.title } : {}),
              ...(tweak.isPinned !== undefined
                ? { isPinned: tweak.isPinned }
                : {}),
            }
          : c;
      });
  }, [cachedSessions, localTweaks, deletedIds]);

  const handleSelectConversation = useCallback(
    (convId: string | null) => {
      persistActiveConvId(convId);
      navigate(convId ? `/chat/${convId}` : '/');
    },
    [navigate],
  );

  const handleNewChat = useCallback(() => {
    persistActiveConvId(null);
    setRestoring(false);
    // 从首页发送首问后 URL 一直停在 `/`，此时 navigate('/') 是空操作、
    // 不触发路由 effect 的 reset，点「新建对话」看起来毫无反应。
    // 这里显式 reset，保证任何入口下都能真正回到空态。
    useChatStore.getState().reset();
    navigate('/');
  }, [navigate, setRestoring]);

  const handleDeleteConversation = useCallback(
    (convId: string) => {
      // 当前展示的会话有两种来源：URL（/chat/:id）或 store.currentSessionId
      // （从首页发送首问后 URL 仍停在 /，消息区却展示该会话）。仅看 activeConvId
      // 会漏掉后者，导致「删除当前打开会话后消息区不清空」。
      const isCurrent =
        activeConvId === convId ||
        useChatStore.getState().currentSessionId === convId;
      if (isCurrent) {
        persistActiveConvId(null);
        setRestoring(false);
        // 立即清空当前消息面板：navigate('/') 经 effect 延迟 reset，
        // 这里显式 reset 保证删除当前打开会话后消息区不会残留旧会话内容。
        useChatStore.getState().reset();
        navigate('/');
      }
      setDeletedIds((prev) => new Set(prev).add(convId));
      setCachedSessions((prev) => {
        const next = prev.filter((c) => c.id !== convId);
        writeSessionsCache(next);
        return next;
      });
      // 乐观占位（temp-*）无 server 会话，仅本地删除
      if (convId.startsWith('temp-')) return;
      deleteSession(convId).catch((err) => {
        Logger.warn(
          '[useHomeState] failed to delete session %s: %s',
          convId,
          String(err),
        );
        // 乐观删除失败 → 撤销 deletedIds 并以 server 为准恢复列表
        setDeletedIds((prev) => {
          if (!prev.has(convId)) return prev;
          const next = new Set(prev);
          next.delete(convId);
          return next;
        });
        refetchSessions();
      });
    },
    [activeConvId, navigate, setCachedSessions, setRestoring, refetchSessions],
  );

  const handleRenameConversation = useCallback(
    (convId: string, title: string) => {
      const trimmed = title.trim();
      if (!trimmed) return;
      setLocalTweaks((prev) => ({
        ...prev,
        [convId]: { ...prev[convId], title: trimmed },
      }));
      setCachedSessions((prev) => {
        const next = prev.map((c) =>
          c.id === convId ? { ...c, title: trimmed } : c,
        );
        writeSessionsCache(next);
        return next;
      });
      // 乐观占位（temp-*）无 server 会话，仅本地更新
      if (convId.startsWith('temp-')) return;
      renameSession(convId, trimmed).catch((err) => {
        Logger.warn(
          '[useHomeState] failed to rename session %s: %s',
          convId,
          String(err),
        );
        // 乐观重命名失败 → 回滚 tweak 并以 server 为准纠正标题
        dropTweak(convId);
        refetchSessions();
      });
    },
    [setCachedSessions, dropTweak, refetchSessions],
  );

  const handlePinConversation = useCallback(
    (convId: string) => {
      const current = conversations.find((c) => c.id === convId);
      const next = !current?.isPinned;
      setLocalTweaks((prev) => ({
        ...prev,
        [convId]: { ...prev[convId], isPinned: next },
      }));
      setCachedSessions((prev) => {
        const updated = prev.map((c) =>
          c.id === convId ? { ...c, is_pinned: next } : c,
        );
        writeSessionsCache(updated);
        return updated;
      });
      // 乐观占位（temp-*）无 server 会话，仅本地更新
      if (convId.startsWith('temp-')) return;
      pinSession(convId, next).catch((err) => {
        Logger.warn(
          '[useHomeState] failed to pin session %s: %s',
          convId,
          String(err),
        );
        // 乐观置顶失败 → 回滚 tweak 并以 server 为准纠正
        dropTweak(convId);
        refetchSessions();
      });
    },
    [conversations, setCachedSessions, dropTweak, refetchSessions],
  );

  return {
    conversations,
    handleSelectConversation,
    handleNewChat,
    handleDeleteConversation,
    handleRenameConversation,
    handlePinConversation,
  };
}
