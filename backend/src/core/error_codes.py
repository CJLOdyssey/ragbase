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
    HTTP_502_BAD_GATEWAY,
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
    KEY_MODEL_DUPLICATE = "KEY_003"

    # ── 知识条目 ───────────────────────────────────────────────────────────
    KNOWLEDGE_ITEM_NOT_FOUND = "KNOWLEDGE_ITEM_001"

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
    AUTH_PASSWORD_POLICY = "AUTH_009"

    # ── 用户管理 ───────────────────────────────────────────────────────
    USER_NOT_FOUND = "USER_001"
    USER_LAST_ADMIN = "USER_002"
    USER_SELF_ACTION = "USER_003"
    USER_DELETE_BLOCKED = "USER_004"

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

    # ── 音频 ───────────────────────────────────────────────────────────
    AUDIO_KEY_NOT_FOUND = "AUDIO_001"
    AUDIO_MODEL_TYPE_INVALID = "AUDIO_002"
    AUDIO_UPSTREAM_ERROR = "AUDIO_003"
    AUDIO_FILE_TOO_LARGE = "AUDIO_004"
    AUDIO_FILE_TYPE_INVALID = "AUDIO_005"

    # ── 通用 ───────────────────────────────────────────────────────────
    INTERNAL_ERROR = "GENERAL_001"
    INVALID_REQUEST = "GENERAL_002"
    NOT_FOUND = "GENERAL_003"
    VALIDATION_ERROR = "GENERAL_004"


