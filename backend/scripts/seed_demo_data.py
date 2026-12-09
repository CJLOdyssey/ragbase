"""RagBase 演示测试数据播种脚本。

目标：一次性写入覆盖全部功能模块的可演示数据——用户与角色、知识库、知识条目（含真实文件）、
提示词与版本、会话/轮次/消息、检索日志、反馈与差评复核、健康分快照、影子检索、
API 密钥与用量、审计日志、会话附件，以及可选的演示分块（让问答页能返回引用）。

特性：
  * 幂等：所有行使用 uuid5 确定性主键，重复执行只更新时间戳与内容，不会翻倍。
  * 真实文件：知识条目文件实际写入 backend/uploads/knowledge_items/，下载/预览/大小列均可验证。
  * 时间相对：所有时间都相对“执行时刻”生成，随时运行都能看到“今日/近 7 天”曲线。
  * 可自检：--dsn sqlite+aiosqlite:///x.db --create-tables 可在 SQLite 上做完整干跑
    （pgvector 分块自动跳过）。

用法（在 backend 目录下）：
    python scripts/seed_demo_data.py
    python scripts/seed_demo_data.py --no-chunks
    python scripts/seed_demo_data.py --dsn postgresql+asyncpg://...

默认管理员：admin / admin@example.com / admin123（已存在则不改密码）。
"""

from __future__ import annotations

import argparse
import asyncio
import base64
import hashlib
import json
import os
import random
import re
import sys
import zipfile
from datetime import UTC, datetime, timedelta
from pathlib import Path
from uuid import NAMESPACE_URL, uuid5

BACKEND_DIR = Path(__file__).resolve().parents[1]
SRC_DIR = BACKEND_DIR / "src"
sys.path.insert(0, str(SRC_DIR))

try:  # .env 与运行时同源，保证 KEY_VAULT_SECRET / DATABASE_URL 一致
    from dotenv import load_dotenv

    load_dotenv(BACKEND_DIR / ".env")
except Exception:  # pragma: no cover
    pass

import bcrypt  # noqa: E402
from orm import (  # noqa: E402
    KnowledgeItemDB,
    AttachmentDB,
    AuditLogDB,
    ChatMessage,
    FeedbackLog,
    FeedbackReviewDB,
    HealthScoreSnapshotDB,
    KeyUsageLog,
    KnowledgeBaseDB,
    MemoryEntry,
    ProjectRun,
    PromptDB,
    RetrievalLogDB,
    RoleDB,
    SessionDB,
    ShadowRetrievalLogDB,
    UserApiKey,
    UserDB,
    UserRoleDB,
    VersionDB,
)
from sqlalchemy import func, select, text  # noqa: E402
from sqlalchemy.ext.asyncio import async_sessionmaker, create_async_engine  # noqa: E402

NAMESPACE = uuid5(NAMESPACE_URL, "ragbase-demo-data")
KNOWLEDGE_ITEM_DIR = Path(os.environ.get("UPLOAD_DIR", str(BACKEND_DIR / "uploads"))) / "knowledge_items"
NOW = datetime.now(UTC).replace(second=0, microsecond=0)
DEMO_PASSWORD = "Demo@12345"
EMBED_MODEL = os.environ.get("DEMO_EMBED_MODEL", "BAAI/bge-m3")
LLM_MODEL = "Qwen/Qwen2.5-72B-Instruct"
RERANK_MODEL = "BAAI/bge-reranker-v2-m3"


def did(kind: str, key: str | int) -> str:
    return str(uuid5(NAMESPACE, f"{kind}:{key}"))


def ago(days: float = 0, hours: float = 0, minutes: float = 0) -> datetime:
    return NOW - timedelta(days=days, hours=hours, minutes=minutes)


def hash_password(raw: str) -> str:
    return bcrypt.hashpw(raw.encode(), bcrypt.gensalt()).decode()


# --------------------------------------------------------------------------------------
# 文件内容生成
# --------------------------------------------------------------------------------------
def _pdf_bytes(title: str, paragraphs: list[str]) -> bytes:
    """生成一份可被浏览器/PDF 阅读器打开的单页 PDF（ASCII 正文）。"""
    lines = [title, ""]
    for p in paragraphs:
        words, line = p.split(), ""
        for w in words:
            if len(line) + len(w) + 1 > 92:
                lines.append(line)
                line = w
            else:
                line = f"{line} {w}".strip()
        if line:
            lines.append(line)
        lines.append("")
    lines = lines[:52]
    content = ["BT", "/F1 11 Tf", "14 TL", "48 790 Td"]
    for line in lines:
        safe = line.replace("\\", r"\\").replace("(", r"\(").replace(")", r"\)")
        content.append(f"({safe}) Tj T*")
    content.append("ET")
    stream = "\n".join(content).encode("latin-1", "replace")
    objs = [
        b"<< /Type /Catalog /Pages 2 0 R >>",
        b"<< /Type /Pages /Kids [3 0 R] /Count 1 >>",
        b"<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] "
        b"/Resources << /Font << /F1 5 0 R >> >> /Contents 4 0 R >>",
        b"<< /Length " + str(len(stream)).encode() + b" >>\nstream\n" + stream + b"\nendstream",
        b"<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>",
    ]
    out = bytearray(b"%PDF-1.4\n")
    offsets = [0]
    for i, body in enumerate(objs, start=1):
        offsets.append(len(out))
        out += f"{i} 0 obj\n".encode() + body + b"\nendobj\n"
    xref = len(out)
    out += f"xref\n0 {len(objs) + 1}\n0000000000 65535 f \n".encode()
    for off in offsets[1:]:
        out += f"{off:010d} 00000 n \n".encode()
    out += (
        f"trailer\n<< /Size {len(objs) + 1} /Root 1 0 R >>\nstartxref\n{xref}\n%%EOF\n".encode()
    )
    return bytes(out)


def _docx_bytes(paragraphs: list[str]) -> bytes:
    """生成最小可用的 .docx（Word/python-docx 均可打开）。"""
    import io

    body = "".join(
        f'<w:p><w:r><w:t xml:space="preserve">'
        f'{p.replace("&", "&amp;").replace("<", "&lt;").replace(">", "&gt;")}'
        "</w:t></w:r></w:p>"
        for p in paragraphs
    )
    document = (
        '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
        '<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">'
        f"<w:body>{body}</w:body></w:document>"
    )
    content_types = (
        '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
        '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">'
        '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>'
        '<Default Extension="xml" ContentType="application/xml"/>'
        '<Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-'
        'officedocument.wordprocessingml.document.main+xml"/></Types>'
    )
    rels = (
        '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
        '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">'
        '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/'
        'relationships/officeDocument" Target="word/document.xml"/></Relationships>'
    )
    buf = io.BytesIO()
    with zipfile.ZipFile(buf, "w", zipfile.ZIP_DEFLATED) as z:
        z.writestr("[Content_Types].xml", content_types)
        z.writestr("_rels/.rels", rels)
        z.writestr("word/document.xml", document)
    return buf.getvalue()


def _png_bytes(title: str, subtitle: str, size=(1200, 700)) -> bytes:
    """优先用 Pillow 画一张示意图；不可用时回退到 1×1 占位 PNG。"""
    try:
        from PIL import Image, ImageDraw, ImageFont
    except Exception:
        return base64.b64decode(
            "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg=="
        )
    from io import BytesIO

    w, h = size
    img = Image.new("RGB", size, "#0F172A")
    d = ImageDraw.Draw(img)
    for i, color in enumerate(("#1E293B", "#243447", "#1B2A3C")):
        d.rounded_rectangle([60, 170 + i * 150, w - 60, 285 + i * 150], radius=16, fill=color)
        d.rectangle([60, 170 + i * 150, 68, 285 + i * 150], fill="#3B82F6")
    font_path = Path("C:/Windows/Fonts/msyh.ttc")
    try:
        f1 = ImageFont.truetype(str(font_path), 48)
        f2 = ImageFont.truetype(str(font_path), 24)
        f3 = ImageFont.truetype(str(font_path), 22)
    except Exception:
        f1 = f2 = f3 = ImageFont.load_default()
    d.text((60, 60), title, font=f1, fill="#F8FAFC")
    d.text((60, 126), subtitle, font=f2, fill="#94A3B8")
    for i, label in enumerate(("接入层  nginx / TLS", "服务层  FastAPI + Worker", "数据层  PostgreSQL + pgvector")):
        d.text((96, 205 + i * 150), label, font=f3, fill="#CBD5E1")
    buf = BytesIO()
    img.save(buf, format="PNG")
    return buf.getvalue()


def _jpg_bytes(title: str) -> bytes:
    png = _png_bytes(title, "RagBase · 界面示例", (1000, 620))
    try:
        from io import BytesIO

        from PIL import Image

        buf = BytesIO()
        Image.open(BytesIO(png)).convert("RGB").save(buf, format="JPEG", quality=86)
        return buf.getvalue()
    except Exception:
        return b"\xff\xd8\xff\xe0" + b"\x00" * 64 + b"\xff\xd9"


