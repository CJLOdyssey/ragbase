---
paths:
  - frontend/src/**/*.{ts,tsx}
---

# TypeScript 与类型规范

本规范针对当前项目中被发现的典型违规模式（如 `types/index.ts` 混入运行时代码、`as` 类型断言泛滥），所有新代码必须遵守。

---

## 1. 类型文件只放类型声明

### 禁止事项

- **禁止**在 `types/` 目录下的文件中导入或定义任何运行时逻辑。
- **禁止**在类型声明文件中定义函数、常量、或执行副作用。
- **禁止**将工具函数、异步逻辑、全局状态混入"纯类型"文件。

### 正确做法

`types/` 文件中只允许出现 `interface`、`type`、`export type`、`import type`：

```typescript
// ✅ types/index.ts — 只放类型
export interface ChatMessage {
  id: string;
  role: 'user' | 'assistant';
  content: string;
}

// ✅ 运行时逻辑放在 utils/ 或 services/ 中
// utils/messageUtils.ts
export function getSenderLabel(role: string): string { ... }

// ❌ 反例：在 types/index.ts 中写运行时逻辑
export function getSenderLabel(messages: ChatMessage[], role: string) {
  const found = messages.find(...)
  return { icon: found.icon || '◆', ... }
}
```

### 文件职责边界

| 目录 | 允许内容 | 禁止内容 |
|---|---|---|
| `types/` | interface、type、type-only export | 函数、class、常量数组、I/O |
| `utils/` | 纯函数、常量、无副作用工具 | 直接操作 DOM、组件渲染 |
| `stores/` | Zustand/Redux store、action | UI 组件渲染 |

---

## 2. 禁止无意义的 `as` 类型断言

### 问题定义

当前代码中存在大量 `as` 断言掩盖了实际类型不安全问题，例如：

```typescript
// 反例：用 as 覆盖类型系统
const INITIAL_STATE = {
  status: 'idle' as AppStatus,
  wsStatus: 'disconnected' as ChatState['wsStatus'],
}
```

### 禁止事项

- **禁止**用 `as` 来"欺骗" TypeScript 让它接受本来不安全的赋值。
- **禁止**在值已经是正确字面量类型时仍坚持用 `as` 强制转换（冗余断言）。
- **禁止**使用 `as unknown as TargetType` 双跳转逃生舱，除非有第三方库的类型定义确实滞后且无法通过泛型解决。

### 正确做法

**优先使用类型推导和泛型：**

```typescript
// ✅ 通过泛型让 TypeScript 自动推导 ParameterizedState
type InitStatus = 'idle' | 'loading' | 'running' | 'completed' | 'error'
type InitWsStatus = 'disconnected' | 'connecting' | 'connected'

const INITIAL_STATE = {
  status: 'idle' satisfies InitStatus,   // satisfies：值不对时仍报错，但保留具体字面量类型
  wsStatus: 'disconnected' satisfies InitWsStatus,
} satisfies Partial<ChatState>
```

**使用 `satisfies` 替代不必要的 `as`：**

- `satisfies` 校验值符合类型，同时保留字面量推断——比 `as` 更安全。
- 仅在第三方库类型声明不完整时才考虑 `as unknown as`。

### `as` 使用白名单

仅在以下场景允许 `as`：

1. 第三方库 `.d.ts` 声明滞后于运行时（如 `@ant-design/cssinjs` 的 `layer` 参数）
2. DOM API 返回类型与预期不符（如 `event.target as HTMLInputElement`）
3. 从 `JSON.parse` 的解构需要窄化（此时应优先使用 runtime guard）

---

## 3. 类型分支必须穷尽（Discriminated Unions）

### 禁止事项

- **禁止**在 switch 中遗漏 case 而返回 `unknown` 或 `any`。

### 正确做法

使用判别联合类型（discriminated union）保证穷尽：

```typescript
type ApiError =
  | { kind: 'network'; message: string }
  | { kind: 'timeout'; message: string }
  | { kind: 'server'; status: number; message: string }
  | { kind: 'auth_unauthorized'; message: string }

function handleError(err: ApiError) {
  switch (err.kind) {
    case 'network':   return showNetworkError(err.message)
    case 'timeout':   return showTimeoutError(err.message)
    case 'server':    return showServerError(err.status, err.message)
    case 'auth_error':return redirectToLogin(err.message)
  }
  // TypeScript 在此处自动推断 exhaustiveness，无需 default
}
```

---

## 4. 禁止 `any`（声明与断言同等）

声明 `: any` 与断言 `as any` 同等禁止；确需临时使用 MUST 在同处注释原因，并开 TODO 跟踪，issue 号必填(TODO 格式见 commenting.md §TODO 格式)：

```typescript
// ❌ 声明反例
const data: any = await fetchData()

// ❌ 断言反例
const data = await fetchData() as any

// ✅ 临时写法（格式见 commenting.md）
// TODO(issue #123, P1, @frontend): 替换为具体 Response 类型；移除条件：接口类型定义上线
const data = await fetchData() as any
```

---

## 5. localStorage / JSON.parse 必须有运行时 guard

### 禁止事项

- **禁止**直接使用 `JSON.parse(localStorage.getItem(...))` 而不校验类型。
- **禁止**信任 localStorage 中的数据结构而不加兜底。

### 正确做法

```typescript
// ✅ 使用 type guard 校验
function readRecentModels(): string[] {
  try {
    const raw = localStorage.getItem('ragbase-recent-models')
    if (!raw) return []
    const parsed: unknown = JSON.parse(raw)
    if (!Array.isArray(parsed)) return []
    return parsed.filter((x): x is string => typeof x === 'string')
  } catch {
    return []  // localStorage 损坏时优雅降级
  }
}
```
