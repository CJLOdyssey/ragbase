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
  <Route element={<RequireAuth />}>
    <Route element={<RootLayout />}>
      <Route index element={<ChatView />} />
      <Route path="chat/:sessionId" element={<ChatView />} />
      <Route path="models" element={<ManagePage />} />
      <Route path="knowledge-bases" element={<KnowledgeBasePage />} />
      <Route path="knowledge-items" element={<KnowledgeItemsPage />} />
      <Route path="monitoring" element={<ManagePage />} />
      <Route path="*" element={<NotFound />} />
    </Route>
  </Route>
</Routes>
```

管理页统一包一层 `<Route element={<ManagePage />}>` 壳（由 `<Outlet />` 渲染子页），壳提供拖拽遮罩与 API 错误横幅，子页只负责内容。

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

`RequireAuth` 内部检查 `useAuth().isAuthenticated`；**本项目登录入口是 AuthGate 的弹窗而非 `/login` 页面**，故未登录时打开登录弹窗、不重定向（`RequireAuth.tsx` 已按此实现）。

---

## 5. 404 路由是必须的

- **必须**有通配符路由 `<Route path="*" element={<NotFound />} />` ，防止用户浏览到未定义 URL 时得到空白页面。
- 404 页面应提供返回首页的入口。本项目实现在 `frontend/src/components/studio/NotFound.tsx`，文案走 i18n（`common.notFound.*`）。

---

## 迁移记录（2026-12）

旧实现将全部路由（含 `*`）指向单一 `RagBaseWorkstation`，组件内部用 `viewRoutes.ts` 的 `pathToView` 做虚拟分发，`activeView` 状态控制渲染。该方案让 URL→组件映射分裂两处、路由参数靠手切 pathname、无 404 兜底。

已迁移为 React Router 嵌套路由：`App.tsx` 为唯一映射点，外壳 `RootLayout`（侧栏 + 抽屉 + Modals）、聊天 `ChatView`、管理页统一包 `ManagePage` 壳、参数走 `useParams`、`*` 落 `NotFound`。`viewRoutes.ts` / `viewTypes.ts` / `ManageViewSwitch.tsx` 已删除；侧栏高亮由 `RagBaseSidebar` 内部 `useLocation` 派生，不再透传 `activeView`。防复发 lint 见 `eslint.config.js`（`no-restricted-syntax` 禁在 `App.tsx` 之外声明 `<Route>` / `createBrowserRouter`）。
