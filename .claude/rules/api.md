---
paths:
  - backend/src/routers/**
  - frontend/src/data/**
---

# API 契约规范

## 契约七项

新增/修改路由 MUST 在 docstring 覆盖以下七项(缺项即 review 打回)：

1. **职责**：一句话「管什么，不管什么」
2. **参数**：只写非类型可推导的约定(空白值语义、None 含义)
3. **返回**：正常值 + 空值/降级路径
4. **异常**：何时抛 ErrorCode
5. **副作用**：写审计/发通知/触发任务；纯函数不写
6. **线程/并发安全**：共享状态必写；纯函数不写
7. **示例**：仅调用形态不直观时给

边界 MUST 显式：空输入、空集合、并发调用、失败降级、幂等性。

## 门面唯一取数口

- MUST 组件通过 `frontend/src/data/` 门面取数——NEVER 组件直连 `api/client`
- MUST 新增/修改后端 API 时同步更新 `data/` 门面——NEVER 只改后端不更新门面
- MUST 前端门面函数头部注释写明：取什么、失败降级、唯一取数口地位

## 错误统一

- MUST 错误统一走 ErrorCode/统一错误结构——NEVER 裸抛字符串或 HTTPException
- NEVER 响应口径与 GET 不一致：PUT/POST 回填 MUST 以重读结果为准

## 审计与降级

- MUST 写审计日志的代码注释写明「记录了什么、为什么」(治理链路可追溯要求)
- MUST 降级路径写进契约：如 rerank 失败→向量原始排序、索引积压→状态口径

## 反例

- 组件 `import { listKeys } from '@/api/client/keys'` 绕过部门门面——改后端时门面不同步，失败静默；路由 docstring 只有「更新 API Key」一句话，七项契约缺项；PUT 回填用 update 返回值而非重读响应，与 GET 口径漂移。
