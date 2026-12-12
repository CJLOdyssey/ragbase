import { useEffect } from 'react';
import { Outlet } from 'react-router-dom';
import { useAuth } from './AuthContext';

/**
 * 路由层统一鉴权壳：未登录时不渲染任何业务内容，只触发登录弹窗。
 *
 * 契约：
 * - 参数：无（包装在 <Route element={<RequireAuth />}> 内，其 children 由 <Outlet /> 承接）
 * - 返回：loading 与未登录均渲染 null（内容不挂载）；已登录渲染 <Outlet />
 * - 异常：无
 * - 副作用：未登录时调用 openLoginModal（登录入口是弹窗而非 /login 页面，故不重定向）
 * - 并发/竞态：loading 期间不判权，避免恢复会话瞬间闪登录弹窗
 */
export default function RequireAuth() {
  const { isAuthenticated, loading, openLoginModal } = useAuth();

  useEffect(() => {
    // loading 期间身份未决，不弹窗；恢复会话只差一次 cookie 请求，空白可接受
    if (!loading && !isAuthenticated) openLoginModal();
  }, [isAuthenticated, loading, openLoginModal]);

  // loading 期间身份未决，同样不挂载内容：恢复会话只差一次 cookie 请求，空白可接受
  if (loading || !isAuthenticated) return null;
  return <Outlet />;
}
