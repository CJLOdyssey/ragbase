"""资源库 API 路由——SPEC §3.3 资源 CRUD + 索引。"""

import asyncio
import os
import urllib.parse
import uuid
from pathlib import Path
from typing import Any, Literal

from auth import get_user_id
from core.error_codes import ErrorCode, error_response
from core.infra.logging_config import get_logger
from core.infra.safe_http import ResponseTooLargeError, safe_async_request
from fastapi import APIRouter, File, Form, HTTPException, Query, Request, UploadFile
from fastapi.responses import FileResponse, Response
from httpx import Timeout
from pydantic import BaseModel, Field, field_validator
from pydantic.alias_generators import to_camel
from repository.knowledge_items import (
    create_knowledge_item,
    delete_knowledge_item,
    get_knowledge_item_for_user,
    increment_knowledge_item_usage,
    list_knowledge_items_page_by_user,
    list_owned_knowledge_item_ids,
    update_knowledge_item_name,
)

logger = get_logger(__name__)
# 浏览器可安全内联渲染的类型；SVG/HTML 可携带脚本，不纳入。
INLINE_SAFE_MEDIA_TYPES = frozenset(
    {
        "application/pdf",
        "image/png",
        "image/jpeg",
        "image/gif",
        "image/webp",
        "image/bmp",
    }
)

router = APIRouter(tags=["knowledge_items"])

KNOWLEDGE_ITEM_DIR = (
    Path(os.environ.get("UPLOAD_DIR", str(Path(__file__).resolve().parents[1] / "uploads")))
    / "knowledge_items"
)
KNOWLEDGE_ITEM_DIR.mkdir(parents=True, exist_ok=True)

_MAX_IMAGE_MB = 10
# 文档上限对齐导入向导的单文件限制（50 MB）。图片保持 10 MB：
# 图片走视觉/嵌入输入，超大图没有额外收益，只会拖慢索引。
_MAX_DOC_MB = 50
_UPLOAD_CHUNK_BYTES = 1024 * 1024
# URL 导入的下载硬上限：文档最大允许 50MB，超限在流式读取阶段即中止。
_MAX_DOWNLOAD_BYTES = _MAX_DOC_MB * 1024 * 1024
_ZIP_MAGIC = b"PK\x03\x04"
_OOXML_TYPES = {
    "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
    "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    "application/vnd.openxmlformats-officedocument.presentationml.presentation",
}
# 文件头采样长度：PDF 规范允许 %PDF- 出现在前 1024 字节内。
_MAGIC_HEAD_BYTES = 1024
_IMAGE_TYPES = {"image/png", "image/jpeg", "image/webp", "image/gif", "image/bmp"}
_DOC_TYPES = {
    "application/pdf",
    "text/plain",
    "text/markdown",
    "text/html",
    # CSV / XLSX / XLS 是常见数据集格式：rag_parsing 能抽取文本，按 document
    # 入库才能走 解析 → 分块 → 嵌入 → 检索 的完整闭环。
    "text/csv",
    "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    "application/vnd.ms-excel",
    "application/msword",
    "application/vnd.ms-powerpoint",
    "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
    "application/vnd.openxmlformats-officedocument.presentationml.presentation",
    # Jupyter Notebook：rag_parsing 已支持按 cell 抽取源码与 markdown。
    "application/x-ipynb+json",
}


_EXT_CONTENT_TYPES = {
    ".pdf": "application/pdf",
    ".txt": "text/plain",
    ".md": "text/markdown",
    ".markdown": "text/markdown",
    ".html": "text/html",
    ".htm": "text/html",
    ".csv": "text/csv",
    ".doc": "application/msword",
    ".xls": "application/vnd.ms-excel",
    ".ppt": "application/vnd.ms-powerpoint",
    ".docx": "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
    ".xlsx": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    ".pptx": "application/vnd.openxmlformats-officedocument.presentationml.presentation",
    ".ipynb": "application/x-ipynb+json",
    ".png": "image/png",
    ".jpg": "image/jpeg",
    ".jpeg": "image/jpeg",
    ".webp": "image/webp",
    ".gif": "image/gif",
    ".bmp": "image/bmp",
}


def _extract_format(filename: str) -> str:
    """从文件名中提取文件扩展名（格式），小写且不带点。"""
    suffix = Path(filename).suffix.lower()
    return suffix.lstrip(".") if suffix else "unknown"


class KnowledgeItem(BaseModel):
    model_config = {"alias_generator": to_camel, "populate_by_name": True}
    id: str
    name: str
    knowledge_item_type: str
    format: str | None = None
    size_bytes: int
    usage_count: int
    indexed: bool
    index_status: str = "pending"
    index_error: str | None = None
    knowledge_base_id: str | None = None
    source: str = "upload"
    source_ref: str | None = None
    tags: list[str] = []
    created_at: Any | None = None
    updated_at: Any | None = None
    chunk_count: int | None = None
    # 该条目上次导入/重训时使用的解析参数快照（可空 = 尚未提交过参数）
    parse_config: dict[str, Any] | None = None
    raw_text_length: int | None = None


class KnowledgeItemListOut(BaseModel):
    items: list[KnowledgeItem]
    total: int
    page: int
    page_size: int


class KnowledgeItemTagsIn(BaseModel):
    tags: list[str] = Field(default_factory=list, max_length=20)


class KnowledgeItemChunkOut(BaseModel):
    model_config = {"alias_generator": to_camel, "populate_by_name": True}
    id: str | None = None
    enabled: bool = True
    text: str
    tags: list[str] = []
    metadata: dict[str, Any] = {}


class ChunkTextIn(BaseModel):
    text: str = Field(min_length=1, max_length=8000)

    @field_validator("text")
    @classmethod
    def _strip_non_empty(cls, value: str) -> str:
        cleaned = value.strip()
        if not cleaned:
            raise ValueError("分块内容不能为空")
        return cleaned


class ChunkToggleIn(BaseModel):
    enabled: bool


class ChunkQAPairIn(BaseModel):
    question: str = Field(min_length=1, max_length=500)
    answer: str = Field(min_length=1, max_length=4000)

    @field_validator("question", "answer")
    @classmethod
    def _strip_non_empty(cls, value: str) -> str:
        cleaned = value.strip()
        if not cleaned:
            raise ValueError("问题和答案不能为空")
        return cleaned


class ChunkBatchQAIn(BaseModel):
    pairs: list[ChunkQAPairIn] = Field(min_length=1, max_length=50)


async def _embed_for_knowledge_item(
    knowledge_item: Any, texts: list[str]
) -> tuple[list[list[float]], str | None]:
    """使用资源所绑定 KB 的配置（模型 + 分块组）嵌入文本。

    未配置嵌入密钥时抛出 RuntimeError——精选操作必须显式失败，
    而不能写入来自未知空间的向量。
    """
    from rag.rag_embedding import EmbeddingProvider
    from rag.rag_guard import require_kb_binding
    from repository.keys import get_embedding_config
    from repository.knowledge_bases import get_kb

    require_kb_binding(knowledge_item)
    kb = await get_kb(knowledge_item.knowledge_base_id, knowledge_item.user_id)
    kb_embed_model: str | None = getattr(kb, "embed_model", None) if kb else None
    cfg = await get_embedding_config(
        user_id=knowledge_item.user_id, preferred_model=kb_embed_model
    )
    if cfg is None or cfg["api_key"] is None:
        raise RuntimeError(
            f"嵌入模型「{kb_embed_model or '默认嵌入模型'}」不可用，请在模型管理中启用后重试"
        )
    provider = EmbeddingProvider(
        api_key=cfg["api_key"],
        model=cfg["model"],
        base_url=cfg["base_url"],
    )
    embeddings = await provider.embed(texts)
    return embeddings, provider.model