# --------------------------------------------------------------------------------------
# 基础内容池
# --------------------------------------------------------------------------------------
ARCH_PARAS = [
    "RagBase 采用前后端分离架构。前端为 React 18 + TypeScript + Vite，组件层基于 antd 与 Tailwind CSS；"
    "后端为 FastAPI + SQLAlchemy 2.0，数据库使用 PostgreSQL 16 并启用 pgvector 与 pg_trgm 扩展。",
    "检索链路为：用户问题 → 查询嵌入 → 混合检索（pgvector 余弦相似度 + pg_trgm 词法相似）→ RRF 融合 → "
    "可选交叉编码器重排序 → 上下文拼装 → 大模型生成 → 引用回填到回答。",
    "分块策略按段落与窗口长度切分，默认 chunk_size=800、overlap=120；开启上下文检索时，会为每个分块生成一句"
    "上下文摘要并前置，以减少跨段落的语义断裂。",
    "核心数据模型包括 knowledge_bases、knowledge_items、vector_chunks、sessions、project_runs、chat_messages、"
    "retrieval_logs、feedback_logs、health_score_snapshots 与 user_api_keys。",
    "部署使用 Docker Compose 编排 api、worker、beat、postgres、redis 与 nginx 六个服务；前端静态资源由 nginx "
    "托管，API 通过 /api 反向代理到 FastAPI。",
    "可观测性由三部分组成：检索日志用于取证与质量分析，健康分快照按小时聚合，影子检索用于对比不同 top_k 与"
    "重排序配置的效果差异。",
]

RAG_DESIGN_PARAS = [
    "This document describes the retrieval augmented generation (RAG) design of RagBase, including ingestion, "
    "chunking, hybrid retrieval, fusion and answer grounding.",
    "Retrieval runs two independent branches. The semantic branch uses pgvector with an HNSW index over 1024-dim "
    "embeddings; the lexical branch uses pg_trgm word similarity so that exact Chinese terms still hit.",
    "The two branches are fused with Reciprocal Rank Fusion (k = 60). Fusion is rank based, which makes it robust "
    "when the score scales of the two branches are not comparable.",
    "An optional cross encoder reranker reorders the top candidates. Reranking improves precision on long queries "
    "but adds roughly 120-300 ms of latency, so it is configurable per request.",
    "A minimum similarity threshold (default 0.45) drops low confidence chunks before they reach the prompt, "
    "preventing the model from grounding answers on irrelevant text.",
]

FRONTEND_PARAS = [
    "前端视觉规范以“深色优先、亮色可读”为原则，色彩通过 CSS 变量集中管理，禁止在组件内写死十六进制颜色。",
    "文字层级分四档：一级标题使用 text-primary，正文使用 text-secondary，辅助说明使用 text-muted，"
    "图标与分隔线使用 text-tertiary；亮色主题下正文对比度不得低于 4.5:1。",
    "列表页统一使用 PageHeader 结构：图标、标题、副标题、搜索与筛选、次操作、主按钮。三页（知识条目、知识库、"
    "提示词）必须同构，主按钮位置保持一致。",
    "空态必须包含一句原因说明与至少一个可执行入口，禁止只写“暂无数据”。图表在零数据时显示占位说明，"
    "不得绘制完整坐标轴。",
    "弹窗统一固定头尾、中部滚动，宽度在 480px 与 720px 两档之间选择；表单的分组标题与字段标签必须有字号差异。",
    "所有图标按钮必须同时提供 aria-label 与 hover tooltip；表格的批量操作与高频行内操作直接外露，其余收进更多菜单。",
]

OPERATION_PARAS = [
    "2025 年第四季度运营目标：月活跃用户由 1.2 万提升到 2 万；知识库周活率由 38% 提升到 55%；"
    "平均首答采纳率由 61% 提升到 75%。",
    "增长侧重点：面向高校与中小团队推出教育版套餐；在技术社区发布三篇 RAG 实践长文；与两家文档工具完成"
    "导入连接器的联合推广。",
    "留存侧重点：优化新用户引导，首次进入 5 分钟内完成“建库—上传—提问”闭环；针对 7 日未活跃用户推送"
    "知识库体检报告。",
    "商业化侧重点：按席位与调用量组合计费，企业版提供私有化部署；Q4 目标签约 12 家付费团队，ARR 达到 90 万。",
    "风险与依赖：嵌入模型调用成本占总成本 42%，需要在 11 月前完成本地重排序模型替换；内容合规审核需在上线前"
    "通过第三方检测。",
]

MARKET_PARAS = [
    "Market research shows that enterprise knowledge assistants are moving from single-turn QA to workflow embedded "
    "copilots, with procurement decisions driven by data residency and citation traceability.",
    "Among 46 interviewed teams, 71 percent rank citation accuracy above answer fluency; 58 percent require private "
    "deployment or a dedicated VPC.",
    "Pricing benchmark: seat based plans range from 12 to 35 USD per user per month, while usage based plans are "
    "typically 0.8 to 2.4 USD per thousand queries.",
    "The main adoption barrier is ingestion quality: scanned PDFs, legacy doc formats and permission mapping account "
    "for most pilot failures.",
    "Recommendation: position RagBase on verifiable citations, hybrid retrieval and audit ready logging rather than on "
    "model size or answer style.",
]

COMPETITOR_PARAS = [
    "竞品 A：以插件市场见长，支持 40 余种数据源，但检索链路为纯向量，中文短查询召回不稳定。",
    "竞品 B：主打私有化部署，交付周期 6 至 8 周，缺少细粒度的检索日志与反馈闭环。",
    "竞品 C：定价最低，按调用量计费，但引用定位只精确到文档级，无法定位到分块。",
    "结论：RagBase 的差异化应放在“可验证引用 + 混合检索 + 审计日志”三点，而不是追求数据源数量。",
]

INTERVIEW_PARAS = [
    "访谈对象：某制造企业知识管理负责人。核心诉求是把设备维修手册、工单记录与安全规范统一检索。",
    "痛点：维修手册多为扫描件，OCR 后段落错乱；工单记录字段不统一，按型号检索经常召回错误条目。",
    "期望：回答必须给出页码或工单编号；检索日志需要能按车间与班次筛选；希望支持离线部署。",
    "结论：优先补齐扫描件解析与结构化字段抽取，再考虑多模态问答。",
]

ONBOARD_PARAS = [
    "入职第一周：完成账号开通、开发环境搭建与代码仓库权限申请；阅读《RagBase 系统架构说明》与《代码评审规范》。",
    "入职第一个月：在导师带领下完成一个 P2 级需求的端到端交付，包括需求澄清、设计、编码、自测与上线。",
    "转正标准：独立完成两个 P1 级需求；提交的合并请求一次通过率不低于 70%；参与至少一次线上问题复盘。",
    "常用入口：需求池、发布看板、值班表、知识库目录；遇到权限问题联系 IT 服务台。",
]

LEAVE_PARAS = [
    "年假：入职满 1 年享 5 天，满 3 年享 10 天，满 5 年享 15 天。需在 OA 系统提前 3 个工作日提交，"
    "直属主管审批；连续休假超过 5 天需部门负责人二次审批。",
    "年假可顺延至次年 3 月 31 日，逾期未休视为放弃；因项目原因未能休假的，可申请按日工资折算补贴。",
    "病假：需提供二级以上医院证明。3 天以内由主管审批，超过 3 天需 HR 复核；当月累计超过 5 天按事假规则折算。",
    "事假：按小时申请，全年累计不超过 15 天；事假期间不计薪，不影响全勤奖之外的绩效评定。",
    "调休：加班需提前在系统登记，调休有效期为 6 个月；法定节假日加班按 3 倍工资或 1:1 调休结算。",
]

REVIEW_PARAS = [
    "合并请求必须满足：单一职责、变更行数不超过 400 行、附带自测说明与影响面分析。",
    "命名规范：Python 使用 snake_case，TypeScript 变量与函数使用 camelCase，组件使用 PascalCase；"
    "禁止使用无意义缩写。",
    "错误处理：禁止吞掉异常；外部调用必须设置超时与重试上限；用户可见的错误文案不得暴露堆栈或内部标识。",
    "测试要求：新增业务逻辑需补充单元测试，覆盖率不低于 70%；涉及检索链路的改动必须补充端到端用例。",
    "评审响应：评审人需在 4 小时内给出首轮意见；作者需在 24 小时内响应；连续两轮无进展时由技术负责人介入。",
]

FAQ_PARAS = [
    "如何上传文档？进入知识条目页，点击右上角“上传知识条目”，支持 PDF、Word、Markdown、TXT、CSV 与图片；单文件不超过 50MB。",
    "为什么检索不到内容？请确认知识条目已完成索引；扫描版 PDF 需要先做 OCR；知识库需在会话中被选中。",
    "如何更换嵌入模型？在设置—API 管理中配置具备 embedding 能力的密钥，然后到知识库设置中切换模型并重建索引。",
    "支持私有化部署吗？企业版支持 Docker Compose 与 Kubernetes 两种交付方式，数据不出内网。",
    "回答没有引用怎么办？请检查检索阈值是否过高，或在会话设置中降低最小相似度并开启重排序。",
]

