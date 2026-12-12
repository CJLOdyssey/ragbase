---
paths:
  - frontend/src/hooks/**
  - frontend/src/stores/**
  - frontend/src/contexts/**
---

# 架构与状态管理规范

本规范基于对当前项目代码的审查结论制定，所有新编写的代码必须遵守。

## 1. Hook 拆分原则（禁止上帝 Hook）

### 禁止事项

- **禁止**在单个 Hook 中管理多类互不相关的状态。
- **禁止**将"上帝 Hook"（单文件超过 200 行，涉及 3 个以上独立关注点）作为长期方案。
- **禁止**在 Hook 中直接调用 `useChatStore.getState().xxx` 来读取或修改状态，绕过 store 的 action 层。

### 正确做法

按关注点将状态拆解为独立 Hook，每个 Hook 封装一个边界清晰的状态域：

```
// ✅ 按关注点拆分
const { sidebar }      = useSidebar()
const { sessions }     = useSessions()
const { models }       = useModelSelection()
const { messages }     = useChatDisplay()
const { chatActions }  = useChatActions()

// ❌ 上帝 Hook（反例）
const state = useHomeState() // 同时管理侧栏、会话列表、模型选择、消息、路由
```

Hook 拆分标准：
- 一个 Hook 只负责一个关注点（如"会话列表 + CRUD"、"模型选择 + 持久化"）
- 超过 150 行时立即评审是否应进一步拆分
- 业务逻辑（如"提交时检查并发防护"）必须封装在 Hook 或 action 内部，不散落在调用方

---

## 2. 状态修改必须走 Store Action

### 禁止事项

- **禁止**组件直接调用 `useChatStore.setState({ ... })` 修改状态。
- **禁止**绕过 store 的 action 接口直接操纵共享状态。
- **禁止**在组件内部对全局 store 做任何写操作，除非通过 pre-defined action。

### 正确做法

状态修改统一通过 store 中导出的 action：

```typescript
// ✅ 通过 store action 修改状态
// chatStore.ts 中定义
dismissNotice: () => set({ notice: null }),

// 组件中调用
useChatStore((s) => s.dismissNotice)

// ❌ 直接 setState（反例）
useChatStore.setState({ notice: null })
```

### 例外

以下情况可以直接读取 store（只读），无需通过 action：
- `useChatStore((s) => s.messages)` — selector 是合法的
- `useChatStore.getState().currentSessionId` — 读取当前值用于逻辑判断，不修改

---

## 3. Prop Drilling 限制

### 问题定义

当组件向深层子组件传递超过 **8 个 props** 时，视为 prop drilling 失控。

### 禁止事项

- **禁止**将"所有父组件的状态"平铺成 prop list 传递给深层子组件。
- **禁止**在中间层组件中"透传 8+ 个 prop 且不做任何加工"。

### 正确做法

层级超过 3 层或 prop 数量超过 8 个时，必须使用 Context 或组合 Hook 封装：

```typescript
// ✅ 使用 Context 传递主题/布局等高频共享状态
const SidebarContext = createContext<SidebarContextValue>(null!)
// 组件内消费
const { isSidebarOpen, onToggle } = useContext(SidebarContext)

// ✅ 使用组合 Hook 让子组件自行订阅所需状态
// RagBaseSidebar 内部订阅 SidebarContext，而不是由父组件传入 15 个 prop
```

### 阈值规则

| 条件 | 必须使用的方案 |
|---|---|
| Props 数量 > 8 或传递层级 > 3 | Context 或组合 Hook |
| 跨多个不相关子组件共享的状态 | Context |
| 同一子树内聚合多个相关状态 | 组合 Hook |

---

## 4. 并发与竞态防护

### 禁止事项

- **禁止**在每个"提交入口"重复编写并发防护逻辑（如 `if (status === 'running') return`）。
- **禁止**允许同一用户操作触发两个并行 run 共享同一个 streamHandler。

### 正确做法

并发防护逻辑必须封装在 store action 或统一 guard 中：

```typescript
// chatStore.ts 或 chatActions.ts 中
async function submitRequirement(...) {
  const status = get().status
  if (status === 'loading' || status === 'running') return  // 唯一入口防护
  // ...
}
```

新增提交入口时，优先复用同一 guard，不允许在多个分散位置重复检查。