_LEGACY_OFFICE_SAVE_HINTS = {
    "application/msword": ".docx",
    "application/vnd.ms-excel": ".xlsx",
    "application/vnd.ms-powerpoint": ".pptx",
}
_LEGACY_OFFICE_MAGIC = b"\xd0\xcf\x11\xe0\xa1\xb1\x1a\xe1"


def _validate_legacy_office_payload(content_type: str, content: bytes) -> None:
    """旧版 Office 必须是 OLE 复合文档，损坏/伪装文件上传时即拒绝。"""
    target = _LEGACY_OFFICE_SAVE_HINTS.get(content_type)
    if target and not content.startswith(_LEGACY_OFFICE_MAGIC):
        raise error_response(
            ErrorCode.INVALID_REQUEST,
            detail=f"旧版 Office 文件已损坏或格式异常，请另存为 {target} 后重新上传",
        )


def _classify_content_type(content_type: str) -> tuple[str, int]:
    """返回 (知识条目类型, 允许的最大字节数)；不支持的类型直接拒绝。"""
    if content_type in _IMAGE_TYPES:
        return "image", _MAX_IMAGE_MB * 1024 * 1024
    if content_type in _DOC_TYPES:
        return "document", _MAX_DOC_MB * 1024 * 1024
    raise error_response(
        ErrorCode.ATTACHMENT_TYPE_INVALID, detail=f"不支持的文件类型: {content_type}"
    )


def _validate_magic(content_type: str, head: bytes) -> None:
    """按文件头魔数校验声明类型，拒绝仅靠 Content-Type 伪装的损坏/恶意文件。"""
    if content_type == "application/pdf":
        matched = b"%PDF-" in head
    elif content_type in _OOXML_TYPES:
        matched = head.startswith(_ZIP_MAGIC)
    elif content_type == "image/png":
        matched = head.startswith(b"\x89PNG\r\n\x1a\n")
    elif content_type == "image/jpeg":
        matched = head.startswith(b"\xff\xd8\xff")
    elif content_type == "image/gif":
        matched = head.startswith((b"GIF87a", b"GIF89a"))
    elif content_type == "image/webp":
        matched = head.startswith(b"RIFF") and head[8:12] == b"WEBP"
    elif content_type == "image/bmp":
        matched = head.startswith(b"BM")
    else:
        # 纯文本类（txt/md/csv/html）没有稳定魔数，跳过头部校验。
        return
    if not matched:
        raise error_response(
            ErrorCode.INVALID_REQUEST,
            detail="文件内容与文件类型不符，请确认文件未损坏或改为正确扩展名后重新上传",
        )


def _validate(content_type: str, size: int) -> str:
    if size <= 0:
        raise error_response(ErrorCode.INVALID_REQUEST, detail="文件内容为空，请重新选择文件")
    knowledge_item_type, limit = _classify_content_type(content_type)
    if size > limit:
        raise error_response(ErrorCode.ATTACHMENT_TOO_LARGE, detail="文件超过大小限制")
    return knowledge_item_type


def _to_item(knowledge_item: Any, chunk_count: int | None = None) -> KnowledgeItem:
    kb_id = getattr(knowledge_item, "knowledge_base_id", None)
    updated = getattr(knowledge_item, "updated_at", None)
    raw_index_error = getattr(knowledge_item, "index_error", None)
    raw_parse_config = getattr(knowledge_item, "parse_config", None)
    raw_text_len = getattr(knowledge_item, "raw_text_length", None)
    raw_index_status = getattr(knowledge_item, "index_status", None)
    if raw_index_status not in {"pending", "queued", "processing", "indexed", "failed"}:
        if knowledge_item.indexed:
            raw_index_status = "indexed"
        elif isinstance(raw_index_error, str) and raw_index_error:
            raw_index_status = "failed"
        else:
            raw_index_status = "pending"
    return KnowledgeItem(
        id=knowledge_item.id,
        name=knowledge_item.name,
        knowledge_item_type=knowledge_item.knowledge_item_type,
        format=getattr(knowledge_item, "format", None),
        size_bytes=knowledge_item.size_bytes,
        usage_count=knowledge_item.usage_count,
        indexed=knowledge_item.indexed,
        index_status=raw_index_status,
        index_error=raw_index_error if isinstance(raw_index_error, str) else None,
        knowledge_base_id=kb_id if isinstance(kb_id, str) else None,
        source=knowledge_item.source,
        source_ref=knowledge_item.source_ref,
        tags=list(getattr(knowledge_item, "tags", None) or []),
        created_at=getattr(knowledge_item, "created_at", None),
        updated_at=updated,
        chunk_count=chunk_count,
        parse_config=raw_parse_config if isinstance(raw_parse_config, dict) else None,
        raw_text_length=raw_text_len if isinstance(raw_text_len, int) else None,
    )


async def _chunk_counts_for(knowledge_item_ids: list[str]) -> dict[str, int]:
    if not knowledge_item_ids:
        return {}
    try:
        from core.infra.database import get_session_factory
        from sqlalchemy import text

        factory = get_session_factory()
        async with factory() as session:
            # vector_chunks 按 knowledge_item_id 分组计数；ANY 数组展开免多次查询。
            chunk_count_sql = (
                "SELECT knowledge_item_id, COUNT(*) FROM vector_chunks "
                "WHERE knowledge_item_id = ANY(:aids) GROUP BY knowledge_item_id"
            )
            rows = await session.execute(
                text(chunk_count_sql),
                {"aids": knowledge_item_ids},
            )
            return {r[0]: int(r[1]) for r in rows.fetchall()}
    except Exception:
        return {}


@router.get("/api/knowledge-items", response_model=KnowledgeItemListOut)
async def list_knowledge_items(
    request: Request,
    sort_by: str | None = None,
    order: str | None = None,
    page: int = Query(1, ge=1),
    page_size: int = Query(50, ge=1, le=100),
    knowledge_base_id: str | None = Query(None, alias="knowledge_base_id"),
) -> Any:
    """列出当前用户的知识条目。

    默认按点击排序（点击次数 + 最近一次点击 均 desc，见 repository）。
    支持 ?sort_by=usage_count|updated_at|name|size&order=asc|desc
    支持 ?knowledge_base_id=... 按知识库过滤（详情页数据集视图使用）。
    """
    user_id = get_user_id(request)
    knowledge_items, total = await list_knowledge_items_page_by_user(
        user_id,
        sort_by=sort_by,
        order=order,
        page=page,
        page_size=page_size,
        knowledge_base_id=knowledge_base_id,
    )
    ids = [a.id for a in knowledge_items]
    counts = await _chunk_counts_for(ids)
    return KnowledgeItemListOut(
        items=[_to_item(a, counts.get(a.id, 0 if a.indexed else 0)) for a in knowledge_items],
        total=total,
        page=page,
        page_size=page_size,
    )