REFUND_PARAS = [
    "退款申请在订单页提交，审核通过后原路退回。微信与支付宝渠道一般 1 至 3 个工作日到账，银行卡渠道为 3 至 7 个工作日。",
    "超过 7 天无理由退款期的订单，需提供发票冲红材料；已开具专用发票的订单需要先完成红冲再退款。",
    "企业版年付订单支持按未使用月份折算退款，已使用的首月与实施服务费不予退还。",
    "发票：电子普票在付款后 24 小时内开出；专用发票需提供开票信息与一般纳税人证明，3 个工作日内寄出。",
]

SLA_PARAS = [
    "Service Level Agreement: monthly availability target is 99.9 percent for the API and 99.5 percent for the "
    "web console.",
    "Incident response: P1 incidents are acknowledged within 15 minutes and updated every 30 minutes until resolved; "
    "P2 within 2 hours; P3 within one business day.",
    "Support channels: in-app chat, email and a dedicated enterprise group. Business hours are 09:00 to 21:00 "
    "China Standard Time, with 24x7 coverage for P1 incidents.",
    "Data retention: retrieval logs are kept for 180 days, audit logs for 365 days, and deleted knowledge items are purged "
    "within 30 days.",
]

DEPLOY_PARAS = [
    "部署前置条件：Docker 24 及以上、Docker Compose v2、可用端口 80/443/5433/6379。",
    "步骤一：复制 .env.example 为 .env，填写 DATABASE_URL、REDIS_URL、KEY_VAULT_SECRET 与 JWT 密钥。",
    "步骤二：执行 docker compose up -d postgres redis，等待健康检查通过；再执行 alembic upgrade head。",
    "步骤三：启动 api、worker、beat 与 nginx；前端构建产物放置在 frontend/dist，由 nginx 托管。",
    "回滚：保留上一版本镜像标签，使用 docker compose up -d --no-deps api 回退；数据库迁移需确认可向下兼容。",
    "监控：/healthz 用于存活探针，/readyz 用于就绪探针；关键指标包括检索 P90 延迟、空召回率与 5xx 比例。",
]

WHITEPAPER_PARAS = [
    "RagBase Whitepaper: a practical blueprint for citation grounded enterprise question answering.",
    "The system separates ingestion, retrieval and generation so that each stage can be evaluated independently and "
    "replaced without rewriting the product.",
    "Every answer carries chunk level references, and every retrieval call is logged with latency, hit count and "
    "sources, which makes offline evaluation and incident replay possible.",
    "Deployment options include a managed cloud, a dedicated VPC and a fully offline installation with local "
    "embedding and reranking models.",
]

# --------------------------------------------------------------------------------------
# 知识条目定义
# --------------------------------------------------------------------------------------
KNOWLEDGE_ITEM_SPECS = [
    dict(key="arch", name="RagBase 系统架构说明.md", fmt="md", mime="text/markdown", typ="document",
         kb="tech", tags=["架构", "后端"], usage=128, indexed=True, paras=ARCH_PARAS),
    dict(key="rag-design", name="检索增强生成设计文档.pdf", fmt="pdf", mime="application/pdf", typ="document",
         kb="tech", tags=["RAG", "检索"], usage=96, indexed=True, paras=RAG_DESIGN_PARAS,
         pdf_title="RAG Retrieval Design Document"),
    dict(key="frontend-spec", name="前端组件与视觉规范.docx", fmt="docx",
         mime="application/vnd.openxmlformats-officedocument.wordprocessingml.document", typ="document",
         kb="tech", tags=["前端", "规范"], usage=64, indexed=True, paras=FRONTEND_PARAS),
    dict(key="api-list", name="API 接口清单.csv", fmt="csv", mime="text/csv", typ="data",
         kb="tech", tags=["接口", "文档"], usage=52, indexed=True, rows=[
             ("GET", "/api/knowledge-bases", "知识库列表"),
             ("POST", "/api/knowledge-bases", "创建知识库"),
             ("GET", "/api/knowledge-items", "知识条目列表（支持 sort_by/order/分页）"),
             ("POST", "/api/knowledge-items/upload", "上传知识条目并触发索引"),
             ("GET", "/api/prompts", "提示词列表"),
             ("POST", "/api/prompts", "创建提示词并记录版本"),
             ("POST", "/api/chat", "发起问答（流式）"),
             ("GET", "/api/sessions", "会话列表"),
             ("GET", "/api/monitoring/summary", "监控总览"),
             ("GET", "/api/retrieval-logs", "检索记录（支持空召回筛选）"),
             ("POST", "/api/feedback", "提交回答反馈"),
             ("GET", "/api/feedback/reviews", "差评复核列表"),
             ("POST", "/api/keys", "新增 API 密钥"),
             ("GET", "/api/keys/usage/daily", "密钥用量趋势"),
             ("GET", "/api/admin/users", "用户列表"),
             ("PATCH", "/api/admin/users/{id}", "修改角色/状态"),
             ("GET", "/api/health/score", "健康分"),
             ("GET", "/api/audit-logs", "审计日志"),
         ]),
    dict(key="feedback-json", name="用户反馈分析.json", fmt="json", mime="application/json", typ="data",
         kb="tech", tags=["反馈", "分析"], usage=18, indexed=True, paras=[
             json.dumps({
                 "period": "2025-11",
                 "total_feedback": 36,
                 "good_ratio": 0.78,
                 "top_bad_causes": [
                     {"cause": "retrieval_miss", "count": 3},
                     {"cause": "wrong_answer", "count": 2},
                     {"cause": "bad_format", "count": 1},
                     {"cause": "other", "count": 1},
                 ],
                 "notes": "空召回集中在未入库主题；格式问题主要是表格被压平为段落。",
             }, ensure_ascii=False, indent=2),
         ]),
    dict(key="deploy", name="部署运维手册.txt", fmt="txt", mime="text/plain", typ="document",
         kb="tech", tags=["部署", "运维"], usage=41, indexed=True, paras=DEPLOY_PARAS),
    dict(key="arch-png", name="系统架构图.png", fmt="png", mime="image/png", typ="image",
         kb="tech", tags=["架构", "图示"], usage=23, indexed=False, paras=[],
         image_title="RagBase 系统架构"),
    dict(key="home-jpg", name="旧版首页截图.jpg", fmt="jpg", mime="image/jpeg", typ="image",
         kb="tech", tags=["界面", "历史"], usage=6, indexed=False, paras=[],
         image_title="旧版首页"),
    dict(key="ops-plan", name="2025 Q4 运营计划.md", fmt="md", mime="text/markdown", typ="document",
         kb="ops", tags=["运营", "目标"], usage=87, indexed=True, paras=OPERATION_PARAS),
    dict(key="budget", name="2025 年度预算表.csv", fmt="csv", mime="text/csv", typ="data",
         kb="ops", tags=["财务", "预算"], usage=33, indexed=True, rows=[
             ("科目", "Q1（万元）", "Q2（万元）", "Q3（万元）", "Q4（万元）"),
             ("人力成本", "182", "190", "205", "218"),
             ("模型调用", "46", "52", "61", "58"),
             ("市场推广", "30", "28", "42", "56"),
             ("云资源", "18", "19", "21", "22"),
             ("差旅与办公", "9", "11", "10", "12"),
         ]),
    dict(key="orders", name="2025 年度客户订单明细.csv", fmt="csv", mime="text/csv", typ="data",
         kb="ops", tags=["财务", "订单"], usage=21, indexed=True, rows=[]),
    dict(key="market", name="市场调研报告.pdf", fmt="pdf", mime="application/pdf", typ="document",
         kb="ops", tags=["市场", "调研"], usage=58, indexed=True, paras=MARKET_PARAS,
         pdf_title="Enterprise Knowledge Assistant Market Study"),
    dict(key="competitor", name="竞品分析记录.txt", fmt="txt", mime="text/plain", typ="document",
         kb="ops", tags=["竞品", "分析"], usage=12, indexed=False,
         index_error="解析失败：文件编码为 UTF-16LE，检测到无法识别的非法字节序列（行 42）",
         paras=COMPETITOR_PARAS),
    dict(key="interview", name="客户访谈纪要.md", fmt="md", mime="text/markdown", typ="document",
         kb="ops", tags=["客户", "访谈"], usage=29, indexed=True, paras=INTERVIEW_PARAS),
    dict(key="onboard", name="新人入职指南.md", fmt="md", mime="text/markdown", typ="document",
         kb="team", tags=["团队", "流程"], usage=74, indexed=True, paras=ONBOARD_PARAS),
    dict(key="leave", name="请假与考勤制度.txt", fmt="txt", mime="text/plain", typ="document",
         kb="team", tags=["人事", "制度"], usage=112, indexed=True, paras=LEAVE_PARAS),
    dict(key="review", name="代码评审规范.md", fmt="md", mime="text/markdown", typ="document",
         kb="team", tags=["研发", "规范"], usage=76, indexed=True, paras=REVIEW_PARAS),
    dict(key="faq", name="常见问题汇总.md", fmt="md", mime="text/markdown", typ="document",
         kb="support", tags=["客服", "FAQ"], usage=95, indexed=True, paras=FAQ_PARAS),
    dict(key="refund", name="退款与发票说明.txt", fmt="txt", mime="text/plain", typ="document",
         kb="support", tags=["客服", "财务"], usage=47, indexed=True, paras=REFUND_PARAS),
    dict(key="sla", name="服务等级协议.pdf", fmt="pdf", mime="application/pdf", typ="document",
         kb="support", tags=["合同", "SLA"], usage=3, indexed=False, paras=SLA_PARAS,
         pdf_title="Service Level Agreement"),
    dict(key="draft", name="未命名草稿.txt", fmt="txt", mime="text/plain", typ="document",
         kb=None, tags=[], usage=0, indexed=False,
         paras=["这是一份尚未整理、也未关联知识库的临时草稿，用于验证“未关联知识库”状态。"]),
    dict(key="whitepaper", name="产品白皮书（外部链接）.pdf", fmt="pdf", mime="application/pdf", typ="document",
         kb=None, source="url", source_ref="https://example.com/ragbase-whitepaper.pdf",
         tags=["市场", "白皮书"], usage=1, indexed=False, paras=WHITEPAPER_PARAS,
         pdf_title="RagBase Whitepaper"),
]

