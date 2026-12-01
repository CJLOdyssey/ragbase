"""结构化错误码体系。

格式：``{MODULE}_{3_DIGIT_NUMBER}``（例如 ``TEAM_001``、``AGENT_002``）。

用法::

    from core.error_codes import ErrorCode, error_response

    # 抛出带结构化 JSON 内容的 HTTPException：
    raise error_response(ErrorCode.TEAM_001, detail="「MyTeam」已存在")
    raise error_response(ErrorCode.AGENT_NOT_FOUND, detail="智能体不存在")
"""

from enum import StrEnum

from fastapi import HTTPException
from starlette.status import (
    HTTP_400_BAD_REQUEST,
    HTTP_401_UNAUTHORIZED,
    HTTP_403_FORBIDDEN,
    HTTP_404_NOT_FOUND,
    HTTP_409_CONFLICT,
    HTTP_410_GONE,
    HTTP_413_CONTENT_TOO_LARGE,
    HTTP_415_UNSUPPORTED_MEDIA_TYPE,
    HTTP_423_LOCKED,
    HTTP_429_TOO_MANY_REQUESTS,
    HTTP_500_INTERNAL_SERVER_ERROR,
    HTTP_503_SERVICE_UNAVAILABLE,
)


class ErrorCode(StrEnum):
    """全应用使用的结构化错误码。

    命名约定：``{MODULE}_{MEANING}``。
    ``_001`` = 未找到，``_002`` = 重复/已存在，``_003`` = 约束冲突，
    ``_004`` = 禁止，``_005`` = 创建失败，``_006`` = 生成失败。
    """

    # ── 智能体 ──────────────────────────────────────────────────────────
    AGENT_NOT_FOUND = "AGENT_001"
    AGENT_DUPLICATE = "AGENT_002"
    AGENT_LAST_APPROVER = "AGENT_003"
    AGENT_LAST_ACTIVE = "AGENT_004"
    AGENT_CREATE_FAILED = "AGENT_005"

    # ── 提示词 ─────────────────────────────────────────────────────────
    PROMPT_NOT_FOUND = "PROMPT_001"
    PROMPT_DUPLICATE = "PROMPT_002"

    # ── 工具 ───────────────────────────────────────────────────────────
    TOOL_NOT_FOUND = "TOOL_001"
    TOOL_GENERATE_FAILED = "TOOL_002"

    # ── MCP ──────────────────────────────────────────────────────────
    MCP_NOT_FOUND = "MCP_001"

    # ── 技能 ───────────────────────────────────────────────────────────
    SKILL_NOT_FOUND = "SKILL_001"
    SKILL_GENERATE_FAILED = "SKILL_002"

    # ── 团队 ───────────────────────────────────────────────────────────
    TEAM_CONFLICT = "TEAM_001"
    TEAM_NOT_FOUND = "TEAM_002"
    TEAM_MEMBER_NOT_FOUND = "TEAM_003"

    # ── 密钥 ───────────────────────────────────────────────────────────
    KEY_NOT_FOUND = "KEY_001"
    KEY_INVALID = "KEY_002"

    # ── 资产 ───────────────────────────────────────────────────────────
    ASSET_NOT_FOUND = "ASSET_001"

    # ── 编排 ───────────────────────────────────────────────────────────
    TEMPLATE_NOT_FOUND = "COMPOSE_001"

    # ── 生成 ───────────────────────────────────────────────────────────
    GENERATION_LIMIT = "GEN_001"

    # ── 会话 ───────────────────────────────────────────────────────────
    SESSION_NOT_FOUND = "SESSION_001"
    SESSION_FORBIDDEN = "SESSION_002"

    # ── 附件 ──────────────────────────────────────────────────────────
    ATTACHMENT_NOT_FOUND = "ATTACHMENT_001"
    ATTACHMENT_TOO_LARGE = "ATTACHMENT_002"
    ATTACHMENT_TYPE_INVALID = "ATTACHMENT_003"
    ATTACHMENT_FILE_MISSING = "ATTACHMENT_004"

    # ── 版本 ──────────────────────────────────────────────────────────
    VERSION_NOT_FOUND = "VERSION_001"

    # ── 命令 ──────────────────────────────────────────────────────────
    COMMAND_NOT_FOUND = "COMMAND_001"

    # ── 工作流 ─────────────────────────────────────────────────────────
    WORKFLOW_NOT_FOUND = "WORKFLOW_001"

    # ── 系统团队 ─────────────────────────────────────────────────
    SYSTEM_TEAM_NOT_FOUND = "SYSTEM_TEAM_001"

    # ── 认证 ───────────────────────────────────────────────────────────
    AUTH_UNAUTHORIZED = "AUTH_001"
    AUTH_INSUFFICIENT_ROLE = "AUTH_002"
    AUTH_TOKEN_EXPIRED = "AUTH_003"
    AUTH_EMAIL_EXISTS = "AUTH_004"
    AUTH_USER_NOT_FOUND = "AUTH_005"
    AUTH_ACCOUNT_LOCKED = "AUTH_006"
    AUTH_EMAIL_NOT_VERIFIED = "AUTH_007"
    AUTH_ACCOUNT_DISABLED = "AUTH_008"

    # ── 限流 ────────────────────────────────────────────────
    RATE_LIMITED = "RATE_001"

    # ── 邮件 ───────────────────────────────────────────────────────────
    EMAIL_SEND_FAILED = "EMAIL_001"

    # ── 记忆 ───────────────────────────────────────────────────────────
    MEMORY_NOT_FOUND = "MEMORY_001"

    # ── 运行 ──────────────────────────────────────────────────────────
    RUN_NOT_FOUND = "RUN_001"

    # ── 监控 / 审核队列 ───────────────────────────────────
    REVIEW_NOT_FOUND = "REVIEW_001"

    # ── RAG 分块 ───────────────────────────────────────────────────────
    CHUNK_NOT_FOUND = "CHUNK_001"

    # ── 通用 ───────────────────────────────────────────────────────────
    INTERNAL_ERROR = "GENERAL_001"
    INVALID_REQUEST = "GENERAL_002"
    NOT_FOUND = "GENERAL_003"
    VALIDATION_ERROR = "GENERAL_004"


