# CLAUDE.md · RagBase

基于检索增强生成(RAG)的知识库问答平台(毕业设计项目)。

## 技术栈

| 层 | 技术 |
|---|---|
| 后端 | Python 3.12 · FastAPI · SQLAlchemy async · Celery · Redis |
| 数据库 | PostgreSQL + pgvector(HNSW) |
| 前端 | React 18 · Vite 6 · TypeScript · Ant Design 6 · Tailwind CSS 4 · ECharts 6 |
| 数据/状态 | React Query · Zustand · Axios;API 门面统一 `frontend/src/data/` |
| 质量门禁 | ruff · mypy strict · pytest · vitest · ESLint · Playwright |

向量模型 SiliconFlow BAAI/bge-m3 + bge-reranker-v2-m3;嵌入/LLM/重排经模型中心 API Key 接入多供应商。

## 目录结构

```
backend/src/  auth(认证/RBAC) · rag(切块/嵌入/检索/重排) · routers(API) · repository(数据访问)
              tasks(Celery) · graph(LangGraph) · streaming(SSE) · core(core.app:app 为 uvicorn 入口)
frontend/src/  components(页面) · ui(原子组件) · data(API 门面) · api/client · stores · i18n · styles
scripts/dev/   启动脚本 · docker/ · docs/ · Makefile · pyproject.toml(uv 管理)
```

## 核心业务逻辑

- RAG 管线:Contextual Retrieval / Query Decomposition / HyDE;混合检索 = 向量(HNSW)+ pg_trgm 词法 + RRF 融合;rerank 失败降级为向量原始排序。
- 模型中心(三 Tab:模型/API 密钥/用量):多供应商 Key 管理、连通测试、用量统计;密钥生命周期集中在「API 密钥」Tab,编辑弹窗只处理模型绑定。
- 知识库:库 → 条目 → 分块;上传/URL 导入、语义切块、向量索引、Chunk 治理;资源详情页三栏。
- 质量监控:SLO、健康分、空召回率、差评复核(根因分类 + 状态流转)。
- 权限:member / auditor / admin;auditor 可由 admin 在界面授予;用户管理 KPI 服务端全量聚合。
- 审计:治理链路 MUST 可追溯——写审计日志的代码注明「记录了什么、为什么」。

## 启动 / 打包

```bash
# Docker(推荐)
docker compose -f docker/compose.base.yml -f docker/compose.local.yml up -d   # 5173
# 开发模式
docker compose -f docker/compose.base.yml -f docker/compose.local.yml up -d postgres redis
make dev-backend && cd frontend && npm run dev   # 5174
# 打包
cd frontend && npm run build
```

## 安全红线

- MUST URL 导入逐跳校验(SSRF 防护):禁止解析到私有网段、重定向逃逸。
- NEVER API Key 明文落库/落日志/落页面;MUST Vault 加密存储,前端只展示掩码。
- MUST 关键治理动作(密钥增删改/启停、审计修改、索引重建)写审计日志并注明动作主体。

## 工程红线

- MUST 本机后端启动走 `scripts/dev/run_api.py`——裸 uvicorn 会卡 WMI 初始化;`RAGBASE_WMI_WORKAROUND=0` 可关闭。
- NEVER antd 基础控件直连(eslint no-restricted-imports 已锁);MUST 走 `@/ui/*` 原子入口。
- MUST 模型中心样式挂 `.mc7-root` 前缀——其 `*` 规则是全局 reset,无前缀样式会被吃掉。

## 注释红线

- MUST 注释用中文;术语/接口路径/模型名保留英文原文。
- NEVER 复述代码——diff 一眼看出的行为不写注释。
- MUST 注释与实现同步——改实现必过同文件注释,过期注释视为缺陷。
- NEVER 无负责人/无 issue/无移除条件的 TODO;TODO 格式见 commenting.md §TODO 格式。
- MUST 任何 lint/类型抑制(noqa / eslint-disable / @ts-ignore)写明理由并配测试。

## 规则层导航(paths 均项目根相对，与 frontmatter 一致)

| 文件 | paths | 管什么 |
|---|---|---|
| `.claude/rules/architecture.md` | `frontend/src/hooks/**`、`frontend/src/stores/**`、`frontend/src/contexts/**` | Hook 拆分、store action、prop drilling、并发防护 |
| `.claude/rules/routing.md` | `frontend/src/App.tsx`、`frontend/src/**/*[rR]outer*` | React Router 嵌套路由、useParams、声明式导航 |
| `.claude/rules/typescript.md` | `frontend/src/**/*.{ts,tsx}` | 类型文件纯净、satisfies、discriminated union、type guard、any 禁用 |
| `.claude/rules/style-system.md` | `frontend/src/**/*.{css,tsx}` | 样式分层、颜色 token、存量豁免清单(单一事实源) |
| `.claude/rules/commenting.md` | `backend/src/**/*.py`、`frontend/src/**/*.{ts,tsx}` | 注释细则、API 注释模板、正反例、TODO 格式(单一事实源) |
| `.claude/rules/api.md` | `backend/src/routers/**`、`frontend/src/data/**` | 契约七项、门面唯一取数口、ErrorCode 统一 |
| `.claude/rules/ui.md` | `frontend/src/components/**`、`frontend/src/ui/**`、`frontend/src/styles/**` | 共享布局复用、antd 入口、自造类名禁令 |