KB_SPECS = [
    dict(key="tech", name="产品技术文档", desc="系统架构、检索设计、前端规范与接口说明，面向研发与交付团队。",
         chunk=800, overlap=120, contextual=True, created_days=120),
    dict(key="ops", name="业务运营资料", desc="季度目标、预算、市场调研与客户访谈，支撑运营与商业决策。",
         chunk=1000, overlap=200, contextual=False, created_days=90),
    dict(key="team", name="团队协作文档", desc="入职、考勤、评审等团队制度与流程文件。",
         chunk=600, overlap=100, contextual=True, created_days=60),
    dict(key="support", name="客户支持 FAQ", desc="常见问题、退款与发票、服务等级协议。",
         chunk=800, overlap=120, contextual=False, created_days=45),
    dict(key="empty", name="新知识库（待整理）", desc="已创建但尚未上传任何知识条目，用于验证空态。",
         chunk=800, overlap=120, contextual=True, created_days=2),
]

PROMPT_SPECS = [
    dict(key="sys-main", name="知识库问答主提示词", category="system", status="enabled", version="v1.3.0",
         desc="带引用约束的主问答提示词，要求只依据检索到的分块作答。",
         content="你是 RagBase 的知识库问答助手。\n规则：\n1. 只依据【上下文】回答，不得编造；\n"
                 "2. 每个结论后用 [n] 标注引用来源；\n3. 上下文不足时直接说明缺少哪些信息；\n"
                 "4. 回答使用简体中文，先给结论再给依据。\n\n【上下文】\n{{context}}\n\n【问题】\n{{question}}",
         model=LLM_MODEL),
    dict(key="sys-strict", name="严格引用模式", category="system", status="enabled", version="v1.2.0",
         desc="面向合同与制度类问题的零容忍模式。",
         content="仅可引用编号为 [1]-[5] 的分块；当引用缺失或冲突时，输出“依据不足，无法回答”，"
                 "并列出缺失的文档类型。\n\n【上下文】\n{{context}}\n\n【问题】\n{{question}}",
         model=LLM_MODEL),
    dict(key="summarize", name="长文摘要生成", category="user", status="enabled", version="v1.0.0",
         desc="将检索到的多段内容压缩为结构化摘要。",
         content="请把下列内容总结为 5 条要点，每条不超过 40 字，保留数字与专有名词：\n{{context}}",
         model=LLM_MODEL),
    dict(key="keywords", name="关键词抽取", category="user", status="draft", version="v1.0.0",
         desc="从问题中抽取检索关键词，草稿状态，供对比测试。",
         content="从下面的问题中抽取 3-6 个检索关键词，用顿号分隔，不要解释：\n{{question}}",
         model=None),
    dict(key="rewrite", name="多轮问题改写", category="meta", status="enabled", version="v2.0.0",
         desc="把带指代的多轮问题改写为独立问题。",
         content="结合对话历史，把用户最后一句话改写为不依赖上下文的完整问题。只输出改写后的句子。\n"
                 "历史：{{history}}\n问题：{{question}}",
         model=LLM_MODEL),
    dict(key="cs-reply", name="客服话术生成", category="user", status="draft", version="v1.0.0",
         desc="面向退款与发票场景的客服回复草稿。",
         content="以客服身份回复用户，语气专业克制，先给结论再给步骤，不得承诺未写明的时效：\n{{question}}",
         model=LLM_MODEL),
    dict(key="code-explain", name="代码解释", category="user", status="enabled", version="v1.1.0",
         desc="解释代码片段的意图与风险。",
         content="解释以下代码的作用、复杂度与潜在风险，并给出改进建议：\n```\n{{question}}\n```",
         model=LLM_MODEL),
    dict(key="meeting", name="会议纪要整理", category="user", status="enabled", version="v1.0.0",
         desc="把会议原文整理为决议、待办与风险。",
         content="把会议记录整理为三部分：结论、待办（负责人/截止时间）、风险。原文：\n{{question}}",
         model=LLM_MODEL),
    dict(key="risk", name="合规风险审查", category="meta", status="draft", version="v1.0.0",
         desc="审查回答中可能存在的合规风险，草稿状态。",
         content="检查以下回答是否包含绝对化承诺、未授权的价格信息或个人信息，逐条列出风险与改写建议：\n{{context}}",
         model=None),
    dict(key="long-template", name="多场景统一模板（长文本）", category="system", status="enabled", version="v1.0.0",
         desc="包含多种输出格式分支的长模板，用于验证编辑器滚动与长文本保存。",
         content=("你是企业知识助手，需要根据问题类型自动选择输出结构：\n"
                  "① 制度类问题：先给结论，再列条款编号与适用范围；\n"
                  "② 操作类问题：按步骤编号，标注前置条件与失败回滚；\n"
                  "③ 数据类问题：先给口径，再给数字，最后给时间范围；\n"
                  "④ 对比类问题：用表格呈现，列不超过 4 列；\n"
                  "⑤ 无依据时：明确说明缺失信息，不得猜测。\n\n"
                  "输出要求：简体中文；每个结论必须带 [n] 引用；数字保留原始单位；"
                  "涉及金额时标注币种；涉及日期时使用 YYYY-MM-DD 格式；"
                  "禁止输出内部变量名、堆栈或密钥；回答长度不超过 400 字。\n\n"
                  "【上下文】\n{{context}}\n\n【历史】\n{{history}}\n\n【问题】\n{{question}}\n\n"
                  "【补充约束】\n{{constraints}}"),
         model=LLM_MODEL),
]

SESSION_SPECS = [
    dict(key="leave", title="如何申请年假？", kb="team", pinned=True, days=0.08,
         turns=[
             ("公司年假怎么申请？需要提前几天？",
              "根据《请假与考勤制度》，年假申请分三步：① 在 OA 系统提交，提前 3 个工作日；"
              "② 直属主管审批；③ 连续休假超过 5 天需部门负责人二次审批。\n\n"
              "年假天数：入职满 1 年 5 天，满 3 年 10 天，满 5 年 15 天 [1][2]。",
              ["leave", "onboard"]),
             ("那病假呢？需要什么材料？",
              "病假需提供二级以上医院证明。3 天以内由主管审批，超过 3 天需 HR 复核；"
              "当月累计超过 5 天按事假规则折算 [1]。",
              ["leave"]),
             ("年假可以跨年吗？",
              "可以顺延至次年 3 月 31 日，逾期未休视为放弃；因项目原因未休的，可申请按日工资折算补贴 [1][2]。",
              ["leave", "onboard"]),
         ]),
    dict(key="retrieval", title="RagBase 的检索流程是怎样的？", kb="tech", pinned=False, days=1,
         turns=[
             ("RagBase 的检索流程是怎样的？",
              "检索链路共 5 步：\n1. 问题向量化；\n2. 混合检索，向量支路与词法支路并行；\n"
              "3. RRF 融合并取前 20 个候选；\n4. 可选重排序，保留前 5 个；\n5. 拼装上下文并生成回答，同时回填引用 [1][2]。",
              ["arch", "rag-design"]),
         ]),
    dict(key="ops", title="Q4 运营目标有哪些？", kb="ops", pinned=False, days=3,
         turns=[
             ("Q4 的运营目标是什么？",
              "Q4 三个核心目标：\n① 月活跃用户 1.2 万 → 2 万；\n② 知识库周活率 38% → 55%；\n"
              "③ 首答采纳率 61% → 75%；同时签约 12 家付费团队，ARR 达到 90 万 [1]。",
              ["ops-plan"]),
         ]),
    dict(key="refund", title="退款需要几个工作日？", kb="support", pinned=False, days=5,
         turns=[
             ("退款一般多久到账？",
              "审核通过后原路退回：微信与支付宝 1-3 个工作日，银行卡 3-7 个工作日。"
              "超过 7 天无理由期的订单需先完成发票冲红 [1][2]。",
              ["refund", "faq"]),
         ]),
    dict(key="embed", title="怎么配置自定义嵌入模型？", kb="tech", pinned=False, days=6,
         turns=[
             ("我想换成自己的嵌入模型，要怎么配置？",
              "可以在设置 → API 管理中新增具备 embedding 能力的密钥，填写 Base URL 与模型名；"
              "随后到知识库设置中切换嵌入模型并重建索引。",
              []),
         ]),
    dict(key="competitor", title="请总结这份竞品分析", kb="ops", pinned=False, days=8,
         turns=[
             ("帮我总结一下竞品分析记录的重点。",
              "这份资料目前没有完成索引（解析失败：文件编码为 UTF-16LE），我无法基于原文给出可靠结论。"
              "建议先重新上传为 UTF-8 编码后重建索引。",
              []),
         ]),
    dict(key="empty-session", title="新对话", kb=None, pinned=False, days=0.02, turns=[]),
    dict(key="long-title", title="关于系统架构、部署方式、运维流程以及后续演进方向的完整说明与讨论", kb="tech",
         pinned=False, days=12,
         turns=[
             ("把系统架构、部署方式和运维流程串起来讲一遍。",
              "架构上分为接入层（nginx）、服务层（FastAPI + Worker + Beat）与数据层（PostgreSQL + pgvector + Redis）；"
              "部署使用 Docker Compose，先起数据库与缓存并执行迁移，再起 api/worker/beat 与 nginx；"
              "运维侧依赖 /healthz 与 /readyz 探针、检索日志、健康分快照与告警规则 [1][2]。",
              ["arch", "deploy"]),
         ]),
]

