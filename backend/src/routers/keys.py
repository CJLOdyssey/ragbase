"""企业级 API Key 管理路由。

安全不变式：
  - 密钥绝不返回明文——所有响应均显示掩码版本
  - 从客户端视角看，密钥存储是只写的
  - 解密仅发生在 Celery 任务内部，绝不在 API 处理函数中
  - 所有密钥变更都在 INFO 级别记录审计日志
"""

from datetime import date
from typing import Any

from auth import get_user_id
from core.audit import log_audit
from core.error_codes import ErrorCode, error_response
from core.infra.logging_config import get_logger
from domain.capabilities import VALID, validate_capabilities
from domain.validation import validate_base_url, validate_model_params
from fastapi import APIRouter, Query, Request
from pydantic import BaseModel, Field, field_validator
from repository import (
    create_api_key,
    delete_api_key,
    fetch_models_for_provider,
    get_api_keys,
    get_key_usage_daily,
    test_api_key_connection,
    update_api_key,
)
from repository.keys_crud_core import (
    DuplicateModelError,
    mask_api_key_status,
    set_model_enabled,
)

from routers.providers import PROVIDERS

logger = get_logger(__name__)
router = APIRouter(tags=["keys"])


def _derive_display_name(
    provider: str,
    explicit: str | None,
    existing: list[dict[str, Any]],
) -> str:
    """为未命名的密钥生成稳定显示名：供应商中文名，同名追加 -2/-3。

    名字只用于界面辨识与审计，不参与任何业务路由。
    """
    named = explicit.strip() if explicit else ""
    if named:
        return named
    base = PROVIDERS.get(provider, {}).get("name") or provider.title() or "API Key"
    used = {str(key.get("label") or "").strip() for key in existing}
    if base not in used:
        return base
    index = 2
    while f"{base}-{index}" in used:
        index += 1
    return f"{base}-{index}"


def _audit_name(key: dict[str, Any]) -> str:
    """审计主体优先用显示名，缺失时回退到掩码，避免写成空串。"""
    return (
        str(key.get("label") or "").strip()
        or str(key.get("key_masked") or "").strip()
        or str(key.get("id") or "")
        or "未命名密钥"
    )


class ModelAdvancedConfig(BaseModel):
    """单个模型的高级配置：能力、上下文上限与调用参数。"""

    caps: list[str] = Field(default_factory=list)
    context: dict[str, str] = Field(default_factory=dict)
    params: dict[str, str] = Field(default_factory=dict)
    enabled: bool = True

    @field_validator("caps")
    @classmethod
    def _check_advanced_caps(cls, v: list[str]) -> list[str]:
        allowed = {"tools", "vision", "reasoning"}
        unknown = [cap for cap in v if cap not in allowed]
        if unknown:
            raise ValueError(f"未知高级能力: {', '.join(unknown)}")
        return v

    @field_validator("context")
    @classmethod
    def _check_context(cls, v: dict[str, str]) -> dict[str, str]:
        unknown = set(v) - {"input", "output"}
        if unknown:
            raise ValueError(f"未知上下文键: {', '.join(sorted(unknown))}")
        return v

    @field_validator("params")
    @classmethod
    def _check_params(cls, v: dict[str, str]) -> dict[str, str]:
        return validate_model_params(v) or {}


class KeyCreateRequest(BaseModel):
    provider: str = Field(..., min_length=1, max_length=32, pattern=r"^[a-z_]+$")
    capabilities: list[str] = Field(default_factory=lambda: ["llm"])
    # 显示名可选：缺失时由服务端按供应商生成，前端不再要求用户填写。
    label: str | None = Field(default=None, max_length=64)
    api_key: str = Field(
        ..., min_length=1, description="Plaintext API key — encrypted before storage"
    )
    base_url: str | None = None
    models: list[str] = Field(default_factory=list)
    model_types: dict[str, str] | None = None
    advanced_config: dict[str, ModelAdvancedConfig] | None = None
    is_default: bool = False

    @field_validator("capabilities")
    @classmethod
    def _check_caps(cls, v: list[str]) -> list[str]:
        err = validate_capabilities(v)
        if err:
            raise ValueError(err)
        return v

    @field_validator("base_url")
    @classmethod
    def _check_base_url(cls, v: str | None) -> str | None:
        return validate_base_url(v)

    @field_validator("model_types")
    @classmethod
    def _check_model_types(cls, v: dict[str, str] | None) -> dict[str, str] | None:
        if v is None:
            return v
        for value in v.values():
            if value not in VALID:
                raise ValueError(f"未知模型类型: {value}")
        return v