@router.post("/api/knowledge-items", response_model=KnowledgeItem, status_code=201)
async def upload_knowledge_item(
    request: Request,
    file: UploadFile = File(...),  # noqa: B008 — FastAPI 文件上传惯用法，要求，必填
    name: str | None = Form(None),
    knowledge_base_id: str | None = Form(None),
) -> Any:
    """上传文件作为资源，校验类型与大小限制；可选同请求归属知识库。"""
    user_id = get_user_id(request)
    if knowledge_base_id:
        from repository.knowledge_bases import get_kb

        if await get_kb(knowledge_base_id, user_id) is None:
            raise HTTPException(status_code=404, detail="知识库不存在")
    content_type = file.content_type or "application/octet-stream"
    # 浏览器/ curl 对 csv/doc 等可能误报 octet-stream，退化按扩展名推断
    if content_type == "application/octet-stream" and file.filename:
        import mimetypes

        guessed, _ = mimetypes.guess_type(file.filename)
        if guessed:
            content_type = guessed
        else:
            ext = Path(file.filename).suffix.lower()
            ext_fallback = {
                ".csv": "text/csv",
                ".html": "text/html",
                ".htm": "text/html",
                ".doc": "application/msword",
                ".xls": "application/vnd.ms-excel",
                ".ppt": "application/vnd.ms-powerpoint",
                ".pptx": "application/vnd.openxmlformats-officedocument.presentationml.presentation",
                ".md": "text/markdown",
                ".txt": "text/plain",
                ".ipynb": "application/x-ipynb+json",
            }
            content_type = ext_fallback.get(ext, content_type)
    knowledge_item_type, limit = _classify_content_type(content_type)
    declared_size = getattr(file, "size", None)
    if isinstance(declared_size, int):
        if declared_size <= 0:
            raise error_response(ErrorCode.INVALID_REQUEST, detail="文件内容为空，请重新选择文件")
        if declared_size > limit:
            raise error_response(ErrorCode.ATTACHMENT_TOO_LARGE, detail="文件超过大小限制")

    safe_name = Path(file.filename or "knowledge_item").name
    filename = f"{user_id}-{uuid.uuid4().hex[:8]}-{safe_name}"
    storage_path = str(KNOWLEDGE_ITEM_DIR / filename)

    total = 0
    head = bytearray()
    try:
        with open(storage_path, "wb") as fh:
            while True:
                chunk = await file.read(_UPLOAD_CHUNK_BYTES)
                if not chunk:
                    break
                total += len(chunk)
                if total > limit:
                    raise error_response(ErrorCode.ATTACHMENT_TOO_LARGE, detail="文件超过大小限制")
                if len(head) < _MAGIC_HEAD_BYTES:
                    head.extend(chunk[: _MAGIC_HEAD_BYTES - len(head)])
                await asyncio.to_thread(fh.write, chunk)
        if total <= 0:
            raise error_response(ErrorCode.INVALID_REQUEST, detail="文件内容为空，请重新选择文件")
        _validate_magic(content_type, bytes(head))
        if knowledge_item_type == "document":
            _validate_legacy_office_payload(content_type, bytes(head))
        knowledge_item = await create_knowledge_item(
            user_id=user_id,
            name=(name or file.filename or filename)[:256],
            knowledge_item_type=knowledge_item_type,
            format=_extract_format(safe_name),
            size_bytes=total,
            storage_path=storage_path,
            knowledge_base_id=knowledge_base_id,
        )
    except Exception:
        Path(storage_path).unlink(missing_ok=True)
        raise
    logger.info("KnowledgeItem uploaded | user=%s | %s", user_id, storage_path)
    return _to_item(knowledge_item, 0)


class UrlImportIn(BaseModel):
    model_config = {"alias_generator": to_camel, "populate_by_name": True}

    url: str
    name: str | None = None
    knowledge_base_id: str | None = None


class ParsePreviewIn(BaseModel):
    """解析参数请求体：默认全部留空——按所属知识库当前参数解析。

    数据预览与索引提交复用同一结构：参数只作用于本次请求，不写库。
    """

    model_config = {"alias_generator": to_camel, "populate_by_name": True}

    limit: int = Field(default=10, ge=1, le=50)
    chunk_size: int | None = Field(default=None, ge=50, le=2000)
    overlap: int | None = Field(default=None, ge=0, le=500)
    chunk_condition: Literal["length", "model_pct", "force"] | None = None
    chunk_length_threshold: int | None = Field(default=None, ge=1, le=100_000)
    processing_mode: Literal["chunk", "qa"] | None = None
    pdf_enhanced_parsing: bool | None = None
    title_index: bool | None = None
    image_index: bool | None = None
    # 自定义分块：分块模式 / 段落识别 / 分隔符 / 索引大小 / QA 引导词
    param_mode: Literal["default", "custom"] | None = None
    chunk_mode: Literal["paragraph", "length", "delimiter"] | None = None
    paragraph_detect: Literal["auto", "off", "force"] | None = None
    max_paragraph_depth: int | None = Field(default=None, ge=1, le=9)
    max_chunk_size: int | None = Field(default=None, ge=1000, le=1_000_000)
    delimiter_preset: (
        Literal["none", "br1", "br2", "period", "excl", "quest", "semi", "ellipsis", "custom"]
        | None
    ) = None
    delimiter_custom: str | None = Field(default=None, max_length=200)
    index_size: int | None = Field(default=None, ge=64, le=616_000)
    qa_prompt: str | None = None


def _plan_overrides(opts: ParsePreviewIn) -> dict[str, Any]:
    """把请求体里「显式传入」的解析参数抽成覆盖字典（未传的键不参与覆盖）。"""
    fields = (
        "chunk_size",
        "overlap",
        "chunk_condition",
        "chunk_length_threshold",
        "processing_mode",
        "pdf_enhanced_parsing",
        "title_index",
        "image_index",
        "param_mode",
        "chunk_mode",
        "paragraph_detect",
        "max_paragraph_depth",
        "max_chunk_size",
        "delimiter_preset",
        "delimiter_custom",
        "index_size",
        "qa_prompt",
    )
    return {
        name: getattr(opts, name)
        for name in fields
        if getattr(opts, name) is not None
    }


async def _resolve_parse_overrides(
    knowledge_item: Any,
    user_id: str,
    body: ParsePreviewIn | None,
) -> dict[str, Any]:
    """确定本次索引使用的解析参数，并维护条目上的参数快照。

    三种来源按优先级：
    1. 本次请求显式传入（导入向导第 2 步）——合并进快照后保存到条目；
    2. 条目已有的快照——重建索引 / 失败重试沿用，不再回落知识库默认值；
    3. 知识库默认参数——从未导入过参数的老数据。
    """
    incoming = _plan_overrides(body) if body is not None else {}
    if incoming:
        from repository.knowledge_items import set_knowledge_item_parse_config

        snapshot = {**(knowledge_item.parse_config or {}), **incoming}
        await set_knowledge_item_parse_config(knowledge_item.id, user_id, snapshot)
        return snapshot
    return dict(knowledge_item.parse_config or {})


def _candidate_import_urls(url: str) -> list[str]:
    """Google Workspace 友好：自动将分享链接转为可直接下载的 export 链接."""
    import re

    candidates: list[str] = []
    # 文档
    m = re.search(r"docs\.google\.com/document/d/([a-zA-Z0-9-_]+)", url)
    if m:
        candidates.append(f"https://docs.google.com/document/d/{m.group(1)}/export?format=docx")
        candidates.append(f"https://docs.google.com/document/d/{m.group(1)}/export?format=pdf")
    # 表格
    m = re.search(r"docs\.google\.com/spreadsheets/d/([a-zA-Z0-9-_]+)", url)
    if m:
        candidates.append(f"https://docs.google.com/spreadsheets/d/{m.group(1)}/export?format=xlsx")
        candidates.append(f"https://docs.google.com/spreadsheets/d/{m.group(1)}/export?format=pdf")
    # 幻灯片
    m = re.search(r"docs\.google\.com/presentation/d/([a-zA-Z0-9-_]+)", url)
    if m:
        candidates.append(f"https://docs.google.com/presentation/d/{m.group(1)}/export?format=pptx")
        candidates.append(f"https://docs.google.com/presentation/d/{m.group(1)}/export?format=pdf")
    # 云盘文件
    m = re.search(r"drive\.google\.com/file/d/([a-zA-Z0-9-_]+)", url)
    if m:
        candidates.append(f"https://drive.google.com/uc?export=download&id={m.group(1)}")
    # 原链接兜底
    candidates.append(url)
    # 去重保序
    seen: set[str] = set()
    uniq: list[str] = []
    for c in candidates:
        if c not in seen:
            seen.add(c)
            uniq.append(c)
    return uniq