QUERY_POOL = [
    "如何申请年假", "年假可以跨年吗", "病假需要什么材料", "报销流程是什么",
    "Q4 运营目标有哪些", "预算超支怎么处理", "退款需要几个工作日", "发票怎么开",
    "RagBase 的检索流程", "混合检索怎么融合", "重排序有什么作用", "最小相似度阈值设多少",
    "怎么配置嵌入模型", "知识库为空怎么办", "上传后检索不到内容", "支持私有化部署吗",
    "代码评审有什么要求", "新人入职第一周做什么", "服务可用性承诺是多少", "竞品分析结论",
    "如何导出检索记录", "为什么回答没有引用", "空召回率怎么降低", "健康分怎么计算",
]

BAD_REVIEWS = [
    ("retrieval_miss", "问题涉及的主题没有入库，需要补充上传《嵌入模型配置手册》。", "pending"),
    ("wrong_answer", "回答引用了未索引的竞品文档，属于越界作答，已要求补充资料后重答。", "resolved"),
    ("retrieval_miss", "用户问的是“病假工资”，命中的是“病假申请”，口径不一致。", "resolved"),
    ("bad_format", "引用编号与正文未对齐，回答中的表格被压平成段落。", "resolved"),
    ("other", "用户误触差评，实际回答正确。", "dismissed"),
    ("wrong_answer", "模型把“3 个工作日”写成“3 天”，已修正提示词中的时效约束。", "resolved"),
    ("retrieval_miss", "知识库切换后未重建索引，导致检索不到新分块。", "pending"),
    (None, "待复核：暂未判定根因。", "pending"),
]