class KeyUpdateRequest(BaseModel):
    capabilities: list[str] | None = Field(default=None)
    label: str | None = Field(default=None, max_length=64)
    api_key: str | None = Field(default=None, description="New plaintext key (optional)")
    base_url: str | None = None
    models: list[str] | None = None
    model_types: dict[str, str] | None = None
    advanced_config: dict[str, ModelAdvancedConfig] | None = None
    is_active: bool | None = None
    is_default: bool | None = None

    @field_validator("capabilities")
    @classmethod
    def _check_caps(cls, v: list[str] | None) -> list[str] | None:
        if v is None:
            return v
        err = validate_capabilities(v)
        if err:
            raise ValueError(err)
        return v

    @field_validator("base_url")
    @classmethod
    def _check_base_url(cls, v: str | None) -> str | None:
        return validate_base_url(v)

    @field_validator("model_types")
    @classmethod
    def _check_model_types(cls, v: dict[str, str] | None) -> dict[str, str] | None:
        if v is None:
            return v
        for value in v.values():
            if value not in VALID:
                raise ValueError(f"未知模型类型: {value}")
        return v


class FetchModelsRequest(BaseModel):
    api_key: str = Field(..., min_length=1)
    base_url: str | None = None
    provider: str = Field(default="custom")

    @field_validator("base_url")
    @classmethod
    def _check_base_url(cls, v: str | None) -> str | None:
        return validate_base_url(v)


class ModelStatusRequest(BaseModel):
    """模型列表行内启停请求。"""

    model: str = Field(..., min_length=1, max_length=200)
    enabled: bool


class KeyResponse(BaseModel):
    id: str
    provider: str
    capabilities: list[str]
    model_types: dict[str, str] | None = None
    advanced_config: dict[str, ModelAdvancedConfig] | None = None
    label: str
    key_masked: str
    base_url: str | None
    models: list[str]
    is_active: bool
    is_default: bool
    status: str = "ok"
    decryption_error: bool = False
    last_used_at: str | None
    created_at: str | None


# ── CRUD 路由 ──────────────────────────────────────────────────────────────


def _advanced_payload(
    value: dict[str, ModelAdvancedConfig] | None,
) -> dict[str, dict[str, Any]] | None:
    """把请求中的嵌套模型转成可写入 JSONB 的普通字典。"""
    if value is None:
        return None
    return {
        model: cfg.model_dump() if isinstance(cfg, BaseModel) else dict(cfg)
        for model, cfg in value.items()
    }


@router.get("/api/keys", response_model=list[KeyResponse])
async def list_keys(request: Request) -> Any:
    """列出已认证用户的所有 API Key。Key 均经过脱敏。"""
    user_id = get_user_id(request)
    try:
        keys = await get_api_keys(user_id)
        return [
            KeyResponse(
                id=k["id"],
                provider=k["provider"],
                capabilities=k.get("capabilities", ["llm"]),
                model_types=k.get("model_types"),
                advanced_config=k.get("advanced_config"),
                label=k["label"],
                key_masked=k["key_masked"],
                base_url=k["base_url"],
                models=k["models"],
                is_active=k["is_active"],
                is_default=k["is_default"],
                status=k.get("status", "ok"),
                decryption_error=k.get("decryption_error", False),
                last_used_at=k["last_used_at"],
                created_at=k["created_at"],
            )
            for k in keys
        ]
    except Exception as e:
        logger.error("Error listing keys for user %s: %s", user_id, e, exc_info=True)
        raise error_response(ErrorCode.INTERNAL_ERROR) from e


@router.post("/api/keys", status_code=201, response_model=KeyResponse)
async def add_key(req: KeyCreateRequest, request: Request) -> Any:
    """保存新的 API Key 和用户明确选择的模型，不自动写入供应商全量模型。"""
    user_id = get_user_id(request)
    try:
        existing = await get_api_keys(user_id)
    except Exception as e:
        logger.error("Error listing keys for user %s: %s", user_id, e, exc_info=True)
        raise error_response(ErrorCode.INTERNAL_ERROR) from e
    label = _derive_display_name(req.provider, req.label, existing)
    logger.info(
        "Key creation requested | user=%s | provider=%s | label=%s",
        user_id,
        req.provider,
        label,
    )

    try:
        obj = await create_api_key(
            user_id=user_id,
            provider=req.provider,
            capabilities=req.capabilities,
            label=label,
            plaintext_key=req.api_key,
            base_url=req.base_url,
            models=req.models,
            model_types=req.model_types,
            advanced_config=_advanced_payload(req.advanced_config),
            is_default=req.is_default,
        )
    except DuplicateModelError as exc:
        raise error_response(
            ErrorCode.KEY_MODEL_DUPLICATE,
            detail=f"该供应商下模型「{', '.join(exc.models)}」已存在，请编辑现有模型或更换供应商",
        ) from exc

    await log_audit("create", "api_key", _audit_name({"label": obj.label, "id": obj.id}), "创建成功")

    key_masked, decryption_error = mask_api_key_status(obj.encrypted_key)
    if decryption_error:
        logger.warning("API key decryption failed | key=%s | user=%s", obj.id, user_id)
    return KeyResponse(
        id=obj.id,
        provider=obj.provider,
        capabilities=obj.capabilities,
        model_types=obj.model_types,
        advanced_config=obj.advanced_config,
        label=obj.label,
        key_masked=key_masked,
        base_url=obj.base_url,
        models=req.models,
        is_active=obj.is_active,
        is_default=obj.is_default,
        status="decrypt_failed" if decryption_error else "ok",
        decryption_error=decryption_error,
        last_used_at=obj.last_used_at.isoformat() if obj.last_used_at else None,
        created_at=obj.created_at.isoformat() if obj.created_at else None,
    )


