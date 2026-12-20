# RagBase 系统规范（SPEC）

> **规范驱动开发**：所有开发（新增/修改）必须遵循本文档。规范与代码冲突时以本文档为准并先更新本文档。

**产品定位**：RAG 知识库问答平台——上传私有文档构建知识库，基于检索增强生成（RAG）提供带来源引用的问答。独立仓库，覆盖认证、密钥管理、会话与运行、流式问答、知识库与检索、质量监控等完整链路。

---

## 一、全局约束（Global Constraints）

### 1.1 技术栈版本

| 层 | 技术 | 版本约束 |
|---|---|---|
| 后端语言 | Python | >= 3.11 |
| 后端框架 | FastAPI + SQLAlchemy(async) + asyncpg | 以 pyproject.toml / uv.lock 为准 |
| 任务队列 | Celery + Redis | 异步索引与归档任务 |
| 前端 | React + Vite + TypeScript | Node 22 |
| 前端 UI | Ant Design + Tailwind（对话问答）+ 自研组件 | 统一走设计令牌 |
| 数据库 | PostgreSQL + pgvector | pgvector/pg16，端口 5433 |
| 向量/embedding | OpenAI 兼容嵌入接口（用户配置的嵌入模型） | 经知识库绑定的嵌入模型生成 |

### 1.2 代码规范

- ruff：line-length=120，select E/F/I/N/W/UP/B/SIM（从 pyproject.toml 继承，禁止放宽）
- mypy：strict 模式 + pydantic 插件（从 pyproject.toml 继承）
- 前端：tsc --noEmit 必须零错误；eslint 零 error
- 单文件 ≤400 行，超限拆分
- 禁止大段 if-else/嵌套分支：早返回、策略模式、字典映射、状态机

### 1.3 命名规范

| 项 | 规则 |
|---|---|
| 后端模块 | 小写下划线（如 `routers/knowledge_items.py`） |
| 路由前缀 | `/api/<资源名>` 复数或明确动作路径 |
| 数据库名 | `ragbase`（独立容器 5433，pgvector/pg16） |
| 前端组件 | PascalCase，页面组件 `Page` 后缀 |
| i18n key | 点分命名空间，全部走 t()，禁止硬编码中文文案 |

### 1.4 依赖约束

- 依赖声明在 `pyproject.toml` `[project].dependencies`，锁定于 `uv.lock`，单一来源
- 新增依赖必须评审（LLM 调用统一走 OpenAI 兼容 HTTP 协议）
- LLM 调用统一走 streaming/chat_completion.py 的 OpenAI 兼容协议，直接流式补全
- RAG 嵌入走用户配置的 OpenAI 兼容嵌入接口，不新增向量库替代方案（pgvector 已锁定）

### 1.5 安全

- 所有业务 API 必须过 AuthMiddleware
- API Key 走 vault（服务端解密，永不暴露给前端）
- 上传文件大小限制走 RequestSizeLimitMiddleware
- 用户输入做长度校验（max_question_length 等 pydantic 约束）

---

## 二、功能细节规范

### 2.1 页面结构

| 页面 | 路由 | 职责 |
|---|---|---|
| 对话问答 | `/`、`/chat/:sessionId` | 主流程（提问 → RAG 检索 → 流式回答），会话列表在左栏 |
| 知识库条目 | `/knowledge-items`、`/knowledge-items/:id`、`/knowledge-items/:id/reindex` | 文档上传/列表/重命名/删除/索引（RAG 输入侧） |
| 知识库 | `/knowledge-bases`、`/knowledge-bases/:kbId`、`/knowledge-bases/:kbId/import` | 知识库分组、解析/召回配置、检索测试、归档导入导出 |
| 模型中心 | `/models` | API Key、供应商与模型能力管理、用量 |
| 质量监控 | `/monitoring`、`/retrieval-logs` | 质量指标、反馈复核、检索日志与统计 |
| 用户管理 | `/admin-users` | 用户、角色与状态管理 |
| 设置 | 全局设置弹层 | 主题、语言、账号与修改密码 |

### 2.2 对话问答交互细节

1. **会话流**：左栏会话列表，主区消息流（chatStore + WebSocket 流式），输入框常驻
2. **生成中状态**：按钮变"停止"，WebSocket 流式展示（stream/thinking/result/error 事件）
3. **生成失败**：显示错误 + 重试按钮，不丢已输入内容
4. **继续生成**：调用 `/api/runs/complete`，同会话上下文续写已有回答
5. **编辑/分支/版本**：编辑历史消息 = 创建新分支（新 run，`parent_run_id` 指向被编辑消息所在 run）。
   分页按钮在兄弟版本间切换；切换后视图只显示选中 turn（用户消息 + 对应回答），
   该分支点之后的后续消息不显示但留存数据库。继续发送 = 新 run 挂在当前选中 run 下。
   RAG 上下文入口 = 当前选中 turn 的用户消息（沿 parent 链回溯注入上下文）。