# --------------------------------------------------------------------------------------
# 播种逻辑
# --------------------------------------------------------------------------------------
class Seeder:
    def __init__(self, session_factory, with_chunks: bool, engine):
        self.sf = session_factory
        self.with_chunks = with_chunks
        self.engine = engine
        self.stats: dict[str, int] = {}
        self.knowledge_item_ids: dict[str, str] = {}
        self.knowledge_item_names: dict[str, str] = {}
        self.knowledge_item_chunk_text: dict[str, str] = {}
        self.kb_ids: dict[str, str] = {}
        self.user_ids: dict[str, str] = {}
        self.session_ids: dict[str, str] = {}
        self.run_ids: dict[str, list[str]] = {}
        self.admin_id = ""

    async def _merge(self, session, obj):
        await session.merge(obj)

    # ---------------- 用户与角色 ----------------
    async def seed_users(self):
        async with self.sf() as s:
            roles: dict[str, str] = {}
            for name, perms in (("admin", {"all": True}), ("member", {"read": True}),
                                ("auditor", {"audit": True})):
                row = (await s.execute(select(RoleDB).where(RoleDB.name == name))).scalar_one_or_none()
                if row is None:
                    row = RoleDB(id=did("role", name), name=name, permissions=perms)
                    s.add(row)
                    await s.flush()
                roles[name] = row.id

            admin = (await s.execute(select(UserDB).where(UserDB.username == "admin"))).scalar_one_or_none()
            if admin is None:
                admin = UserDB(
                    id=did("user", "admin"), username="admin", email="admin@example.com",
                    password_hash=hash_password(os.environ.get("SEED_ADMIN_PASSWORD", "admin123")),
                    is_active=True, is_verified=True, created_at=ago(days=120),
                )
                s.add(admin)
                await s.flush()
            self.admin_id = admin.id
            admin_link = (await s.execute(select(UserRoleDB).where(
                UserRoleDB.user_id == admin.id, UserRoleDB.role_id == roles["admin"]))).scalar_one_or_none()
            if admin_link is None:
                s.add(UserRoleDB(id=did("user_role", "admin"), user_id=admin.id, role_id=roles["admin"]))

            demo_users = [
                ("审计员", "auditor@example.com", "auditor", True, True, 0, None, 100),
                ("张伟", "zhangwei@example.com", "member", True, True, 0, None, 45),
                ("李娜", "lina@example.com", "member", True, True, 0, None, 30),
                ("王强", "wangqiang@example.com", "member", False, True, 0, None, 60),
                ("陈静", "chenjing@example.com", "member", True, False, 0, None, 7),
                ("赵磊", "zhaolei@example.com", "member", True, True, 5, NOW + timedelta(minutes=25), 14),
                ("孙萌", "sunmeng@example.com", "member", True, True, 0, None, 3),
                ("刘洋", "liuyang@example.com", "member", True, True, 0, None, 1),
            ]
            for uname, email, role, active, verified, failed, locked, days in demo_users:
                uid = did("user", uname)
                await s.merge(UserDB(
                    id=uid, username=uname, email=email, password_hash=hash_password(DEMO_PASSWORD),
                    is_active=active, is_verified=verified, failed_login_attempts=failed,
                    locked_until=locked, created_at=ago(days=days), updated_at=ago(days=min(days, 1)),
                ))
                self.user_ids[email] = uid
                link = (await s.execute(select(UserRoleDB).where(
                    UserRoleDB.user_id == uid, UserRoleDB.role_id == roles[role]))).scalar_one_or_none()
                if link is None:
                    s.add(UserRoleDB(id=did("user_role", uname), user_id=uid, role_id=roles[role]))
            self.user_ids["admin@example.com"] = admin.id
            await s.commit()
            self.stats["用户"] = 1 + len(demo_users)

    # ---------------- API 密钥 ----------------
    async def seed_keys(self):
        try:
            from core.infra.key_vault import encrypt_api_key
        except Exception as exc:  # pragma: no cover
            print(f"  ! 跳过 API 密钥：{exc}")
            return
        specs = [
            dict(key="primary", label="SiliconFlow 主力密钥", provider="siliconflow",
                 caps=["llm", "embedding", "rerank"], models=[LLM_MODEL, EMBED_MODEL, RERANK_MODEL],
                 base_url="https://api.siliconflow.cn/v1", default=True, active=True, used_h=2,
                 types={LLM_MODEL: "llm", EMBED_MODEL: "embedding", RERANK_MODEL: "rerank"}),
            dict(key="openai-backup", label="OpenAI 备用密钥", provider="openai",
                 caps=["llm"], models=["gpt-4o-mini"], base_url="https://api.openai.com/v1",
                 default=False, active=True, used_h=30, types={"gpt-4o-mini": "llm"}),
            dict(key="rerank-local", label="本地重排序代理（已停用）", provider="custom",
                 caps=["rerank"], models=[RERANK_MODEL], base_url="http://127.0.0.1:8081/v1",
                 default=False, active=False, used_h=240, types={RERANK_MODEL: "rerank"}),
            dict(key="voice", label="语音合成与转写", provider="openai",
                 caps=["speech2text", "tts"], models=["whisper-1", "tts-1"], base_url=None,
                 default=False, active=True, used_h=None,
                 types={"whisper-1": "speech2text", "tts-1": "tts"}),
            dict(key="multi", label="审核 / 图像 / 工具能力组", provider="custom",
                 caps=["moderation", "image", "tool"], models=["omni-moderation-latest", "dall-e-3"],
                 base_url="https://api.example.com/v1", default=False, active=True, used_h=72,
                 types={"omni-moderation-latest": "moderation", "dall-e-3": "image"}),
        ]
        key_ids: dict[str, str] = {}
        async with self.sf() as s:
            for sp in specs:
                kid = did("key", sp["key"])
                key_ids[sp["key"]] = kid
                await s.merge(UserApiKey(
                    id=kid, user_id=self.admin_id, provider=sp["provider"],
                    capabilities=sp["caps"], model_types=sp["types"], label=sp["label"],
                    encrypted_key=encrypt_api_key(f"sk-demo-{sp['key']}-0000000000000000"),
                    base_url=sp["base_url"], models=",".join(sp["models"]),
                    is_active=sp["active"], is_default=sp["default"],
                    last_used_at=(ago(hours=sp["used_h"]) if sp["used_h"] is not None else None),
                    created_at=ago(days=60), updated_at=ago(days=1),
                ))
            await s.commit()
            self.stats["API 密钥"] = len(specs)

            # 用量日志：近 14 天，主力密钥占多数，含少量失败
            rnd = random.Random(20261201)
            n = 0
            for i in range(64):
                kid = key_ids["primary"] if i % 5 else key_ids["openai-backup"]
                model = LLM_MODEL if kid == key_ids["primary"] else "gpt-4o-mini"
                prompt_t = rnd.randint(600, 2600)
                comp_t = rnd.randint(120, 900)
                status = "error" if i in (17, 41) else "success"
                await s.merge(KeyUsageLog(
                    id=did("usage", i), key_id=kid, user_id=self.admin_id,
                    run_id=None, provider="siliconflow" if kid == key_ids["primary"] else "openai",
                    model=model, tokens_prompt=prompt_t, tokens_completion=comp_t,
                    tokens_total=prompt_t + comp_t,
                    cost_estimate_usd=round((prompt_t + comp_t) * 0.0000012, 6),
                    duration_ms=rnd.randint(420, 3200), status=status,
                    error_message="429 rate limit exceeded" if status == "error" else None,
                    created_at=ago(hours=i * 5.1 + 1),
                ))
                n += 1
            await s.commit()
            self.stats["密钥用量日志"] = n

    # ---------------- 知识库 ----------------
    async def seed_kbs(self):
        async with self.sf() as s:
            for sp in KB_SPECS:
                kid = did("kb", sp["key"])
                self.kb_ids[sp["key"]] = kid
                await s.merge(KnowledgeBaseDB(
                    id=kid, user_id=self.admin_id, name=sp["name"], description=sp["desc"],
                    embed_model=EMBED_MODEL,
                    parser_config={"chunk_size": sp["chunk"], "overlap": sp["overlap"],
                                   "contextual_retrieval": sp["contextual"]},
                    created_at=ago(days=sp["created_days"]), updated_at=ago(days=1),
                ))
            await s.commit()
            self.stats["知识库"] = len(KB_SPECS)

    # ---------------- 知识条目 ----------------
    def _knowledge_item_payload(self, sp) -> tuple[bytes, str]:
        fmt = sp["fmt"]
        if fmt in ("md", "txt"):
            body = "\n\n".join(sp["paras"])
            return body.encode("utf-8"), body
        if fmt == "csv":
            rows = sp.get("rows") or []
            if sp["key"] == "orders":
                rnd = random.Random(7)
                body = "客户编号,签约月份,席位,金额（元）,状态\n"
                for i in range(30000):
                    body += (f"C{100000 + i},2025-{rnd.randint(1, 12):02d},{rnd.randint(1, 60)},"
                             f"{rnd.randint(1200, 98000)},{rnd.choice(['已支付', '待支付', '已退款'])}\n")
                return body.encode("utf-8"), body
            text = "\n".join(",".join(map(str, r)) for r in rows)
            return text.encode("utf-8"), text
        if fmt == "json":
            body = "\n".join(sp["paras"])
            return body.encode("utf-8"), body
        if fmt == "pdf":
            return _pdf_bytes(sp.get("pdf_title", sp["name"]), sp["paras"]), "\n\n".join(sp["paras"])
        if fmt == "docx":
            return _docx_bytes(sp["paras"]), "\n\n".join(sp["paras"])
        if fmt == "png":
            return _png_bytes(sp.get("image_title", sp["name"]), "系统架构示意"), "\n".join(sp["paras"])
        if fmt == "jpg":
            return _jpg_bytes(sp.get("image_title", sp["name"])), "\n".join(sp["paras"])
        raise ValueError(fmt)

    async def seed_knowledge_items(self):
        KNOWLEDGE_ITEM_DIR.mkdir(parents=True, exist_ok=True)
        async with self.sf() as s:
            for i, sp in enumerate(KNOWLEDGE_ITEM_SPECS):
                aid = did("knowledge_item", sp["key"])
                self.knowledge_item_ids[sp["key"]] = aid
                self.knowledge_item_names[sp["key"]] = sp["name"]
                data, chunk_text = self._knowledge_item_payload(sp)
                self.knowledge_item_chunk_text[sp["key"]] = chunk_text
                path = KNOWLEDGE_ITEM_DIR / f"{aid}.{sp['fmt']}"
                path.write_bytes(data)
                await s.merge(KnowledgeItemDB(
                    id=aid, user_id=self.admin_id, name=sp["name"], knowledge_item_type=sp["typ"],
                    format=sp["fmt"], size_bytes=len(data), storage_path=str(path),
                    source=sp.get("source", "upload"), source_ref=sp.get("source_ref"),
                    knowledge_base_id=(self.kb_ids[sp["kb"]] if sp.get("kb") else None),
                    usage_count=sp["usage"], indexed=sp["indexed"],
                    index_error=sp.get("index_error"),
                    tags=sp.get("tags", []),
                    created_at=ago(days=max(1, 30 - i), hours=i % 20),
                    updated_at=ago(days=max(0, 12 - i // 2)),
                ))
            await s.commit()
            self.stats["知识条目"] = len(KNOWLEDGE_ITEM_SPECS)

    # ---------------- 提示词与版本 ----------------
    async def seed_prompts(self):
        async with self.sf() as s:
            for i, sp in enumerate(PROMPT_SPECS):
                pid = did("prompt", sp["key"])
                await s.merge(PromptDB(
                    id=pid, name=sp["name"], description=sp["desc"], category=sp["category"],
                    content=sp["content"], model=sp["model"], status=sp["status"],
                    version=sp["version"], owner_id=self.admin_id,
                    created_at=ago(days=40 - i), updated_at=ago(days=max(0, 6 - i // 3)),
                ))
                if sp["key"] in ("sys-main", "rewrite", "long-template"):
                    for v in (1, 2, 3):
                        await s.merge(VersionDB(
                            id=did("prompt_ver", f"{sp['key']}:{v}"),
                            resource_type="prompt", resource_id=pid, version_num=v,
                            snapshot={"name": sp["name"], "category": sp["category"],
                                      "status": "draft" if v < 3 else sp["status"],
                                      "content": sp["content"][: 400 * v]},
                            created_by=self.admin_id, created_at=ago(days=30 - v * 5),
                            updated_at=ago(days=30 - v * 5),
                        ))
            await s.commit()
            self.stats["提示词"] = len(PROMPT_SPECS)
            self.stats["提示词版本"] = 9

    # ---------------- 会话 / 轮次 / 消息 ----------------
    def _sources_json(self, keys: list[str], base: float = 0.82) -> str:
        out = []
        for i, k in enumerate(keys):
            if k not in self.knowledge_item_ids:
                continue
            text_src = self.knowledge_item_chunk_text.get(k, "")
            out.append({
                "knowledge_item_id": self.knowledge_item_ids[k],
                "knowledge_item_name": self.knowledge_item_names[k],
                "text": (text_src[:160] + "…") if len(text_src) > 160 else text_src,
                "similarity": round(max(0.35, base - i * 0.07), 4),
            })
        return json.dumps(out, ensure_ascii=False)

    async def seed_sessions(self):
        async with self.sf() as s:
            msg_count = 0
            for sp in SESSION_SPECS:
                sid = did("session", sp["key"])
                self.session_ids[sp["key"]] = sid
                created = ago(days=sp["days"])
                await s.merge(SessionDB(
                    id=sid, title=sp["title"], user_id=self.admin_id, kind="normal",
                    is_pinned=sp["pinned"],
                    knowledge_base_ids=([self.kb_ids[sp["kb"]]] if sp.get("kb") else []),
                    created_at=created, updated_at=created + timedelta(minutes=6 * max(1, len(sp["turns"]))),
                ))
                self.run_ids[sp["key"]] = []
                for ti, (question, answer, src_keys) in enumerate(sp["turns"], start=1):
                    rid = did("run", f"{sp['key']}:{ti}")
                    self.run_ids[sp["key"]].append(rid)
                    ts = created + timedelta(minutes=6 * ti)
                    await s.merge(ProjectRun(
                        id=rid, session_id=sid, requirement=question, status="converged",
                        approved=True, pm_document="", code="", review="",
                        created_at=ts, updated_at=ts + timedelta(seconds=42),
                    ))
                    await s.merge(ChatMessage(
                        id=did("msg", f"{sp['key']}:{ti}:u"), run_id=rid, role="user",
                        agent_name="我", content=question, round_number=ti,
                        created_at=ts,
                    ))
                    await s.merge(ChatMessage(
                        id=did("msg", f"{sp['key']}:{ti}:a"), run_id=rid, role="assistant",
                        agent_name="Agent", content=answer,
                        thinking=("先检索会话绑定的知识库，命中分块后按引用约束组织答案；"
                                  "若命中为空则说明缺失信息，不做推测。"),
                        sources=self._sources_json(src_keys),
                        versions=(json.dumps([answer[:120] + "（初稿）"], ensure_ascii=False)
                                  if (sp["key"], ti) in {("leave", 1), ("retrieval", 1)} else None),
                        round_number=ti, created_at=ts + timedelta(seconds=42),
                    ))
                    await s.merge(MemoryEntry(
                        id=did("memory", f"{sp['key']}:{ti}"), session_id=sid, run_id=rid,
                        agent_role="assistant", content_type="content",
                        summary=answer[:180].replace("\n", " "), details=answer,
                        created_at=ts + timedelta(seconds=45),
                    ))
                    msg_count += 2
            await s.commit()
            self.stats["会话"] = len(SESSION_SPECS)
            self.stats["会话消息"] = msg_count

    # ---------------- 检索日志 ----------------
    async def seed_retrieval_logs(self):
        rnd = random.Random(424242)
        knowledge_item_keys = [k for k in self.knowledge_item_ids if k in
                      ("arch", "rag-design", "frontend-spec", "api-list", "deploy", "ops-plan",
                       "budget", "orders", "market", "interview", "onboard", "leave", "review",
                       "faq", "refund")]
        session_list = list(self.session_ids.values())
        rows = []
        for i in range(140):
            q = QUERY_POOL[i % len(QUERY_POOL)]
            empty = (i % 6 == 0)
            slow = (i % 23 == 0)
            latency = rnd.randint(8200, 9800) if slow else rnd.randint(180, 920)
            hit = 0 if empty else rnd.randint(1, 4)
            srcs = [] if empty else [
                {"knowledge_item_id": self.knowledge_item_ids[k], "knowledge_item_name": self.knowledge_item_names[k],
                 "similarity": round(rnd.uniform(0.46, 0.93), 4),
                 "text": self.knowledge_item_chunk_text.get(k, "")[:120]}
                for k in rnd.sample(knowledge_item_keys, min(hit, 3))
            ]
            created = ago(hours=i * 2.4 + (i % 5) * 0.27)
            rows.append(RetrievalLogDB(
                id=did("retrieval", i), user_id=self.admin_id,
                session_id=(session_list[i % len(session_list)] if i % 3 else None),
                run_id=None, query=q, top_k=5, rerank=(i % 3 != 0),
                min_score=(0.45 if i % 4 else None), latency_ms=latency, hit_count=hit,
                sources=json.dumps(srcs, ensure_ascii=False), created_at=created,
            ))
        async with self.sf() as s:
            for r in rows:
                await s.merge(r)
            await s.commit()
            self.stats["检索日志"] = len(rows)
            self.stats["空召回日志"] = sum(1 for r in rows if r.hit_count == 0)
            self.stats["慢请求(>8s)"] = sum(1 for r in rows if r.latency_ms > 8000)

    # ---------------- 反馈与复核 ----------------
    async def seed_feedback(self):
        run_ids = [rid for key in ("leave", "retrieval", "ops", "refund", "embed", "competitor")
                   for rid in self.run_ids.get(key, [])]
        async with self.sf() as s:
            good = 28
            bad_specs = BAD_REVIEWS
            n = 0
            for i in range(good):
                rid = run_ids[i % len(run_ids)]
                await s.merge(FeedbackLog(
                    id=did("feedback", f"good:{i}"), run_id=rid, user_id=self.admin_id,
                    rating="good", query=QUERY_POOL[i % len(QUERY_POOL)],
                    answer="（用户在会话中确认该回答有帮助）", sources=None,
                    created_at=ago(hours=i * 9.2 + 2),
                ))
                n += 1
            for i, (cause, note, status) in enumerate(bad_specs):
                fid = did("feedback", f"bad:{i}")
                rid = run_ids[(i + 2) % len(run_ids)]
                await s.merge(FeedbackLog(
                    id=fid, run_id=rid, user_id=self.admin_id, rating="bad",
                    query=QUERY_POOL[(i * 3 + 1) % len(QUERY_POOL)],
                    answer="（模型给出的答案未能满足用户问题）", sources=None,
                    created_at=ago(hours=i * 21 + 5),
                ))
                await s.merge(FeedbackReviewDB(
                    id=did("review", i), feedback_id=fid, user_id=self.admin_id,
                    root_cause=cause, note=note, status=status,
                    created_at=ago(hours=i * 21 + 4),
                    updated_at=ago(hours=i * 21 + 1),
                ))
                n += 1
            await s.commit()
            self.stats["反馈"] = n
            self.stats["差评复核"] = len(bad_specs)

    # ---------------- 健康分快照 / 影子检索 ----------------
    async def seed_health_and_shadow(self):
        async with self.sf() as s:
            rows = 0
            for d in range(7):
                for h in (0, 4, 8, 12, 16, 20):
                    score = 88 - d + (h // 4) % 3 - (2 if d == 3 else 0)
                    score = max(72, min(95, score))
                    factors = json.dumps([
                        {"key": "retrieval", "score": max(60, score - 3), "weight": 0.3},
                        {"key": "latency", "score": max(55, score - 8), "weight": 0.3},
                        {"key": "satisfaction", "score": min(98, score + 4), "weight": 0.4},
                    ], ensure_ascii=False)
                    await s.merge(HealthScoreSnapshotDB(
                        id=did("health", f"{d}:{h}"), user_id=self.admin_id, score=score,
                        factors=factors, window_hours=24,
                        created_at=ago(days=d, hours=(NOW.hour - h) % 24),
                    ))
                    rows += 1
            variants = ["top_k=3,rerank=true", "top_k=8,rerank=false"]
            for i in range(14):
                q = QUERY_POOL[(i * 5) % len(QUERY_POOL)]
                await s.merge(ShadowRetrievalLogDB(
                    id=did("shadow", i), user_id=self.admin_id, session_id=None, query=q,
                    top_k=3 if i % 2 else 8, rerank=(i % 2 == 0),
                    min_score=0.45, latency_ms=random.Random(i).randint(260, 1800),
                    hit_count=(0 if i % 5 == 0 else random.Random(i + 1).randint(1, 4)),
                    sources=None, variant=variants[i % 2], created_at=ago(hours=i * 22 + 3),
                ))
            await s.commit()
            self.stats["健康分快照"] = rows
            self.stats["影子检索日志"] = 14

    # ---------------- 审计 / 附件 ----------------
    async def seed_audit_and_attachments(self):
        audits = [
            ("knowledge_base.create", "knowledge_base", "产品技术文档", "创建知识库并绑定嵌入模型"),
            ("knowledge_item.upload", "knowledge_item", "RagBase 系统架构说明.md", "上传知识条目并触发索引"),
            ("knowledge_item.upload", "knowledge_item", "2025 年度预算表.csv", "上传知识条目，大小 1MB+"),
            ("knowledge_item.reindex", "knowledge_item", "竞品分析记录.txt", "重建索引失败：编码无法识别"),
            ("prompt.create", "prompt", "知识库问答主提示词", "创建系统提示词"),
            ("prompt.update", "prompt", "知识库问答主提示词", "更新至 v1.3.0，新增引用约束"),
            ("key.create", "api_key", "SiliconFlow 主力密钥", "新增具备 llm/embedding/rerank 的密钥"),
            ("key.update", "api_key", "本地重排序代理（已停用）", "停用密钥"),
            ("user.role_change", "user", "审计员", "角色由 member 调整为 auditor"),
            ("user.disable", "user", "王强", "停用账号"),
            ("user.enable", "user", "王强", "恢复账号"),
            ("feedback.review", "feedback", "wrong_answer", "差评复核：标记为已解决"),
            ("monitoring.config", "settings", "告警规则", "更新空召回率阈值为 15%"),
            ("session.delete", "session", "旧的测试会话", "删除会话及其消息"),
            ("knowledge_item.delete", "knowledge_item", "过期的临时文件.txt", "删除知识条目并清理分块"),
            ("prompt.delete", "prompt", "临时提示词", "删除草稿提示词"),
            ("knowledge_base.update", "knowledge_base", "客户支持 FAQ", "更新分块参数"),
            ("key.delete", "api_key", "临时测试密钥", "删除已失效密钥"),
        ]
        async with self.sf() as s:
            for i, (action, etype, ename, detail) in enumerate(audits):
                await s.merge(AuditLogDB(
                    id=did("audit", i), action=action, entity_type=etype, entity_name=ename,
                    detail=detail, user_name="admin", client_ip="127.0.0.1",
                    user_agent="Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/131.0",
                    request_id=did("req", i), created_at=ago(hours=i * 11 + 1),
                ))
            await s.commit()
            self.stats["审计日志"] = len(audits)

            attach_dir = Path(os.environ.get("UPLOAD_DIR", str(BACKEND_DIR / "uploads")))
            attach_dir.mkdir(parents=True, exist_ok=True)
            specs = [
                ("需求补充说明.txt", "text/plain", "补充说明：问答需要支持按知识库范围过滤，并在回答中回填引用。"),
                ("参会名单.csv", "text/csv", "姓名,部门,角色\n张伟,研发,后端\n李娜,产品,需求\n王强,运营,增长"),
            ]
            sid = self.session_ids.get("leave")
            rid = (self.run_ids.get("leave") or [None])[0]
            for i, (fname, ctype, text_body) in enumerate(specs):
                aid = did("attach", i)
                path = attach_dir / f"seed_attach_{i}.txt"
                path.write_text(text_body, encoding="utf-8")
                await s.merge(AttachmentDB(
                    id=aid, session_id=sid, user_id=self.admin_id, run_id=rid,
                    filename=fname, content_type=ctype,
                    size_bytes=len(text_body.encode()), storage_path=str(path),
                    extracted_text=text_body, created_at=ago(days=0.08, minutes=3 + i),
                ))
            img = _png_bytes("附件示例图", "会话附件")
            ipath = attach_dir / "seed_attach_2.png"
            ipath.write_bytes(img)
            await s.merge(AttachmentDB(
                id=did("attach", 2), session_id=self.session_ids.get("retrieval"),
                user_id=self.admin_id, run_id=(self.run_ids.get("retrieval") or [None])[0],
                filename="架构示意.png", content_type="image/png", size_bytes=len(img),
                storage_path=str(ipath), extracted_text=None, created_at=ago(days=1, minutes=5),
            ))
            await s.commit()
            self.stats["会话附件"] = 3

    # ---------------- 演示分块（可选） ----------------
    async def seed_chunks(self):
        if not self.with_chunks:
            return
        if self.engine.dialect.name != "postgresql":
            print("  · 非 PostgreSQL：跳过分块写入（pgvector 仅在生产库可用）")
            return
        payload = []
        for sp in KNOWLEDGE_ITEM_SPECS:
            if not sp.get("kb") or not sp.get("indexed"):
                continue
            aid = self.knowledge_item_ids[sp["key"]]
            kb_id = self.kb_ids[sp["kb"]]
            text_body = self.knowledge_item_chunk_text.get(sp["key"]) or ""
            if sp["key"] in ("orders", "budget"):
                text_body = "\n".join(text_body.splitlines()[:40])
            chunks = _split_chunks(text_body, 420, 60)[:6]
            for ci, chunk in enumerate(chunks):
                cid = did("chunk", f"{sp['key']}:{ci}")
                meta = {"knowledge_item_id": aid, "knowledge_item_name": sp["name"], "chunk_index": ci,
                        "kb_id": kb_id, "page": ci + 1, "synthetic": True}
                tags = [t.lower() for t in sp.get("tags", [])]
                payload.append({
                    "id": cid, "sid": f"knowledge_item:{aid}", "text": chunk,
                    "tags": _pg_array(tags), "emb": _vector_literal(_pseudo_embedding(chunk)),
                    "uid": self.admin_id, "aid": aid,
                    "meta": json.dumps(meta, ensure_ascii=False), "em": EMBED_MODEL,
                    "enabled": not (sp["key"] == "arch" and ci == 2),  # 1 个分块软禁用
                })
        if not payload:
            print("  · 没有可写入的分块（无已索引知识条目）")
            return
        sql = text(
            "INSERT INTO vector_chunks "
            "(id, session_id, run_id, text, tags, embedding, user_id, knowledge_item_id, metadata, embed_model, enabled) "
            "VALUES (:id, :sid, NULL, :text, CAST(:tags AS text[]), CAST(:emb AS vector), :uid, :aid, "
            "CAST(:meta AS jsonb), :em, :enabled) "
            "ON CONFLICT (id) DO UPDATE SET text = EXCLUDED.text, tags = EXCLUDED.tags, "
            "embedding = EXCLUDED.embedding, user_id = EXCLUDED.user_id, knowledge_item_id = EXCLUDED.knowledge_item_id, "
            "metadata = EXCLUDED.metadata, embed_model = EXCLUDED.embed_model, enabled = EXCLUDED.enabled"
        )
        async with self.engine.begin() as conn:
            try:
                await conn.execute(sql, payload)
            except Exception as exc:
                # pgvector / embed_model / enabled 依赖迁移到最新版本
                print(f"  ! 分块写入失败（请先执行 alembic upgrade head）：{exc}")
                return
        self.stats["演示分块"] = len(payload)


def _split_chunks(text_body: str, size: int, overlap: int) -> list[str]:
    text_body = re.sub(r"\n{3,}", "\n\n", text_body).strip()
    if not text_body:
        return []
    chunks, start = [], 0
    while start < len(text_body):
        end = min(len(text_body), start + size)
        if end < len(text_body):
            cut = text_body.rfind("\n", start, end)
            if cut > start + size // 2:
                end = cut
        chunks.append(text_body[start:end].strip())
        if end >= len(text_body):
            break
        start = max(end - overlap, start + 1)
    return [c for c in chunks if c]


def _pseudo_embedding(text_body: str, dim: int = 1024) -> list[float]:
    """确定性的词袋哈希向量：仅用于演示检索链路，不替代真实嵌入模型。"""
    tokens = re.findall(r"[a-zA-Z0-9_]+", text_body.lower())
    for run in re.findall(r"[\u4e00-\u9fff]+", text_body):
        tokens.extend(run[i:i + 2] for i in range(max(1, len(run) - 1)))
    vec = [0.0] * dim
    for tok in tokens:
        h = hashlib.md5(tok.encode()).digest()
        idx = int.from_bytes(h[:4], "big") % dim
        sign = 1.0 if h[4] & 1 else -1.0
        vec[idx] += sign
    norm = sum(v * v for v in vec) ** 0.5 or 1.0
    return [v / norm for v in vec]


def _vector_literal(vec: list[float]) -> str:
    return "[" + ",".join(f"{v:.6f}" for v in vec) + "]"


def _pg_array(items: list[str]) -> str:
    def esc(x: str) -> str:
        return '"' + x.replace("\\", "\\\\").replace('"', '\\"') + '"'
    return "{" + ",".join(esc(i) for i in items) + "}" if items else "{}"


async def main() -> None:
    parser = argparse.ArgumentParser(description="播种 RagBase 全模块演示数据")
    parser.add_argument("--dsn", default=os.environ.get("DATABASE_URL"),
                        help="SQLAlchemy 异步 DSN，默认取 .env 的 DATABASE_URL")
    parser.add_argument("--no-chunks", action="store_true", help="不写入演示分块（仅 PG 生效）")
    parser.add_argument("--create-tables", action="store_true", help="先执行 create_all（用于 SQLite 自检）")
    args = parser.parse_args()
    if not args.dsn:
        raise SystemExit("缺少 DATABASE_URL，请通过 --dsn 指定")

    engine = create_async_engine(args.dsn, echo=False)
    if args.create_tables:
        from orm import Base

        async with engine.begin() as conn:
            await conn.run_sync(Base.metadata.create_all)
    sf = async_sessionmaker(engine, expire_on_commit=False)
    seeder = Seeder(sf, with_chunks=not args.no_chunks, engine=engine)

    print(f"目标库：{args.dsn.split('@')[-1]}")
    await seeder.seed_users()
    await seeder.seed_keys()
    await seeder.seed_kbs()
    await seeder.seed_knowledge_items()
    await seeder.seed_prompts()
    await seeder.seed_sessions()
    await seeder.seed_retrieval_logs()
    await seeder.seed_feedback()
    await seeder.seed_health_and_shadow()
    await seeder.seed_audit_and_attachments()
    await seeder.seed_chunks()

    # 汇总核对
    async with sf() as s:
        for model, label in ((UserDB, "users"), (KnowledgeBaseDB, "kbs"), (KnowledgeItemDB, "knowledge_items"),
                             (PromptDB, "prompts"), (SessionDB, "sessions"),
                             (RetrievalLogDB, "logs"), (FeedbackLog, "feedback"),
                             (UserApiKey, "keys")):
            cnt = (await s.execute(select(func.count()).select_from(model))).scalar()
            print(f"  校验 {label:<9} = {cnt}")
    await engine.dispose()

    print("\n完成。覆盖模块与关键场景：")
    for k, v in seeder.stats.items():
        print(f"  - {k}: {v}")
    print("\n登录：admin / admin@example.com / admin123（开发默认）")
    print("演示用户密码：Demo@12345（审计员、张伟、李娜、王强[停用]、陈静[未验证]、赵磊[锁定]…）")


if __name__ == "__main__":
    asyncio.run(main())
