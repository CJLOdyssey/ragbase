# RagBase 本地开发启动指南（Windows）

> 面向 AI Agent 与新同学：按顺序执行即可。所有命令已在 Windows 11 + PowerShell 5.1 下验证。
> 项目根目录：`c:\Users\odyssey\Desktop\毕业设计\ragbase`

## 0. 环境事实（先读这一节）

| 项 | 值 |
|---|---|
| 前端 | Vite + React，端口 **5174**，目录 `frontend/` |
| 后端 | FastAPI（`core.app:app`），端口 **8081**，目录 `backend/src/` |
| 数据库 | PostgreSQL **5433**，便携版 `D:\pg16`，数据目录 `D:\pg16\data` |
| 缓存/队列 | Redis **6380**，`D:\Redis\redis-server.exe` |
| Python | `ragbase\.venv\Scripts\python.exe`（3.12） |
| 登录账号 | `admin@example.com` / `admin123`（本地库） |
| 演示用户 | 密码统一 `Demo@12345` |
| 迁移配置 | 仓库根目录 `alembic.ini` |

**关键约束**

1. 后端必须监听 `0.0.0.0:8081`。Vite 代理目标是 `http://localhost:8081`，在 Windows 上 `localhost` 可能解析为 IPv6 `::1`，只绑 `127.0.0.1` 会导致登录 502。
2. 所有常驻服务必须用工具的后台方式启动（`run_in_background`）。用 `Start-Process` 起的子进程会随命令会话结束被回收。
3. `pg_ctl start -w` 在 Windows 上可能一直不返回，不要等它；以 5433 端口是否监听为准。

## 1. 启动顺序

### 1.1 PostgreSQL（5433）

```powershell
D:\pg16\pgsql\bin\pg_ctl.exe status -D D:\pg16\data
# 若未运行：
D:\pg16\pgsql\bin\pg_ctl.exe start -D D:\pg16\data -l D:\pg16\pg.log
Start-Sleep 3
Get-NetTCPConnection -State Listen | Where-Object LocalPort -eq 5433
```

看到 5433 监听即成功。若日志报锁文件残留，确认没有 postgres 进程后删除 `D:\pg16\data\postmaster.pid` 再启动。

### 1.2 Redis（6380，后台运行）

```powershell
D:\Redis\redis-server.exe D:\Redis\redis.windows.conf --port 6380
```

用 `run_in_background` 执行。不要用 `Start-Service Redis`（当前机器上会因权限被拒绝）。

### 1.3 数据库迁移

```powershell
cd "c:\Users\odyssey\Desktop\毕业设计\ragbase"
$env:PYTHONPATH="$PWD\backend\src"
.\.venv\Scripts\python.exe -m alembic upgrade head
```

### 1.4 演示数据（可选，幂等）

```powershell
cd "c:\Users\odyssey\Desktop\毕业设计\ragbase"
.\.venv\Scripts\python.exe backend\scripts\seed_demo_data.py
```

重复执行只刷新内容与时间，不会重复建主键。加 `--no-chunks` 可跳过演示分块。

### 1.5 后端（8081，后台运行）

```powershell
cd "c:\Users\odyssey\Desktop\毕业设计\ragbase\backend"
$env:PYTHONPATH="$PWD\src"
..\.venv\Scripts\python.exe -m uvicorn core.app:app --port 8081 --host 0.0.0.0 --loop asyncio --log-level info
```

启动成功的标志：日志出现 `Application startup complete` 和 `Uvicorn running on http://0.0.0.0:8081`。

### 1.6 前端（5174，后台运行）

```powershell
cd "c:\Users\odyssey\Desktop\毕业设计\ragbase\frontend"
npm run dev
```

首次启动或依赖预构建后需 **20–30 秒**，日志出现 `Local: http://localhost:5174/` 才算就绪。

## 2. 验收（必须做）

```powershell
# 后端健康检查，期望 200
(Invoke-WebRequest http://127.0.0.1:8081/api/health -TimeoutSec 10).StatusCode

# 经 Vite 代理登录，期望返回 user.username=admin
Invoke-RestMethod -Method Post -Uri http://localhost:5174/api/auth/login `
  -ContentType "application/json" `
  -Body '{"email":"admin@example.com","password":"admin123"}'
```

浏览器打开 <http://localhost:5174>。首页输入框下方应直接显示书本图标的知识库选择器（无需先建会话），勾选后再提问。

## 3. 停止

```powershell
# 停止后台任务：用 StopCommand 传入对应 command_id
# 停止数据库
D:\pg16\pgsql\bin\pg_ctl.exe stop -D D:\pg16\data -m fast
```

Redis 与前后端直接停止各自的后台命令即可。

## 4. 排障速查

| 现象 | 原因 | 处理 |
|---|---|---|
| 5174 打不开 | 前端仍在预构建依赖 | 再等 20–30 秒，看后台输出是否出现 `Local:` |
| 登录 502 / 接口 404 | 后端绑了 `127.0.0.1` | 改用 `--host 0.0.0.0` 重启后端 |
| 登录 401 | 本地库密码与文档不一致 | 用 `admin123`；仍失败则重跑种子脚本并检查 admin 是否被改密 |
| 迁移报连接失败 | PG 未启动或端口不对 | 确认 5433 监听；核对 `backend/.env` 的 `DATABASE_URL` |
| `pg_ctl` 命令卡住 | Windows 下 `-w` 等待不可靠 | Ctrl+C 后用端口判断是否已启动 |
| Redis 启动拒绝访问 | 服务方式权限不足 | 直接运行 `redis-server.exe`，不要用 `Start-Service` |
| 端口被占用 | 旧进程残留 | `Get-NetTCPConnection -State Listen \| ? LocalPort -in 5174,8081,5433,6380` 后按 PID 结束 |

## 5. 新机器首次安装（仅一次）

```powershell
cd "c:\Users\odyssey\Desktop\毕业设计\ragbase"

# Python 依赖（使用仓库根部 .venv）
python -m venv .venv
.\.venv\Scripts\python.exe -m pip install -e backend

# 前端依赖
cd frontend
npm ci
```

另外需要：

1. 复制 `backend\.env.example` 为 `backend\.env`，填写 `DATABASE_URL`、`KEY_VAULT_SECRET`、`JWT_SECRET` 等；缺失密钥会导致 API Key 解密失败。
2. 准备 PostgreSQL 16 与 pgvector 扩展，建库后执行：

```sql
CREATE EXTENSION IF NOT EXISTS vector;
CREATE EXTENSION IF NOT EXISTS pg_trgm;
```

3. 按 1.3 执行迁移。

## 6. 给 Agent 的最短执行清单

1. 起 PG（5433 有监听即可）→ 2. 后台起 Redis 6380 → 3. `alembic upgrade head` → 4. 可选跑种子脚本 → 5. 后台起后端 `0.0.0.0:8081` → 6. 后台起前端 → 7. 等 30 秒 → 8. 用第 2 节的健康检查与登录验收 → 9. 报告 <http://localhost:5174> 与 admin 账号。

不要执行 `git` 写操作、不要改 `.env`、不要提交任何密钥。