@router.post("/api/knowledge-items/import-url", response_model=KnowledgeItem, status_code=201)
async def import_knowledge_item_from_url(req: UrlImportIn, request: Request) -> Any:
    """多来源 A：从 URL 导入公开文档，然后按常规建立索引。

    SSRF 防护：仅允许 http/https，绝不访问 RFC1918/回环/链路本地目标。
    B/C（SharePoint/S3/DB/目录连接器）通过 source 字段扩展此能力。
    """
    user_id = get_user_id(request)

    target_kb_id: str | None = getattr(req, "knowledge_base_id", None)
    if target_kb_id:
        from repository.knowledge_bases import get_kb

        if await get_kb(target_kb_id, user_id) is None:
            raise HTTPException(status_code=404, detail="知识库不存在")

    # Google 文档私有会导致长时间重定向到登录页，需快速失败并给出可操作提示
    is_google = "docs.google.com" in req.url or "drive.google.com" in req.url
    timeout = Timeout(15.0 if is_google else 30.0)
    last_exc: Exception | None = None
    content: bytes | None = None
    content_type = ""
    last_url = req.url
    for cand in _candidate_import_urls(req.url):
        try:
            logger.info("URL import try cand=%s", cand)
            c, ct = await _fetch_public(cand, timeout)
            logger.info("URL import cand ok ct=%s len=%d", ct, len(c))
            # 检测 Google 私有文档的登录页（text/html 且含登录特征）
            if is_google and ct.startswith("text/html"):
                try:
                    html = c[:4096].decode("utf-8", errors="ignore").lower()
                except Exception:
                    html = ""
                if "accounts.google.com" in html or "servicelogin" in html or "signin" in html or "登录" in html:
                    logger.warning("URL import cand private html %s", cand)
                    last_exc = RuntimeError("google_private")
                    continue
            content, content_type = c, ct
            last_url = cand
            break
        except HTTPException:
            raise
        except Exception as e:
            logger.warning("URL import cand failed %s err=%s type=%s", cand, e, type(e).__name__)
            last_exc = e
            continue
    if content is None:
        if isinstance(last_exc, RuntimeError) and str(last_exc) == "google_private":
            raise error_response(
                ErrorCode.ATTACHMENT_TYPE_INVALID,
                detail="该 Google 文档未公开：请先设为“任何拥有链接的人可查看”，或下载为 .docx 后上传",
            ) from last_exc
        raise error_response(
            ErrorCode.ATTACHMENT_TYPE_INVALID,
            detail="下载链接失败，请检查链接是否可公开访问",
        ) from last_exc

    # 兜底：仍为登录页
    if is_google and content_type.startswith("text/html"):
        try:
            html = content[:4096].decode("utf-8", errors="ignore").lower()
            if "accounts.google.com" in html or "servicelogin" in html:
                raise error_response(
                    ErrorCode.ATTACHMENT_TYPE_INVALID,
                    detail="该 Google 文档未公开：请先设为“任何拥有链接的人可查看”，或下载为 .docx 后上传",
                )
        except HTTPException:
            raise
        except Exception:
            pass

    try:
        knowledge_item_type = _validate(content_type, len(content))
        _validate_magic(content_type, content[:_MAGIC_HEAD_BYTES])
        if knowledge_item_type == "document":
            _validate_legacy_office_payload(content_type, content)
    except HTTPException as e:
        logger.warning(
            "URL import validate failed ct=%s len=%d err=%s", content_type, len(content) if content else 0, e
        )
        raise

    safe_name = Path(urllib.parse.urlparse(last_url).path or "knowledge_item").name or "knowledge_item"
    # export 链接的 path 为 /export，无文件名，需回退到原始 URL 的文件名或按类型补后缀
    if safe_name == "export" or not Path(safe_name).suffix:
        orig_name = Path(urllib.parse.urlparse(req.url).path or "").name or "document"
        # 若原始链接也无后缀，按 content_type 补一个
        if not Path(safe_name).suffix and Path(orig_name).suffix:
            safe_name = orig_name
        elif content_type == "application/vnd.openxmlformats-officedocument.wordprocessingml.document":
            safe_name = (Path(orig_name).stem or "document") + ".docx"
        elif content_type == "application/pdf":
            safe_name = (Path(orig_name).stem or "document") + ".pdf"
        elif content_type == "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet":
            safe_name = (Path(orig_name).stem or "spreadsheet") + ".xlsx"
        elif content_type == "application/vnd.openxmlformats-officedocument.presentationml.presentation":
            safe_name = (Path(orig_name).stem or "presentation") + ".pptx"
    filename = f"{user_id}-{uuid.uuid4().hex[:8]}-{safe_name}"
    storage_path = str(KNOWLEDGE_ITEM_DIR / filename)

    try:
        await asyncio.to_thread(Path(storage_path).write_bytes, content)
        knowledge_item = await create_knowledge_item(
            user_id=user_id,
            name=(req.name or safe_name)[:256],
            knowledge_item_type=knowledge_item_type,
            format=_extract_format(safe_name),
            size_bytes=len(content),
            storage_path=storage_path,
            source="url",
            source_ref=req.url,
            knowledge_base_id=target_kb_id,
        )
    except Exception:
        Path(storage_path).unlink(missing_ok=True)
        raise
    logger.info("KnowledgeItem imported from url | user=%s | %s", user_id, req.url)
    return _to_item(knowledge_item, 0)


async def _fetch_public(url: str, timeout: Any) -> tuple[bytes, str]:
    """通过统一安全边界拉取公开文件，并逐跳复检重定向。"""
    try:
        response = await safe_async_request(
            "GET",
            url,
            headers={
                "User-Agent": "Mozilla/5.0 (compatible; RagBase/1.0)",
                "Accept": "*/*",
            },
            timeout=timeout,
            max_bytes=_MAX_DOWNLOAD_BYTES,
        )
    except ResponseTooLargeError as exc:
        raise error_response(ErrorCode.ATTACHMENT_TOO_LARGE, detail="文件超过大小限制") from exc
    except ValueError as exc:
        raise error_response(ErrorCode.ATTACHMENT_TYPE_INVALID, detail=str(exc)) from exc
    content_type = response.headers.get("content-type", "").split(";")[0].strip()
    # 一些对象存储/下载服务对所有文件返回 octet-stream；按最终 URL 扩展名兜底，
    # 否则 .doc/.xls/.pdf 等公开链接会被误判为不支持的类型。
    if not content_type or content_type in {"application/octet-stream", "binary/octet-stream"}:
        ext = Path(str(response.url).split("?", 1)[0]).suffix.lower()
        content_type = _EXT_CONTENT_TYPES.get(ext, content_type)
    return response.content, content_type


