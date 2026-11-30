import { refreshTokens } from './auth';

/**
 * 单飞（single-flight）刷新协调器。
 *
 * axios 401 拦截器和 AuthContext 都会触发刷新。后端会轮换 refresh token，
 * 因此两个并发刷新会产生竞争：一个成功，另一个返回 401 并被错误地当作
 * “会话已过期”（登出 + 清除所选模型）。此机制将并发刷新合并为单个请求。
 * refresh token 存放在 httpOnly cookie 中 —— 自动发送。
 */
let refreshPromise: Promise<void> | null = null;

export function refreshAccessToken(): Promise<void> {
  if (refreshPromise) return refreshPromise;
  refreshPromise = refreshTokens().finally(() => {
    refreshPromise = null;
  });
  return refreshPromise;
}
