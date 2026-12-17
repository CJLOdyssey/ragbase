# RagBase

A knowledge base Q&A platform powered by Retrieval-Augmented Generation (RAG). Upload private documents, build semantic indexes, and get precise answers with source citations.

[中文](README.md)

## Features

- **RAG Pipeline** — Contextual Retrieval, Query Decomposition, HyDE, hybrid search (vector + pg_trgm lexical + RRF fusion)
- **Knowledge Base** — Document upload, URL import with SSRF protection, semantic chunking, vector indexing, chunk governance (add/edit/delete/toggle), QA batch import
- **Chat Workbench** — Streaming conversations, session management, thinking chain display, attachment preview, version branching
- **Monitoring Dashboard** — ECharts charts, health scoring, retrieval latency distribution, feedback review
- **Prompt Management** — Version history, enable/disable, chat persona binding
- **Retrieval Logs** — Full-chain retrieval tracking, latency analysis, top query statistics
- **Security** — RBAC, JWT auth, API Key Vault, SSRF protection, rate limiting

## Tech Stack

| Layer | Technology |
|---|---|
| Backend | Python 3.12, FastAPI, SQLAlchemy (async), Celery, Redis |
| Database | PostgreSQL + pgvector (HNSW) |
| Frontend | React 18, Vite 6, TypeScript, Ant Design 6, Tailwind CSS 4 |
| Charts | ECharts 6 |
| Embedding | SiliconFlow BAAI/bge-m3 + bge-reranker-v2-m3 |
| i18n | i18next (zh-CN / en-US) |
| Quality | ruff, mypy strict, pytest, vitest, ESLint |

## Quick Start

### Docker (recommended, works on Windows / macOS / Linux)

```bash
git clone https://github.com/CJLOdyssey/ragbase.git
cd ragbase
# First time: prepare .env (defaults are fine; only the required passwords must be filled in)
cp .env.example .env
# Edit .env: set POSTGRES_PASSWORD / REDIS_PASSWORD (required, otherwise compose refuses to start)
docker compose --env-file .env -f docker/compose.base.yml -f docker/compose.local.yml up -d
```

Open http://localhost:5173

Starts everything in one command: PostgreSQL(pgvector) + Redis + backend API (runs `alembic upgrade head` automatically) + Celery worker + frontend nginx. First image build takes a few minutes; later starts take seconds.

### Development

```bash
# Dependencies (PostgreSQL + Redis, all platforms)
docker compose --env-file .env -f docker/compose.base.yml -f docker/compose.local.yml up -d postgres redis

# Backend (Linux / macOS / Git Bash)
make dev-backend

# Frontend
cd frontend && npm install && npm run dev
```

Open http://localhost:5174

> **First login / registration**
>
> - Default seeded admin: `admin@example.com` / `admin123` (development default only; production must set `SEED_ADMIN_PASSWORD`).
> - Registering a new account requires an email verification code. With the default `EMAIL_BACKEND=log` no email is actually sent - the code is printed to the backend logs:
>   - Docker: `docker compose --env-file .env -f docker/compose.base.yml -f docker/compose.local.yml logs -f backend`
>   - Dev mode: `make dev-backend-logs` (same as `tail -f /tmp/ragbase-backend.log`)
> - To send real emails, configure SMTP (Gmail / QQ / 163 / SendGrid, etc.) in `.env`; see the email section in [.env.example](.env.example).

## Testing

```bash
make test-backend        # Backend unit tests
make lint-backend        # Ruff lint
make typecheck-backend   # Mypy strict

cd frontend && npx vitest run   # Frontend tests
```

## Project Structure

```
backend/src/
├── auth/          Authentication (JWT, RBAC)
├── rag/           RAG pipeline (chunking, embedding, retrieval)
├── routers/       API routes
├── repository/    Data access layer
├── tasks/         Background tasks (Celery)
└── ...

frontend/src/
├── components/    UI (studio, knowledge-items, knowledge-base, monitoring, prompts)
├── api/client/    API client
├── stores/        State management
└── i18n/          Internationalization
```

## License

[MIT](LICENSE)
