import type { SessionDetail, SessionItem } from '../../types';
import api from './instance';

/** 获取会话列表；失败 reject ApiError(拦截器已归一化)，调用方按 isError/ErrorCode 降级。 */

export async function listSessions(limit = 50): Promise<SessionItem[]> {
  const { data } = await api.get('/sessions', { params: { limit } });
  return data;
}

/** 获取会话详情；失败 reject ApiError(拦截器已归一化)，调用方按 isError/ErrorCode 降级。 */

export async function getSessionDetail(
  sessionId: string,
): Promise<SessionDetail> {
  const { data } = await api.get(`/sessions/${sessionId}`);
  return data;
}

/** 新建会话；失败 reject ApiError(拦截器已归一化)，调用方按 isError/ErrorCode 降级。 */

export async function createSession(
  title = '\u65b0\u5bf9\u8bdd',
): Promise<{ id: string; title: string }> {
  const { data } = await api.post('/sessions', { title });
  return data;
}

/** 重命名会话；失败 reject ApiError(拦截器已归一化)，调用方按 isError/ErrorCode 降级。 */

export async function renameSession(
  sessionId: string,
  title: string,
): Promise<void> {
  await api.put(`/sessions/${sessionId}`, { title });
}

/** 置顶会话；失败 reject ApiError(拦截器已归一化)，调用方按 isError/ErrorCode 降级。 */

export async function pinSession(
  sessionId: string,
  isPinned: boolean,
): Promise<void> {
  await api.put(`/sessions/${sessionId}/pin`, { is_pinned: isPinned });
}

/** 删除会话；失败 reject ApiError(拦截器已归一化)，调用方按 isError/ErrorCode 降级。 */

export async function deleteSession(sessionId: string): Promise<void> {
  await api.delete(`/sessions/${sessionId}`);
}

/** 更新会话绑定知识库；失败 reject ApiError(拦截器已归一化)，调用方按 isError/ErrorCode 降级。 */

export async function updateSessionKBs(
  sessionId: string,
  knowledgeBaseIds: string[],
): Promise<void> {
  await api.put(`/sessions/${sessionId}/knowledge-bases`, {
    knowledge_base_ids: knowledgeBaseIds,
  });
}

export interface MemoryItem {
  id: string;
  agent_role: string;
  content_type: string;
  summary: string;
  details: string | null;
  created_at: string | null;
}

/** 获取会话记忆；失败 reject ApiError(拦截器已归一化)，调用方按 isError/ErrorCode 降级。 */

export async function listSessionMemories(
  sessionId: string,
): Promise<MemoryItem[]> {
  const { data } = await api.get(`/sessions/${sessionId}/memories`);
  return data;
}

/** 删除会话记忆；失败 reject ApiError(拦截器已归一化)，调用方按 isError/ErrorCode 降级。 */

export async function deleteMemory(memoryId: string): Promise<void> {
  await api.delete(`/memories/${memoryId}`);
}

/** 导出会话记忆；失败 reject ApiError(拦截器已归一化)，调用方按 isError/ErrorCode 降级。 */

export async function exportSessionMemories(
  sessionId: string,
  format: 'json' | 'md',
): Promise<Blob> {
  const { data } = await api.get(`/sessions/${sessionId}/memories/export`, {
    params: { format },
    responseType: 'blob',
  });
  return data;
}

/** 实例级健康检查；失败 reject ApiError(拦截器已归一化)，调用方按 isError/ErrorCode 降级。 */

export async function healthCheck(): Promise<Record<string, unknown>> {
  const { data } = await api.get('/health');
  return data;
}