_STATUS_MAP: dict[ErrorCode, int] = {
    # 400
    ErrorCode.INVALID_REQUEST: HTTP_400_BAD_REQUEST,
    ErrorCode.AUDIO_MODEL_TYPE_INVALID: HTTP_400_BAD_REQUEST,
    ErrorCode.AGENT_LAST_APPROVER: HTTP_400_BAD_REQUEST,
    ErrorCode.AGENT_LAST_ACTIVE: HTTP_400_BAD_REQUEST,
    ErrorCode.KEY_INVALID: HTTP_400_BAD_REQUEST,
    ErrorCode.AUTH_PASSWORD_POLICY: HTTP_400_BAD_REQUEST,
    ErrorCode.USER_LAST_ADMIN: HTTP_400_BAD_REQUEST,
    ErrorCode.USER_SELF_ACTION: HTTP_400_BAD_REQUEST,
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
    ErrorCode.AUDIO_KEY_NOT_FOUND: HTTP_404_NOT_FOUND,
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
    ErrorCode.USER_NOT_FOUND: HTTP_404_NOT_FOUND,
    ErrorCode.NOT_FOUND: HTTP_404_NOT_FOUND,
    ErrorCode.KNOWLEDGE_ITEM_NOT_FOUND: HTTP_404_NOT_FOUND,
    ErrorCode.TEMPLATE_NOT_FOUND: HTTP_404_NOT_FOUND,
    # 409
    ErrorCode.TEAM_CONFLICT: HTTP_409_CONFLICT,
    ErrorCode.AGENT_DUPLICATE: HTTP_409_CONFLICT,
    ErrorCode.PROMPT_DUPLICATE: HTTP_409_CONFLICT,
    ErrorCode.AUTH_EMAIL_EXISTS: HTTP_409_CONFLICT,
    ErrorCode.USER_DELETE_BLOCKED: HTTP_409_CONFLICT,
    ErrorCode.KEY_MODEL_DUPLICATE: HTTP_409_CONFLICT,
    # 410
    ErrorCode.ATTACHMENT_FILE_MISSING: HTTP_410_GONE,
    # 413
    ErrorCode.ATTACHMENT_TOO_LARGE: HTTP_413_CONTENT_TOO_LARGE,
    ErrorCode.AUDIO_FILE_TOO_LARGE: HTTP_413_CONTENT_TOO_LARGE,
    # 415
    ErrorCode.ATTACHMENT_TYPE_INVALID: HTTP_415_UNSUPPORTED_MEDIA_TYPE,
    ErrorCode.AUDIO_FILE_TYPE_INVALID: HTTP_415_UNSUPPORTED_MEDIA_TYPE,
    # 502
    ErrorCode.AUDIO_UPSTREAM_ERROR: HTTP_502_BAD_GATEWAY,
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


_DEFAULT_MESSAGES: dict[ErrorCode, str] = {
    ErrorCode.AGENT_NOT_FOUND: "智能体不存在",
    ErrorCode.AGENT_DUPLICATE: "智能体名称已存在",
    ErrorCode.AGENT_LAST_APPROVER: "智能体缺少审批人",
    ErrorCode.AGENT_LAST_ACTIVE: "智能体缺少可用成员",
    ErrorCode.AGENT_CREATE_FAILED: "智能体创建失败",
    ErrorCode.PROMPT_NOT_FOUND: "提示词不存在",
    ErrorCode.PROMPT_DUPLICATE: "提示词名称已存在",
    ErrorCode.TOOL_NOT_FOUND: "工具不存在",
    ErrorCode.TOOL_GENERATE_FAILED: "工具生成失败",
    ErrorCode.MCP_NOT_FOUND: "MCP 服务不存在",
    ErrorCode.SKILL_NOT_FOUND: "技能不存在",
    ErrorCode.SKILL_GENERATE_FAILED: "技能生成失败",
    ErrorCode.TEAM_CONFLICT: "同名团队已存在",
    ErrorCode.TEAM_NOT_FOUND: "团队不存在",
    ErrorCode.TEAM_MEMBER_NOT_FOUND: "团队成员不存在",
    ErrorCode.KEY_NOT_FOUND: "密钥不存在或无权访问",
    ErrorCode.KEY_INVALID: "密钥无效",
    ErrorCode.KEY_MODEL_DUPLICATE: "该供应商下模型已存在",
    ErrorCode.AUDIO_KEY_NOT_FOUND: "没有可用的语音模型密钥",
    ErrorCode.AUDIO_MODEL_TYPE_INVALID: "该模型不是语音合成或语音识别模型",
    ErrorCode.AUDIO_UPSTREAM_ERROR: "语音服务调用失败",
    ErrorCode.AUDIO_FILE_TOO_LARGE: "音频文件超出大小限制",
    ErrorCode.AUDIO_FILE_TYPE_INVALID: "不支持该音频格式",
    ErrorCode.KNOWLEDGE_ITEM_NOT_FOUND: "资源不存在",
    ErrorCode.TEMPLATE_NOT_FOUND: "模板不存在",
    ErrorCode.GENERATION_LIMIT: "生成次数已达上限",
    ErrorCode.SESSION_NOT_FOUND: "会话不存在",
    ErrorCode.SESSION_FORBIDDEN: "无权访问该会话",
    ErrorCode.ATTACHMENT_NOT_FOUND: "附件不存在",
    ErrorCode.ATTACHMENT_TOO_LARGE: "附件超出大小限制",
    ErrorCode.ATTACHMENT_TYPE_INVALID: "不支持该附件类型",
    ErrorCode.ATTACHMENT_FILE_MISSING: "附件文件缺失",
    ErrorCode.VERSION_NOT_FOUND: "版本不存在",
    ErrorCode.COMMAND_NOT_FOUND: "命令不存在",
    ErrorCode.WORKFLOW_NOT_FOUND: "工作流不存在",
    ErrorCode.SYSTEM_TEAM_NOT_FOUND: "系统团队不存在",
    ErrorCode.AUTH_UNAUTHORIZED: "未登录或登录已失效",
    ErrorCode.AUTH_INSUFFICIENT_ROLE: "权限不足",
    ErrorCode.AUTH_TOKEN_EXPIRED: "登录已过期，请重新登录",
    ErrorCode.AUTH_EMAIL_EXISTS: "该邮箱已被注册",
    ErrorCode.AUTH_USER_NOT_FOUND: "用户不存在",
    ErrorCode.AUTH_ACCOUNT_LOCKED: "账户已被临时锁定",
    ErrorCode.AUTH_EMAIL_NOT_VERIFIED: "邮箱尚未验证",
    ErrorCode.AUTH_ACCOUNT_DISABLED: "账户已被禁用",
    ErrorCode.AUTH_PASSWORD_POLICY: "密码不符合安全要求",
    ErrorCode.USER_NOT_FOUND: "用户不存在",
    ErrorCode.USER_LAST_ADMIN: "系统至少需要保留一名启用的管理员",
    ErrorCode.USER_SELF_ACTION: "不能对当前登录账号执行该操作",
    ErrorCode.USER_DELETE_BLOCKED: "该用户名下仍有数据，无法删除",
    ErrorCode.RATE_LIMITED: "请求过于频繁，请稍后再试",
    ErrorCode.EMAIL_SEND_FAILED: "邮件发送失败，请稍后重试",
    ErrorCode.MEMORY_NOT_FOUND: "记忆不存在",
    ErrorCode.RUN_NOT_FOUND: "运行记录不存在",
    ErrorCode.REVIEW_NOT_FOUND: "审核记录不存在",
    ErrorCode.CHUNK_NOT_FOUND: "分块不存在",
    ErrorCode.INTERNAL_ERROR: "服务器内部错误",
    ErrorCode.INVALID_REQUEST: "请求参数不合法",
    ErrorCode.NOT_FOUND: "资源不存在",
    ErrorCode.VALIDATION_ERROR: "请求参数校验失败",
}

#: 兜底文案（错误码未登记中文消息时使用），保证任何情况都不返回英文。
_FALLBACK_MESSAGE = "请求处理失败"


def error_response(code: ErrorCode, detail: str | None = None) -> HTTPException:
    """返回带结构化 JSON 响应体的 ``HTTPException``。

    Usage::

        raise error_response(ErrorCode.TEAM_CONFLICT, detail="「MyTeam」已存在")
    """
    status = _STATUS_MAP.get(code, HTTP_500_INTERNAL_SERVER_ERROR)
    message = detail or _DEFAULT_MESSAGES.get(code, _FALLBACK_MESSAGE)
    return HTTPException(
        status_code=status,
        detail={
            "error": {"code": code.value, "message": message},
        },
    )