### 2.3 知识库细节

1. 上传：文档（pdf/txt/md ≤20MB），用户级隔离（knowledge_items.user_id）
2. 索引：语义切块 → embedding → pgvector 存储（POST /api/knowledge-items/{knowledge_item_id}/index）
3. 列表：名称 + 类型 + 大小 + 索引状态（indexed）
4. 删除：确认弹窗；同步清理存储文件

### 2.4 设置页细节

1. API Key 管理：LLM / 嵌入 / 重排 / 语音模型按供应商展示，支持连通性测试与模型拉取
2. 模型选择：按 5 类模型能力分组
3. 账号：资料、修改密码、验证码与登出

### 2.5 密钥能力体系（统一分类）

- `user_api_keys.model_types`：JSONB map，记录每个模型的能力类型。
- 模型能力仅包含 LLM / 嵌入 / 重排序 / 语音转文字 / 文字转语音 5 类可配置用途。
- 自定义供应商统一以 `provider="custom"` 表示，不按能力拆分为 `custom_*` 分组。
- 分组标签 zh-CN：LLM / 嵌入(Embedding) / 重排序(Rerank) / 语音转文字 / 文字转语音。
- 分类规则唯一真源：backend `domain/capabilities.py`（5 类）；`routers/providers.py` 的供应商能力值在导入时校验，前端不维护独立 capability 词表。
- `/api/models` 返回 `ModelInfo.type`（5 类模型能力，未知默认 llm），前端模型 tab 按 type 分组。
- 模型类型真源化：拉取模型时按供应商 `sub_type` 分类（SiliconFlow chat/embedding/reranker/speech-to-text，映射 5 类模型能力），存入 `user_api_keys.model_types`（JSONB map，可空）；`/api/models` 优先读存储类型，名称启发式仅兜底；添加/编辑 key 表单支持手动改每模型类型。

---

## 三、技术规范

### 3.1 后端目录

```
backend/src/
├── auth/            # 认证、JWT、密码策略、RBAC 中间件
├── broker/          # Redis 事件发布/订阅
├── core/            # 配置、应用装配、错误码、限流、审计、基础设施
├── domain/          # 能力分类、模型类型、SSRF 校验等域规则
├── extract/         # 文档抽取器注册与适配
├── kb_package/      # 知识库归档包格式、导出、导入与预检
├── observability/   # 日志、指标、审计与诊断事件
├── orm/             # SQLAlchemy 模型（用户/密钥/会话/chat_runs/消息/记忆/
│                    #   知识库/条目/分块/附件/反馈/监控）
├── rag/             # RAG 管线：解析、切块、上下文、嵌入、重排、存储与检索
├── repository/      # 各业务模块的数据访问层
├── routers/         # auth/sessions/runs/run_continue/events/attachments/audio/
│                    #   models/keys/providers/knowledge_items/knowledge_bases/
│                    #   knowledge_transfer/query/rag_test/feedback/
│                    #   feedback_review/monitoring/retrieval_logs/admin_users
├── services/        # run/session/email/health_score/audio 等业务服务
├── streaming/       # chat_completion/emitter/llm_stream/request_builder/splitters
├── tasks/           # chat_pipeline/index_knowledge_item/complete_pipeline/
│                    #   health_snapshot/reindex_sweep/purge_orphan_vectors
└── uploads/         # 运行时知识库条目与附件存储
```

### 3.2 RAG 管线设计

```
上传文档（POST /api/knowledge-items）
  ├─ 校验类型/大小（pdf/txt/md ≤20MB）
  ├─ 存储文件（uploads/knowledge_items/）
  ├─ 解析与语义切块（rag_chunking.semantic_chunk）
  ├─ embedding（用户配置的嵌入模型，halfvec(4000)）
  ├─ pgvector 存储（rag_store.PgVectorStore，HNSW）
  └─ knowledge_items.indexed = true

问答（runs + streaming）
  ├─ 用户提问 → 创建 run
  ├─ rag_pipeline.retrieve_context 向量检索相关片段
  ├─ 上下文注入 → LLM 流式调用 → WebSocket 推送
  └─ 结果持久化（chat_messages）
```

### 3.3 API 设计（核心端点）

