---
paths:
  - frontend/src/App.tsx
  - frontend/src/**/*[rR]outer*
---

# 路由规范

本规范基于 React Router v6 的设计意图，禁止将路由层降级为"字符串解析器"。

---

## 1. 必须使用 React Router 嵌套路由

### 禁止事项

- **禁止**在 `App.tsx` 中将所有路由指向同一个组件，然后在组件内部用 `pathToView` 做分发。
- **禁止**在组件内部维护"虚拟路由状态"（如 `activeView: 'chat' | 'models' | ...`）并通过它控制渲染。
- **禁止**绕过 React Router，让 URL 和组件的映射关系分裂在两处。

### 正确做法

`App.tsx` 路由层必须是 URL → 组件的唯一映射点，子路由通过 `<Outlet />` 渲染：

```tsx
// ✅ App.tsx：路由层直接映射到具体页面组件
<Routes>
  <Route path="/" element={<RootLayout />}>
    <Route index element={<ChatHome />} />
    <Route path="chat/:sessionId" element={<ChatView />} />
    <Route path="models" element={<ModelCenterPage />} />
    <Route path="knowledge-bases" element={<KnowledgeBasePage />}>
      <Route path=":kbId" element={<KnowledgeBaseDetailPage />} />
      <Route path=":kbId/import" element={<KnowledgeImportPage />} />
    </Route>
    <Route path="*" element={<NotFound />} />
  </Route>
</Routes>
```

```tsx
// ✅ RootLayout.tsx：用 <Outlet /> 渲染子路由
export default function RootLayout() {
  return (
    <>
      <RagBaseSidebar />   {/* 或由 Layout 组件统一渲染 */}
      <main><Outlet /></main>
    </>
  )
}
```

### 反例（当前项目现状，禁止继续新增）

```tsx
// ❌ App.tsx 把所有路由写死到同一个组件
<Route path="/" element={<RagBaseWorkstation />} />
<Route path="/chat/:sessionId" element={<RagBaseWorkstation />} />

// ❌ RagBaseWorkstation 内部再做路径解析
const activeView = pathToView(location.pathname)  // 虚拟路由
switch (activeView) { ... }
```

---

## 2. 路由参数必须通过 useParams 消费

### 禁止事项

- **禁止**从 `window.location.pathname` 解析路由参数。
- **禁止**手动拆分 URL 字符串来获取 sessionId、kbId 等参数。

### 正确做法

```typescript
// ✅ 通过 React Router 提供的 hook
const { sessionId } = useParams<{ sessionId: string }>()

// ✅ 导航必须通过 useNavigate，不直接操作 history
const navigate = useNavigate()
navigate(`/chat/${newSessionId}`)
```

---

## 3. 导航必须声明式，不允许命令式 DOM 操作

### 禁止事项

禁止以下操作：
- `window.location.hash = '#section'`
- `element.scrollIntoView()` 用于"导航跳转"
- 直接 pushState / replaceState

### 正确做法

- 页面间导航：`useNavigate()` 或 `<Link>`
- 同页锚点：确保目标元素有 `id`，通过 `<Link to="#section">`
- 返回上一页：`navigate(-1)` 或 `useNavigate()` + 历史栈

---

## 4. 权限路由必须集中声明

### 禁止事项

- **禁止**在每个页面组件内部重复检查登录状态。

### 正确做法

在路由层声明一个 `<RequireAuth>` wrapper，所有需要认证的路由统一包裹：

```tsx
<Route element={<RequireAuth />}>
  <Route path="/chat/:sessionId" element={<ChatView />} />
  <Route path="/*" element={<ProtectedLayout />} />
</Route>
```

`RequireAuth` 内部检查 `useAuth().isAuthenticated`，未登录时重定向到 `/login`。

---

## 5. 404 路由是必须的

- **必须**有通配符路由 `<Route path="*" element={<NotFound />} />` ，防止用户浏览到未定义 URL 时得到空白页面。
- 404 页面应提供返回首页的入口。