@router.put("/api/knowledge-items/{knowledge_item_id}", response_model=KnowledgeItem)
async def rename_knowledge_item(knowledge_item_id: str, request: Request, name: str) -> Any:
    """Rename an knowledge_item owned by the current user（扩展名不可变，后端权威兜底）."""
    user_id = get_user_id(request)
    existing = await get_knowledge_item_for_user(knowledge_item_id, user_id)
    if existing is None:
        raise error_response(ErrorCode.KNOWLEDGE_ITEM_NOT_FOUND, detail="知识条目不存在")
    raw = name.strip()[:256]
    if not raw:
        raise error_response(ErrorCode.INVALID_REQUEST, detail="文件名不能为空")
    # 扩展名守恒：仅允许修改 basename（保留名称中的点号，不截断多段名称）
    orig_name: str = existing.name
    idx = orig_name.rfind('.')
    orig_ext = orig_name[idx:] if idx > 0 else ''
    base = raw.replace("\\", "/").split("/")[-1].strip()
    if orig_ext:
        if base.lower().endswith(orig_ext.lower()):
            base = base[: -len(orig_ext)].strip()
        if not base:
            raise error_response(ErrorCode.INVALID_REQUEST, detail="文件名不能为空")
        base = base[: max(1, 256 - len(orig_ext))]
        raw = base + orig_ext
    else:
        if not base:
            raise error_response(ErrorCode.INVALID_REQUEST, detail="文件名不能为空")
        raw = base[:256]
    knowledge_item = await update_knowledge_item_name(knowledge_item_id, user_id, raw)
    if knowledge_item is None:
        raise error_response(ErrorCode.KNOWLEDGE_ITEM_NOT_FOUND, detail="知识条目不存在")
    from rag.rag_store import PgVectorStore

    await PgVectorStore().sync_knowledge_item_name(knowledge_item.id, user_id, raw)
    counts = await _chunk_counts_for([knowledge_item.id])
    return _to_item(knowledge_item, counts.get(knowledge_item.id, 0))


def _sanitize_tags(raw: list[str]) -> list[str]:
    """规范化用户标签：去空格/转小写/去重/限制长度——最多 20 个。"""
    out: list[str] = []
    for t in raw:
        clean = t.strip().lower()[:32]
        if clean and clean not in out:
            out.append(clean)
    return out[:20]


@router.put("/api/knowledge-items/{knowledge_item_id}/tags", response_model=KnowledgeItem)
async def set_knowledge_item_tags(knowledge_item_id: str, req: KnowledgeItemTagsIn, request: Request) -> Any:
    """替换资源的人工精选标签（限定所有者）。

    标签在（重新）建立索引时注入资源的分块，并可用作检索过滤条件。
    """
    from repository.knowledge_items import update_knowledge_item_tags

    user_id = get_user_id(request)
    existing = await get_knowledge_item_for_user(knowledge_item_id, user_id)
    if existing is None:
        raise error_response(ErrorCode.KNOWLEDGE_ITEM_NOT_FOUND, detail="知识条目不存在")
    old_tags = [t.strip().lower() for t in (getattr(existing, "tags", None) or []) if t.strip()]
    new_tags = _sanitize_tags(req.tags)
    knowledge_item = await update_knowledge_item_tags(knowledge_item_id, user_id, new_tags)
    if knowledge_item is None:
        raise error_response(ErrorCode.KNOWLEDGE_ITEM_NOT_FOUND, detail="知识条目不存在")
    # 幂等同步：即使本次标签集合未变也执行一次，用于修复上次同步失败后的陈旧分块标签。
    from rag.rag_store import PgVectorStore

    await PgVectorStore().sync_chunks_tags(
        knowledge_item.id, user_id, old_tags, knowledge_item.tags
    )
    counts = await _chunk_counts_for([knowledge_item.id])
    logger.info(
        "KnowledgeItem tags set | user=%s | knowledge_item=%s | n=%d",
        user_id, knowledge_item_id, len(knowledge_item.tags),
    )
    return _to_item(knowledge_item, counts.get(knowledge_item.id, 0))


@router.delete("/api/knowledge-items/{knowledge_item_id}")
async def remove_knowledge_item(knowledge_item_id: str, request: Request) -> Any:
    """删除资源并从存储中清除其向量分块。"""
    user_id = get_user_id(request)
    knowledge_item = await get_knowledge_item_for_user(knowledge_item_id, user_id)
    if knowledge_item is None:
        raise error_response(ErrorCode.KNOWLEDGE_ITEM_NOT_FOUND, detail="知识条目不存在")
    from rag.rag_store import PgVectorStore

    store = PgVectorStore()
    # 先清向量（失败时条目仍在，可重试），删除行后再清一次以覆盖竞态窗口内
    # 在飞索引任务刚写入的分块；任务写入后的复检也会自行回滚。
    await store.clear_knowledge_item(knowledge_item_id)
    storage_path = await delete_knowledge_item(knowledge_item_id)
    if storage_path is None:
        raise error_response(ErrorCode.KNOWLEDGE_ITEM_NOT_FOUND, detail="知识条目不存在")
    try:
        await store.clear_knowledge_item(knowledge_item_id)
    except Exception:
        logger.exception("KnowledgeItem deleted but final chunk cleanup failed | id=%s", knowledge_item_id)
    try:
        Path(storage_path).unlink(missing_ok=True)
    except OSError:
        logger.exception("KnowledgeItem deleted but file unlink failed | path=%s", storage_path)
    return {"deleted": True}


def _enqueue_index_task(
    knowledge_item_id: str, user_id: str, overrides: dict[str, Any] | None
) -> Any:
    """投递索引任务；broker 不可用时转成明确 HTTP 错误，避免状态与队列脱节。"""
    from tasks.registry import index_knowledge_item as index_knowledge_item_task

    try:
        if overrides:
            return index_knowledge_item_task.delay(knowledge_item_id, user_id, overrides)
        return index_knowledge_item_task.delay(knowledge_item_id, user_id)
    except Exception as exc:
        logger.exception(
            "KnowledgeItem index enqueue failed | user=%s | knowledge_item=%s",
            user_id,
            knowledge_item_id,
        )
        raise error_response(
            ErrorCode.INTERNAL_ERROR,
            detail="索引任务排队失败，请稍后重试",
        ) from exc


async def _prepare_and_enqueue_index_task(
    knowledge_item_id: str, user_id: str, overrides: dict[str, Any] | None
) -> Any:
    """先清理旧失败状态再入队；入队失败时恢复原状态，避免覆盖并发任务的新结果。"""
    from repository.knowledge_items import (
        prepare_knowledge_item_index_retry,
        restore_knowledge_item_index_retry,
    )

    snapshot = await prepare_knowledge_item_index_retry(knowledge_item_id)
    try:
        return _enqueue_index_task(knowledge_item_id, user_id, overrides)
    except Exception:
        if snapshot is not None:
            try:
                await restore_knowledge_item_index_retry(knowledge_item_id, snapshot)
            except Exception:
                logger.exception(
                    "KnowledgeItem index state restore failed | knowledge_item=%s",
                    knowledge_item_id,
                )
        raise


@router.post("/api/knowledge-items/{knowledge_item_id}/index")
async def index_knowledge_item(
    knowledge_item_id: str,
    request: Request,
    body: ParsePreviewIn | None = None,
) -> Any:
    """在 Celery 中排队对文档资源进行异步索引。

    ``body`` 可携带本次导入的解析参数：请求成功受理后保存为该条目的参数快照。
    不带参数时沿用条目已有的快照，从未导入过参数（或快照为空）则按所属知识库
    的默认参数索引。
    """
    user_id = get_user_id(request)
    knowledge_item = await get_knowledge_item_for_user(knowledge_item_id, user_id)
    if knowledge_item is None:
        raise error_response(ErrorCode.KNOWLEDGE_ITEM_NOT_FOUND, detail="知识条目不存在")
    if knowledge_item.knowledge_item_type != "document":
        raise error_response(ErrorCode.INVALID_REQUEST, detail="仅文档类知识条目可索引")
    if not knowledge_item.knowledge_base_id:
        raise error_response(ErrorCode.INVALID_REQUEST, detail="请先将知识条目分配到知识库")

    # 异步且幂等（重建索引会在同一事务原子替换旧分块）；HTTP 请求立即返回——
    # 重活由 Celery worker 执行。
    overrides = await _resolve_parse_overrides(knowledge_item, user_id, body)
    task = await _prepare_and_enqueue_index_task(knowledge_item_id, user_id, overrides)
    logger.info(
        "KnowledgeItem index queued | user=%s | knowledge_item=%s | task=%s",
        user_id,
        knowledge_item_id,
        getattr(task, "id", None),
    )
    return {"indexing": True}