| 方法 | 路径 | 说明 |
|---|---|---|
| POST | `/api/attachments` | 会话级附件上传 |
| GET/POST/PUT/DELETE | `/api/knowledge-items` | 知识库文档 CRUD |
| POST | `/api/knowledge-items/{knowledge_item_id}/index` | 建 RAG 索引 |
| GET/POST/PUT/DELETE | `/api/knowledge-bases` | 知识库分组与召回配置 |
| GET/POST | `/api/runs`、`/api/sessions` | 运行/会话 |
| POST | `/api/runs/complete` | 继续生成 |
| GET/POST/PUT/DELETE | `/api/knowledge-exports`、`/api/knowledge-imports` | 归档导出与导入任务 |

> 编辑/分支不新增端点：parent_run_id 透出（已存在于 sessions detail）。

### 3.4 数据表

| 表 | 说明 |
|---|---|
| `knowledge_items` | id, user_id, name, knowledge_item_type(document), size_bytes, storage_path, usage_count, indexed, created_at, updated_at — 用户级知识库文档 |
| `chat_runs` | 通用 run（question/answer/status/parent_run_id），parent_run_id 为树指针：编辑分支与续聊统一为树节点，视图 = 根→选中节点路径 |
| 其余 | 认证、密钥、会话、消息、记忆、附件、知识库、分块、反馈与监控日志表 |

### 3.5 前端目录

```
frontend/src/
├── components/
│   ├── admin/           # 用户管理
│   ├── auth/            # 登录/注册/找回密码
│   ├── chat/            # 对话页面（ChatView/HomeScreen/MessagesPanel）
│   ├── input/           # 输入工具栏/模型选择/附件
│   ├── knowledge-base/  # 知识库分组、召回配置、检索测试
│   ├── knowledge-items/ # 知识库条目、分块、导入向导
│   ├── monitoring/      # 质量监控
│   ├── retrieval-logs/  # 检索日志
│   ├── settings/        # 设置弹层与模型中心
│   └── shared/          # 通用组件与列表/弹窗基元
├── api/client/          # 各领域 API 客户端，data/ 提供统一门面
├── i18n/                # common 与按领域拆分的命名空间
└── stores/              # chat / streaming 等状态
```

---

## 四、工程规范

### 4.1 测试

- **分层**：unit（快，无外部依赖）/ integration（需 DB+Redis）/ e2e（需完整栈）
- **marker 体系**：pytest markers（unit/integration/slow/flaky/regression/requirement）
- **覆盖率门槛**：核心路径 ≥80%（RAG 管线、auth、keys 必须覆盖）
- **TDD**：新功能先写测试（红灯）→ 实现（绿灯）→ 重构
- 前端 vitest + Testing Library；关键交互组件必须有测试

### 4.2 CI/CD

- GitHub Actions：changes 检测 → frontend-lint/typecheck → backend-lint/mypy → backend-test（pytest-split）→ build
- 门槛：ruff 0 error、mypy strict 0 error、tsc 0 error、pytest 全绿、覆盖率不下降
- 主分支 main/develop 保护 + PR 必须过 CI

### 4.3 Git 规范

- 分支：`feature/<名称>` / `fix/<名称>`，合入 develop 后再进 main
- 提交信息：`<type>: <简述>`（feat/fix/refactor/chore/docs），中英皆可但全库一致
- 提交粒度：一个逻辑变更一个提交，测试与实现同提交
- 禁止直接提交 main

### 4.4 文档规范

- README：架构图 + 快速开始 + 目录说明
- backend/tests/eval/corpus/SPEC.md（本文件）：规范总纲，变更必须同步更新
- API 变更必须同步更新本规范 3.3 节

### 4.5 边界与命名

1. 核心模块：auth/keys/sessions/runs/streaming/attachments/knowledge_items/knowledge_bases/rag + 基础设施（core/broker/observability）
2. LLM 流式补全由 `streaming/chat_completion.py` 直接实现，直接流式补全
3. 移除或重命名模块时必须同步清理路由注册、import、测试与文档引用
4. 知识库统一使用 `knowledge_items` 语义

---

## 五、验收标准（Definition of Done）

- [ ] 后端启动无 import 错误，路由正常注册，health 检查通过
- [ ] 前端 tsc/eslint 零错误，登录 → 对话问答可走通
- [ ] 知识库：文档上传 → 索引 → 列表/删除可用
- [ ] 问答：提问 → RAG 检索 → 流式回答全链路可用
- [ ] 单元/集成测试覆盖核心路径，CI 全绿
- [ ] README + 本规范文档与实际代码一致