_STATUS_MAP: dict[ErrorCode, int] = {
    # 400
    ErrorCode.INVALID_REQUEST: HTTP_400_BAD_REQUEST,
    ErrorCode.AGENT_LAST_APPROVER: HTTP_400_BAD_REQUEST,
    ErrorCode.AGENT_LAST_ACTIVE: HTTP_400_BAD_REQUEST,
    ErrorCode.KEY_INVALID: HTTP_400_BAD_REQUEST,
    # 401
    ErrorCode.AUTH_UNAUTHORIZED: HTTP_401_UNAUTHORIZED,
    ErrorCode.AUTH_TOKEN_EXPIRED: HTTP_401_UNAUTHORIZED,
    # 403
    ErrorCode.AUTH_INSUFFICIENT_ROLE: HTTP_403_FORBIDDEN,
    ErrorCode.AUTH_EMAIL_NOT_VERIFIED: HTTP_403_FORBIDDEN,
    ErrorCode.AUTH_ACCOUNT_DISABLED: HTTP_403_FORBIDDEN,
    ErrorCode.SESSION_FORBIDDEN: HTTP_403_FORBIDDEN,
    # 404
    ErrorCode.CHUNK_NOT_FOUND: HTTP_404_NOT_FOUND,
    ErrorCode.AGENT_NOT_FOUND: HTTP_404_NOT_FOUND,
    ErrorCode.PROMPT_NOT_FOUND: HTTP_404_NOT_FOUND,
    ErrorCode.TOOL_NOT_FOUND: HTTP_404_NOT_FOUND,
    ErrorCode.MCP_NOT_FOUND: HTTP_404_NOT_FOUND,
    ErrorCode.SKILL_NOT_FOUND: HTTP_404_NOT_FOUND,
    ErrorCode.TEAM_NOT_FOUND: HTTP_404_NOT_FOUND,
    ErrorCode.TEAM_MEMBER_NOT_FOUND: HTTP_404_NOT_FOUND,
    ErrorCode.KEY_NOT_FOUND: HTTP_404_NOT_FOUND,
    ErrorCode.SESSION_NOT_FOUND: HTTP_404_NOT_FOUND,
    ErrorCode.ATTACHMENT_NOT_FOUND: HTTP_404_NOT_FOUND,
    ErrorCode.VERSION_NOT_FOUND: HTTP_404_NOT_FOUND,
    ErrorCode.COMMAND_NOT_FOUND: HTTP_404_NOT_FOUND,
    ErrorCode.WORKFLOW_NOT_FOUND: HTTP_404_NOT_FOUND,
    ErrorCode.SYSTEM_TEAM_NOT_FOUND: HTTP_404_NOT_FOUND,
    ErrorCode.RUN_NOT_FOUND: HTTP_404_NOT_FOUND,
    ErrorCode.REVIEW_NOT_FOUND: HTTP_404_NOT_FOUND,
    ErrorCode.MEMORY_NOT_FOUND: HTTP_404_NOT_FOUND,
    ErrorCode.AUTH_USER_NOT_FOUND: HTTP_404_NOT_FOUND,
    ErrorCode.NOT_FOUND: HTTP_404_NOT_FOUND,
    ErrorCode.ASSET_NOT_FOUND: HTTP_404_NOT_FOUND,
    ErrorCode.TEMPLATE_NOT_FOUND: HTTP_404_NOT_FOUND,
    # 409
    ErrorCode.TEAM_CONFLICT: HTTP_409_CONFLICT,
    ErrorCode.AGENT_DUPLICATE: HTTP_409_CONFLICT,
    ErrorCode.PROMPT_DUPLICATE: HTTP_409_CONFLICT,
    ErrorCode.AUTH_EMAIL_EXISTS: HTTP_409_CONFLICT,
    # 410
    ErrorCode.ATTACHMENT_FILE_MISSING: HTTP_410_GONE,
    # 413
    ErrorCode.ATTACHMENT_TOO_LARGE: HTTP_413_CONTENT_TOO_LARGE,
    # 415
    ErrorCode.ATTACHMENT_TYPE_INVALID: HTTP_415_UNSUPPORTED_MEDIA_TYPE,
    # 423
    ErrorCode.AUTH_ACCOUNT_LOCKED: HTTP_423_LOCKED,
    # 429
    ErrorCode.GENERATION_LIMIT: HTTP_429_TOO_MANY_REQUESTS,
    ErrorCode.RATE_LIMITED: HTTP_429_TOO_MANY_REQUESTS,
    # 500
    ErrorCode.INTERNAL_ERROR: HTTP_500_INTERNAL_SERVER_ERROR,
    ErrorCode.AGENT_CREATE_FAILED: HTTP_500_INTERNAL_SERVER_ERROR,
    ErrorCode.TOOL_GENERATE_FAILED: HTTP_500_INTERNAL_SERVER_ERROR,
    ErrorCode.SKILL_GENERATE_FAILED: HTTP_500_INTERNAL_SERVER_ERROR,
    # 503
    ErrorCode.EMAIL_SEND_FAILED: HTTP_503_SERVICE_UNAVAILABLE,
}


def error_response(code: ErrorCode, detail: str | None = None) -> HTTPException:
    """返回带结构化 JSON 响应体的 ``HTTPException``。

    Usage::

        raise error_response(ErrorCode.TEAM_CONFLICT, detail="'MyTeam' already exists")
    """
    status = _STATUS_MAP.get(code, HTTP_500_INTERNAL_SERVER_ERROR)
    message = detail or code.name.replace("_", " ").title()
    return HTTPException(
        status_code=status,
        detail={
            "error": {"code": code.value, "message": message},
        },
    )