@router.post("/api/knowledge-items/{knowledge_item_id}/parse-preview")
async def preview_knowledge_item_parse(
    knowledge_item_id: str,
    request: Request,
    body: ParsePreviewIn | None = None,
) -> Any:
    """数据预览：只解析 + 分块，不嵌入、不落库。

    导入向导第 3 步用它在入库前暴露解析质量与分块粒度。分块逻辑与索引
    任务共用 ``rag.rag_index_config``，保证「预览看到的块就是入库的块」；
    本接口不写向量、不改条目状态，可安全重复调用。
    """
    from rag.rag_document_parse import parse_document_text
    from rag.rag_index_config import (
        apply_plan_overrides,
        build_chunks,
        resolve_index_plan,
    )
    from repository.knowledge_bases import get_kb

    user_id = get_user_id(request)
    knowledge_item = await get_knowledge_item_for_user(knowledge_item_id, user_id)
    if knowledge_item is None:
        raise error_response(ErrorCode.KNOWLEDGE_ITEM_NOT_FOUND, detail="知识条目不存在")
    if knowledge_item.knowledge_item_type != "document":
        raise error_response(ErrorCode.INVALID_REQUEST, detail="仅文档类知识条目可预览分块")

    opts = body or ParsePreviewIn()

    kb_parser_config: dict[str, Any] | None = None
    if knowledge_item.knowledge_base_id:
        kb = await get_kb(knowledge_item.knowledge_base_id, user_id)
        if kb is not None and isinstance(getattr(kb, "parser_config", None), dict):
            kb_parser_config = kb.parser_config
    plan = apply_plan_overrides(resolve_index_plan(kb_parser_config), _plan_overrides(opts))

    storage_path = knowledge_item.storage_path
    # 预览与索引共用同一解析入口，保证预览文本、分块与最终入库一致；
    # 解析/OCR 异常在这里归一成 400 业务错误，避免被包成 GENERAL_001。
    try:
        parsed = await parse_document_text(storage_path, user_id, plan)
    except Exception as exc:
        logger.exception("parse-preview: parse failed for %s", knowledge_item_id)
        raise error_response(
            ErrorCode.INVALID_REQUEST,
            detail=f"文档解析失败：{exc or type(exc).__name__}",
        ) from exc
    text = parsed.text

    chunk_stats: dict[str, Any] = {}
    try:
        chunks = build_chunks(
            text,
            plan,
            session_id=f"knowledge_item:{knowledge_item_id}",
            stats=chunk_stats,
        )
    except Exception as exc:
        logger.exception("parse-preview: chunking failed for %s", knowledge_item_id)
        raise error_response(
            ErrorCode.INVALID_REQUEST,
            detail=f"文档分块失败：{exc or type(exc).__name__}",
        ) from exc
    if chunk_stats.get("truncated"):
        raise error_response(
            ErrorCode.INVALID_REQUEST,
            detail=(
                f"文档分块数量超过上限 {chunk_stats.get('max_chunks', '')}，"
                "请增大分块大小或拆分文件后重新上传"
            ),
        )
    limit = opts.limit
    return {
        "total": len(chunks),
        "truncated": len(chunks) > limit,
        "textLength": len(text),
        "chunkSize": plan.chunk_size,
        "overlap": plan.overlap,
        "chunkCondition": plan.chunk_condition,
        "processingMode": plan.processing_mode,
        "parseEngine": parsed.parse_engine,
        "chunks": [
            {
                "index": index,
                "text": chunk.text,
                "tags": list(chunk.tags),
                "metadata": {
                    **dict(chunk.metadata or {}),
                    "parse_engine": parsed.parse_engine,
                },
                "length": len(chunk.text),
            }
            for index, chunk in enumerate(chunks[:limit])
        ],
    }


@router.get("/api/knowledge-items/progress/batch")
async def get_knowledge_item_progress_batch(
    request: Request,
    ids: str = Query(default="", description="逗号分隔的知识条目编号"),
) -> Any:
    """一次返回多个知识条目的索引进度，只含当前用户拥有的知识条目。"""
    knowledge_item_ids = list(dict.fromkeys(item for item in ids.split(",") if item))[:100]
    if not knowledge_item_ids:
        return {"progress": {}}
    user_id = get_user_id(request)
    owned = set(await list_owned_knowledge_item_ids(user_id, knowledge_item_ids))
    if not owned:
        return {"progress": {}}
    from repository.index_progress import get_index_progress_batch

    stored = await get_index_progress_batch(
        [knowledge_item_id for knowledge_item_id in knowledge_item_ids if knowledge_item_id in owned]
    )
    return {
        "progress": {
            knowledge_item_id: stored.get(knowledge_item_id, {"stage": None})
            for knowledge_item_id in knowledge_item_ids
            if knowledge_item_id in owned
        }
    }


@router.get("/api/knowledge-items/{knowledge_item_id}/progress")
async def get_knowledge_item_progress(knowledge_item_id: str, request: Request) -> Any:
    """获取资源的索引进度。"""
    user_id = get_user_id(request)
    knowledge_item = await get_knowledge_item_for_user(knowledge_item_id, user_id)
    if knowledge_item is None:
        raise error_response(ErrorCode.KNOWLEDGE_ITEM_NOT_FOUND, detail="知识条目不存在")

    from repository.index_progress import get_index_progress

    progress = await get_index_progress(knowledge_item_id)
    if progress is None:
        return {"stage": None}
    return progress


@router.get("/api/knowledge-items/{knowledge_item_id}/export")
async def export_knowledge_item_chunks(knowledge_item_id: str, request: Request) -> Any:
    """导出全部分块为 XLSX（q/a 两列，对齐 FastGPT 的导出分块按钮）。"""
    user_id = get_user_id(request)
    knowledge_item = await get_knowledge_item_for_user(knowledge_item_id, user_id)
    if knowledge_item is None:
        raise error_response(ErrorCode.KNOWLEDGE_ITEM_NOT_FOUND, detail="知识条目不存在")

    from rag.rag_chunk_export import build_chunks_xlsx
    from rag.rag_store import PgVectorStore

    store = PgVectorStore()
    rows: list[tuple[str, str]] = []
    offset = 0
    while len(rows) < 50_000:
        batch = await store.list_knowledge_item_chunks(
            knowledge_item_id, user_id, limit=1000, offset=offset
        )
        if not batch:
            break
        for chunk in batch:
            metadata = chunk.get("metadata") or {}
            original = metadata.get("original_text") if isinstance(metadata, dict) else None
            text = (
                original
                if isinstance(original, str) and original.strip()
                else str(chunk.get("text") or "")
            )
            rows.append((text, ""))
        offset += len(batch)
        if len(batch) < 1000:
            break

    filename = f"{Path(knowledge_item.name).stem or 'chunks'}.xlsx"
    return Response(
        content=build_chunks_xlsx(rows),
        media_type="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        headers={
            "Content-Disposition": (
                f"attachment; filename=chunks.xlsx; filename*=UTF-8''"
                f"{urllib.parse.quote(filename)}"
            )
        },
    )


