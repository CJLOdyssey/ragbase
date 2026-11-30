"""审计仓库——写入审计日志条目。"""

from core.infra.database import get_session_factory
from orm import AuditLogDB


async def create_audit_entry(
    action: str,
    entity_type: str,
    entity_name: str = "",
    detail: str = "",
    user_name: str = "",
    client_ip: str = "",
    user_agent: str = "",
    request_id: str = "",
) -> None:
    """向审计日志追加一条记录。

    用法::

        await create_audit_entry("user.delete", "user", entity_name=user_id)

    上下文字段（用户/IP/代理/请求 id）通常由 ``core.audit.log_audit``
    从请求作用域的审计上下文中填充。
    """
    entry = AuditLogDB(
        action=action,
        entity_type=entity_type,
        entity_name=entity_name,
        detail=detail,
        user_name=user_name,
        client_ip=client_ip,
        user_agent=user_agent,
        request_id=request_id,
    )
    factory = get_session_factory()
    async with factory() as session:
        session.add(entry)
        await session.commit()