@router.put("/api/keys/{key_id}", response_model=KeyResponse)
async def edit_key(key_id: str, req: KeyUpdateRequest, request: Request) -> Any:
    """更新 API Key 和模型列表，不自动用供应商全量模型覆盖用户选择。"""
    user_id = get_user_id(request)
    # 空白名称视为“不改名”，避免把历史名称覆盖成空串（审计主体不能为空）。
    label = req.label.strip() if isinstance(req.label, str) else None
    # 先记下更新前的整条记录，仅用于审计详情；读取失败不影响主流程。
    previous: dict[str, Any] | None = None
    previous_models: set[str] = set()
    try:
        previous = next(
            (k for k in await get_api_keys(user_id) if k["id"] == key_id), None
        )
        if previous:
            previous_models = set(previous.get("models") or [])
    except Exception as e:  # noqa: BLE001 — 审计细节读失败只记日志，不得阻断编辑主流程
        logger.warning("Read keys before edit failed | key=%s: %s", key_id, e)
    try:
        result = await update_api_key(
            key_id=key_id,
            user_id=user_id,
            capabilities=req.capabilities,
            label=label or None,
            plaintext_key=req.api_key,
            base_url=req.base_url,
            models=req.models,
            model_types=req.model_types,
            advanced_config=_advanced_payload(req.advanced_config),
            is_active=req.is_active,
            is_default=req.is_default,
        )
    except DuplicateModelError as exc:
        raise error_response(
            ErrorCode.KEY_MODEL_DUPLICATE,
            detail=f"该供应商下模型「{', '.join(exc.models)}」已存在，请编辑现有模型或更换供应商",
        ) from exc
    if not result:
        raise error_response(ErrorCode.KEY_NOT_FOUND, detail="密钥不存在或无权访问")

    # 重新读一次完整记录：update_api_key 的返回值不带模型列表与时间戳，
    # 直接拿列表口径的数据回填，响应与 GET /api/keys 完全一致，
    # 顺带让「只改名称 / 只切启停」也能写出准确的审计详情。
    after: dict[str, Any] | None = None
    try:
        after = next(
            (k for k in await get_api_keys(user_id) if k["id"] == key_id), None
        )
    except Exception as e:  # noqa: BLE001 — 回填读失败退回更新结果，不得让编辑 500
        logger.warning("Read keys after edit failed | key=%s: %s", key_id, e)

    details: list[str] = []
    if previous and after and (previous.get("label") or "") != (
        after.get("label") or ""
    ):
        details.append(
            f"密钥名称「{previous.get('label') or '未命名'}」→"
            f"「{after.get('label') or '未命名'}」"
        )
    # 只在请求显式提交了模型列表时才比较增删，避免「只改名」被误记成移除模型。
    if req.models is not None:
        after_models = (after or {}).get("models") or []
        after_set = set(after_models)
        removed = sorted(previous_models - after_set)
        added = sorted(after_set - previous_models)
        if removed:
            details.append(f"移除模型 {', '.join(removed)}")
        if added:
            details.append(f"新增模型 {', '.join(added)}")
    if req.is_active is not None and after is not None:
        details.append("密钥启用" if after.get("is_active") else "密钥禁用")

    await log_audit(
        "update",
        "api_key",
        _audit_name(after or result),
        "；".join(details) if details else "更新成功",
    )
    source = after or result
    return KeyResponse(
        id=source["id"],
        provider=source["provider"],
        capabilities=source.get("capabilities", ["llm"]),
        model_types=source.get("model_types"),
        advanced_config=source.get("advanced_config"),
        label=source["label"],
        key_masked=source["key_masked"],
        base_url=source.get("base_url"),
        models=source.get("models") or (req.models or []),
        is_active=source["is_active"],
        is_default=source["is_default"],
        status=source.get("status", "ok"),
        decryption_error=source.get("decryption_error", False),
        last_used_at=source.get("last_used_at"),
        created_at=source.get("created_at"),
    )