@router.get("/api/knowledge-items/{knowledge_item_id}/chunks", response_model=list[KnowledgeItemChunkOut])
async def get_knowledge_item_chunks(
    knowledge_item_id: str,
    request: Request,
    limit: int = Query(default=200, ge=1, le=1000),
    offset: int = Query(default=0, ge=0),
) -> Any:
    """按原文顺序分页列出资源的向量分块以供预览（限定所有者）。"""
    user_id = get_user_id(request)
    knowledge_item = await get_knowledge_item_for_user(knowledge_item_id, user_id)
    if knowledge_item is None:
        raise error_response(ErrorCode.KNOWLEDGE_ITEM_NOT_FOUND, detail="知识条目不存在")

    from rag.rag_store import PgVectorStore

    return await PgVectorStore().list_knowledge_item_chunks(
        knowledge_item_id, user_id, limit=limit, offset=offset
    )


async def _sync_manual_chunk_index_state(
    knowledge_item_id: str, user_id: str
) -> None:
    """人工增删分块后同步条目的索引终态。

    - 仍有分块：条目可被检索，标记为已索引并清除历史错误；
    - 分块清零：条目不再可检索，回退为待索引，避免列表继续展示“已索引”。
    """
    from rag.rag_store import PgVectorStore
    from repository.knowledge_items import set_knowledge_item_index_result

    count = await PgVectorStore().count_knowledge_item_chunks(
        knowledge_item_id, user_id
    )
    if count > 0:
        await set_knowledge_item_index_result(knowledge_item_id, True, None)
    else:
        await set_knowledge_item_index_result(knowledge_item_id, False, None)


@router.post("/api/knowledge-items/{knowledge_item_id}/chunks", response_model=KnowledgeItemChunkOut, status_code=201)
async def add_knowledge_item_chunk(knowledge_item_id: str, req: ChunkTextIn, request: Request) -> Any:
    """手动追加人工精选分块（使用 KB 绑定的模型嵌入）。"""
    user_id = get_user_id(request)
    knowledge_item = await get_knowledge_item_for_user(knowledge_item_id, user_id)
    if knowledge_item is None:
        raise error_response(ErrorCode.KNOWLEDGE_ITEM_NOT_FOUND, detail="知识条目不存在")
    if getattr(knowledge_item, "knowledge_item_type", "document") != "document":
        raise error_response(ErrorCode.INVALID_REQUEST, detail="仅文档类知识条目可管理分块")

    from rag.rag_store import PgVectorStore

    try:
        embeddings, model = await _embed_for_knowledge_item(knowledge_item, [req.text.strip()])
    except (RuntimeError, ValueError) as e:
        raise error_response(ErrorCode.INVALID_REQUEST, detail=str(e)) from e
    store: PgVectorStore = PgVectorStore()
    chunk_id = await store.add_manual_chunk(
        knowledge_item_id,
        user_id,
        req.text.strip(),
        embeddings[0],
        model,
        knowledge_item_name=knowledge_item.name,
    )
    await _sync_manual_chunk_index_state(knowledge_item_id, user_id)
    logger.info(
        "Manual chunk added | user=%s | knowledge_item=%s | chunk=%s", user_id, knowledge_item_id, chunk_id
    )
    return KnowledgeItemChunkOut(
        id=chunk_id, enabled=True, text=req.text.strip(), metadata={"manual": True}
    )


@router.patch(
    "/api/knowledge-items/{knowledge_item_id}/chunks/{chunk_id}", response_model=KnowledgeItemChunkOut
)
async def edit_knowledge_item_chunk(
    knowledge_item_id: str, chunk_id: str, req: ChunkTextIn, request: Request
) -> Any:
    """就地改写分块文本并重新嵌入。"""
    user_id = get_user_id(request)
    knowledge_item = await get_knowledge_item_for_user(knowledge_item_id, user_id)
    if knowledge_item is None:
        raise error_response(ErrorCode.KNOWLEDGE_ITEM_NOT_FOUND, detail="知识条目不存在")

    from rag.rag_store import PgVectorStore

    try:
        embeddings, model = await _embed_for_knowledge_item(knowledge_item, [req.text.strip()])
    except (RuntimeError, ValueError) as e:
        raise error_response(ErrorCode.INVALID_REQUEST, detail=str(e)) from e
    new_id = await PgVectorStore().update_chunk_text(
        chunk_id, knowledge_item_id, user_id, req.text.strip(), embeddings[0], model
    )
    if new_id is None:
        raise error_response(ErrorCode.CHUNK_NOT_FOUND, detail="chunk 不存在")
    await _sync_manual_chunk_index_state(knowledge_item_id, user_id)
    logger.info(
        "Chunk edited | user=%s | knowledge_item=%s | chunk=%s -> %s",
        user_id, knowledge_item_id, chunk_id, new_id,
    )
    return KnowledgeItemChunkOut(id=new_id, text=req.text.strip(), metadata={})


@router.delete("/api/knowledge-items/{knowledge_item_id}/chunks/{chunk_id}")
async def delete_knowledge_item_chunk(
    knowledge_item_id: str, chunk_id: str, request: Request
) -> Any:
    """硬删除单个精选分块。"""
    user_id = get_user_id(request)
    knowledge_item = await get_knowledge_item_for_user(knowledge_item_id, user_id)
    if knowledge_item is None:
        raise error_response(ErrorCode.KNOWLEDGE_ITEM_NOT_FOUND, detail="知识条目不存在")

    from rag.rag_store import PgVectorStore

    ok = await PgVectorStore().delete_chunk(chunk_id, knowledge_item_id, user_id)
    if not ok:
        raise error_response(ErrorCode.CHUNK_NOT_FOUND, detail="chunk 不存在")
    await _sync_manual_chunk_index_state(knowledge_item_id, user_id)
    return {"deleted": True}


@router.post("/api/knowledge-items/{knowledge_item_id}/chunks/{chunk_id}/toggle")
async def toggle_knowledge_item_chunk(
    knowledge_item_id: str, chunk_id: str, req: ChunkToggleIn, request: Request
) -> Any:
    """软禁用/启用单个分块（禁用后不参与检索）。"""
    user_id = get_user_id(request)
    knowledge_item = await get_knowledge_item_for_user(knowledge_item_id, user_id)
    if knowledge_item is None:
        raise error_response(ErrorCode.KNOWLEDGE_ITEM_NOT_FOUND, detail="知识条目不存在")

    from rag.rag_store import PgVectorStore

    ok = await PgVectorStore().set_chunk_enabled(
        chunk_id, knowledge_item_id, user_id, req.enabled
    )
    if not ok:
        raise error_response(ErrorCode.CHUNK_NOT_FOUND, detail="chunk 不存在")
    return {"enabled": req.enabled}


@router.get("/api/knowledge-items/{knowledge_item_id}/content")
async def get_knowledge_item_content(knowledge_item_id: str, request: Request) -> Any:
    """返回原始文件内容以供预览（限定所有者，已截断）。"""
    user_id = get_user_id(request)
    knowledge_item = await get_knowledge_item_for_user(knowledge_item_id, user_id)
    if knowledge_item is None:
        raise error_response(ErrorCode.KNOWLEDGE_ITEM_NOT_FOUND, detail="知识条目不存在")
    storage_path = getattr(knowledge_item, "storage_path", None)
    if not storage_path or not Path(storage_path).exists():
        raise error_response(ErrorCode.KNOWLEDGE_ITEM_NOT_FOUND, detail="文件不存在")
    # 图片走 /file 直显，不在此提取文本；避免二进制按 utf-8 误读为乱码
    if knowledge_item.knowledge_item_type == "image":
        return {"content": "", "truncated": False, "knowledgeItemType": knowledge_item.knowledge_item_type}
    try:
        from rag.rag_document_parse import parse_document_text
        from rag.rag_index_config import apply_plan_overrides, resolve_index_plan
        from repository.knowledge_bases import get_kb

        kb_id = getattr(knowledge_item, "knowledge_base_id", None)
        kb = await get_kb(kb_id, user_id) if kb_id else None
        plan = apply_plan_overrides(
            resolve_index_plan(getattr(kb, "parser_config", None) if kb else None),
            getattr(knowledge_item, "parse_config", None),
        )
        parsed = await parse_document_text(storage_path, user_id, plan)
        text = parsed.text
        truncated = False
        if len(text) > 20000:
            text = text[:20000]
            truncated = True
        return {
            "content": text,
            "truncated": truncated,
            "parseEngine": parsed.parse_engine,
            "knowledgeItemType": knowledge_item.knowledge_item_type,
        }
    except Exception as e:
        logger.warning("extract failed for %s: %s", knowledge_item_id, e)
        raise error_response(ErrorCode.INTERNAL_ERROR, detail="文件解析失败") from e


@router.get("/api/knowledge-items/{knowledge_item_id}/file")
async def get_knowledge_item_file(
    knowledge_item_id: str,
    request: Request,
    inline: bool = Query(False, description="是否以内联方式返回，供浏览器直接渲染预览"),
) -> Any:
    """提供原始资源文件以供预览/下载（限定所有者）。

    默认 attachment 触发下载；`inline=1` 仅在浏览器可安全渲染的类型（PDF、位图）
    下改为 inline，供原文预览内嵌显示。HTML/SVG 等可执行内容一律保持下载，避免 XSS。
    """
    user_id = get_user_id(request)
    knowledge_item = await get_knowledge_item_for_user(knowledge_item_id, user_id)
    if knowledge_item is None:
        raise error_response(ErrorCode.KNOWLEDGE_ITEM_NOT_FOUND, detail="知识条目不存在")
    storage_path = getattr(knowledge_item, "storage_path", None)
    if not storage_path or not Path(storage_path).exists():
        raise error_response(ErrorCode.KNOWLEDGE_ITEM_NOT_FOUND, detail="文件不存在")
    import mimetypes

    media_type, _ = mimetypes.guess_type(knowledge_item.name)
    media_type = media_type or "application/octet-stream"
    disposition = "inline" if inline and media_type in INLINE_SAFE_MEDIA_TYPES else "attachment"
    return FileResponse(
        storage_path,
        filename=knowledge_item.name,
        media_type=media_type,
        content_disposition_type=disposition,
    )


@router.post("/api/knowledge-items/{knowledge_item_id}/touch", response_model=KnowledgeItem)
async def touch_knowledge_item(knowledge_item_id: str, request: Request) -> Any:
    """显式点击埋点：增加次数并刷新最近点击，返回更新后知识条目（供前端乐观对账）."""
    user_id = get_user_id(request)
    knowledge_item = await get_knowledge_item_for_user(knowledge_item_id, user_id)
    if knowledge_item is None:
        raise error_response(ErrorCode.KNOWLEDGE_ITEM_NOT_FOUND, detail="知识条目不存在")
    await increment_knowledge_item_usage(knowledge_item_id)
    # 重新读取以拿到最新的 updated_at/usage_count
    knowledge_item = await get_knowledge_item_for_user(knowledge_item_id, user_id)
    if knowledge_item is None:
        raise error_response(ErrorCode.KNOWLEDGE_ITEM_NOT_FOUND, detail="知识条目不存在")
    counts = await _chunk_counts_for([knowledge_item.id])
    return _to_item(knowledge_item, counts.get(knowledge_item.id, 0 if knowledge_item.indexed else 0))


@router.post("/api/knowledge-items/{knowledge_item_id}/retry-index")
async def retry_index_knowledge_item(knowledge_item_id: str, request: Request) -> Any:
    """通过重置 indexed 标志并重新排队来重试失败资源的索引。"""
    user_id = get_user_id(request)
    knowledge_item = await get_knowledge_item_for_user(knowledge_item_id, user_id)
    if knowledge_item is None:
        raise error_response(ErrorCode.KNOWLEDGE_ITEM_NOT_FOUND, detail="知识条目不存在")
    if knowledge_item.knowledge_item_type != "document":
        raise error_response(ErrorCode.INVALID_REQUEST, detail="仅文档类知识条目可索引")
    if not knowledge_item.knowledge_base_id:
        raise error_response(ErrorCode.INVALID_REQUEST, detail="请先将知识条目分配到知识库")

    overrides = await _resolve_parse_overrides(knowledge_item, user_id, None)
    # 先清旧错误/退避再入队，失败则回滚到原快照：既避免覆盖 worker 新写入的
    # 失败原因，也不制造「已清空但没任务」的假状态。
    task = await _prepare_and_enqueue_index_task(knowledge_item_id, user_id, overrides)

    logger.info(
        "KnowledgeItem re-index retry queued | user=%s | knowledge_item=%s | task=%s",
        user_id,
        knowledge_item_id,
        getattr(task, "id", None),
    )
    return {"retrying": True}


@router.post("/api/knowledge-items/{knowledge_item_id}/chunks/batch-qa", status_code=201)
async def add_qa_chunks(knowledge_item_id: str, req: ChunkBatchQAIn, request: Request) -> Any:
    """批量导入人工精选的问答对作为分块（每对一个分块）。

    问题存放在 metadata 中用于结构化展示；文本按 "question\nanswer" 嵌入，
    使查询能匹配任一侧。适用于未建立索引的资源——QA 摄取不依赖文档解析。
    """
    user_id = get_user_id(request)
    knowledge_item = await get_knowledge_item_for_user(knowledge_item_id, user_id)
    if knowledge_item is None:
        raise error_response(ErrorCode.KNOWLEDGE_ITEM_NOT_FOUND, detail="知识条目不存在")
    if getattr(knowledge_item, "knowledge_item_type", "document") != "document":
        raise error_response(ErrorCode.INVALID_REQUEST, detail="仅文档类知识条目可管理分块")

    from rag.rag_store import PgVectorStore

    texts = [f"{p.question.strip()}\n{p.answer.strip()}" for p in req.pairs]
    try:
        embeddings, model = await _embed_for_knowledge_item(knowledge_item, texts)
    except (RuntimeError, ValueError) as e:
        raise error_response(ErrorCode.INVALID_REQUEST, detail=str(e)) from e

    store: PgVectorStore = PgVectorStore()
    ids = []
    for pair, emb in zip(req.pairs, embeddings, strict=True):
        cid = await store.add_manual_chunk(
            knowledge_item_id,
            user_id,
            f"{pair.question.strip()}\n{pair.answer.strip()}",
            emb,
            model,
            knowledge_item_name=knowledge_item.name,
            extra_metadata={"qa": True, "question": pair.question.strip()},
        )
        ids.append(cid)
    await _sync_manual_chunk_index_state(knowledge_item_id, user_id)
    logger.info(
        "QA chunks imported | user=%s | knowledge_item=%s | n=%d", user_id, knowledge_item_id, len(ids)
    )
    return {"created": len(ids)}


@router.get("/api/knowledge-items/{knowledge_item_id}", response_model=KnowledgeItem)
async def get_knowledge_item_detail(knowledge_item_id: str, request: Request) -> Any:
    """获取单个知识条目详情（含分块数）——资源详情页的数据源。

    放在所有静态子路由（/progress/batch、/chunks 等）之后注册，
    避免 ``{knowledge_item_id}`` 路径参数吞噬这些固定路径。
    """
    user_id = get_user_id(request)
    item = await get_knowledge_item_for_user(knowledge_item_id, user_id)
    if item is None:
        raise error_response(ErrorCode.KNOWLEDGE_ITEM_NOT_FOUND, detail="知识条目不存在")
    counts = await _chunk_counts_for([knowledge_item_id])
    return _to_item(item, counts.get(knowledge_item_id, 0))