@router.patch("/api/keys/{key_id}/models/status")
async def update_model_status(
    key_id: str, req: ModelStatusRequest, request: Request
) -> Any:
    """仅切换单个模型的启用状态，不改动其他模型配置。"""
    user_id = get_user_id(request)
    result = await set_model_enabled(
        key_id,
        user_id,
        req.model.strip(),
        req.enabled,
    )
    if not result:
        raise error_response(
            ErrorCode.KEY_NOT_FOUND,
            detail="模型不存在或无权访问",
        )
    await log_audit(
        "update",
        "api_key",
        _audit_name(result),
        f"模型 {result['model']} 状态更新为 {'启用' if result['enabled'] else '禁用'}",
    )
    return {
        "id": result["id"],
        "model": result["model"],
        "enabled": result["enabled"],
        "advanced_config": result["advanced_config"],
    }


@router.delete("/api/keys/{key_id}")
async def remove_key(key_id: str, request: Request) -> Any:
    """删除 API Key。此操作不可逆 —— 加密后的 Key 将被永久移除。"""
    user_id = get_user_id(request)
    # 删除前先取出标签
    keys = await get_api_keys(user_id)
    target = next((k for k in keys if k["id"] == key_id), None)
    key_label = _audit_name(target) if target else key_id
    deleted = await delete_api_key(key_id, user_id)
    if not deleted:
        raise error_response(ErrorCode.KEY_NOT_FOUND, detail="密钥不存在或无权访问")
    await log_audit("delete", "api_key", key_label, "删除成功")
    logger.info("Key deleted | user=%s | key_id=%s", user_id, key_id)
    return {"status": "deleted", "id": key_id}


@router.post("/api/keys/{key_id}/test")
async def test_key_connection(
    key_id: str, request: Request, model: str | None = None
) -> Any:
    """测试已存储 Key 的连通性。传入 model 时只校验该模型。"""
    user_id = get_user_id(request)
    result = await test_api_key_connection(key_id, user_id, model)
    if result.get("success"):
        return {"success": True, "message": result.get("message", "连接成功")}
    return {"success": False, "message": result.get("message", "连接失败")}


@router.post("/api/keys/{key_id}/fetch-models")
async def fetch_models_from_key(key_id: str, request: Request) -> Any:
    """用已存储的 Key 重新拉取供应商模型列表，不返回明文 Key。"""
    user_id = get_user_id(request)
    result = await test_api_key_connection(key_id, user_id)
    if result.get("success"):
        return {
            "success": True,
            "models": result.get("models", []),
            "types": result.get("types", {}),
        }
    return {
        "success": False,
        "models": [],
        "types": {},
        "message": result.get("message", "连接失败"),
    }


@router.post("/api/keys/fetch-models")
async def fetch_models_from_provider(req: FetchModelsRequest) -> Any:
    """从提供商的 API 获取可用模型，无需保存 Key。"""
    result = await fetch_models_for_provider(
        req.provider, req.api_key, req.base_url
    )
    if result.get("success"):
        return {
            "success": True,
            "models": result.get("models", []),
            "types": result.get("types", {}),
        }
    logger.warning("Model fetch failed (non-blocking): %s", result.get("message", "unknown"))
    return {"success": False, "models": [], "types": {}, "message": result.get("message", "连接失败")}


@router.get("/api/keys/usage/daily")
async def key_usage_daily(
    request: Request,
    from_date: date = Query(alias="from"),
    to_date: date = Query(alias="to"),
    key_id: str | None = None,
    model: str | None = None,
) -> Any:
    """按日返回调用次数与 token，用于模型中心用量图。

    只读聚合，不写任何用量明细；旧的 /api/keys/usage 汇总接口已移除，
    用量统一由本接口按区间聚合。
    """
    if to_date < from_date:
        raise error_response(ErrorCode.VALIDATION_ERROR, detail="结束日期不能早于开始日期")
    if (to_date - from_date).days > 366:
        raise error_response(ErrorCode.VALIDATION_ERROR, detail="查询区间不能超过 366 天")

    user_id = get_user_id(request)
    try:
        return await get_key_usage_daily(
            user_id,
            from_date=from_date,
            to_date=to_date,
            key_id=key_id or None,
            model=model or None,
        )
    except Exception as e:
        logger.error("Error fetching daily usage for user %s: %s", user_id, e, exc_info=True)
        raise error_response(ErrorCode.INTERNAL_ERROR) from e
