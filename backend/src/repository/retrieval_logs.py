"""只追加的检索活动日志——仅写路径（OWASP LLM08）。

构造上即不可变：不存在更新/删除；记录只在检索边界插入，每个用户问题一次。

用法::

    from repository.retrieval_logs import create_retrieval_log, list_retrieval_logs

    await create_retrieval_log(user_id=u, query=q, latency_ms=120, hit_count=3)
    items, total = await list_retrieval_logs(user_id, page=1, page_size=20)
"""

import base64
import json
import threading
import time
from dataclasses import dataclass, field
from datetime import UTC, datetime, timedelta
from typing import Any

from core.infra.database import get_session_factory
from orm import RetrievalLogDB
from sqlalchemy import ColumnElement, case, func, select, tuple_
from sqlalchemy.ext.asyncio import AsyncSession


@dataclass
class RetrievalStats:
    """用于图表可视化的聚合检索统计。"""

    latency_distribution: list[dict[str, Any]] = field(default_factory=list)
    hit_rate: dict[str, Any] = field(default_factory=dict)
    volume_trend: list[dict[str, Any]] = field(default_factory=list)
    daily_activity: list[dict[str, Any]] = field(default_factory=list)


@dataclass
class RetrievalLogPage:
    """游标分页结果：items / 总数 / 下一页游标（无更多页时为 None）。"""

    items: list[RetrievalLogDB]
    total: int
    next_cursor: str | None = None


# 总数缓存：同一过滤条件下 30 秒内复用，写入日志时整体失效
_TOTAL_CACHE_TTL = 30.0
_total_cache: dict[tuple[Any, ...], tuple[float, int]] = {}
_total_lock = threading.Lock()


def sources_to_json(sources: list[dict[str, Any]] | None) -> str | None:
    """将 RAG 引用来源序列化为 JSON 列格式。

    与 shadow_retrieval 共用，确保两个只追加日志以完全相同的投影存储引用
    （asset_id, asset_name, similarity, text）。
    """
    if not sources:
        return None
    return json.dumps(
        [
            {
                "asset_id": s.get("asset_id"),
                "asset_name": s.get("asset_name"),
                "similarity": s.get("similarity"),
                "text": s.get("text"),
            }
            for s in sources
        ],
        ensure_ascii=False,
    )


async def create_retrieval_log(
    *,
    user_id: str,
    query: str,
    latency_ms: int,
    hit_count: int,
    session_id: str | None = None,
    run_id: str | None = None,
    top_k: int = 5,
    rerank: bool = False,
    min_score: float | None = None,
    sources: list[dict[str, Any]] | None = None,
) -> None:
    """追加一条检索活动日志（设计上只写）。"""
    entry = RetrievalLogDB(
        user_id=user_id,
        session_id=session_id,
        run_id=run_id,
        query=query,
        top_k=top_k,
        rerank=rerank,
        min_score=min_score,
        latency_ms=latency_ms,
        hit_count=hit_count,
        sources=sources_to_json(sources),
    )
    factory = get_session_factory()
    async with factory() as session:
        session.add(entry)
        await session.commit()

    # 新日志改变了总数，翻页缓存立即失效
    _invalidate_total_cache()


def _build_conds(
    user_id: str,
    min_hit_count: int | None,
    max_latency_ms: int | None,
    empty_only: bool,
    since_hours: int | None,
    since: datetime | None,
    until: datetime | None,
) -> list[ColumnElement[bool]]:
    """组装用户隔离与筛选条件，供 offset 与游标两条分页路径共用。"""
    conds: list[ColumnElement[bool]] = [RetrievalLogDB.user_id == user_id]
    if min_hit_count is not None:
        conds.append(RetrievalLogDB.hit_count >= min_hit_count)
    if max_latency_ms is not None:
        conds.append(RetrievalLogDB.latency_ms <= max_latency_ms)
    if empty_only:
        conds.append(RetrievalLogDB.hit_count == 0)
    conds.extend(_time_conds(since_hours, since, until))
    return conds


def _invalidate_total_cache() -> None:
    with _total_lock:
        _total_cache.clear()


def _encode_cursor(row: RetrievalLogDB) -> str:
    """把一行编码成 (created_at, id) 游标。"""
    raw = f"{_aware(row.created_at).isoformat()}|{row.id}"
    return base64.urlsafe_b64encode(raw.encode()).decode().rstrip("=")


def _decode_cursor(cursor: str) -> tuple[datetime, str]:
    """还原游标；格式非法时抛 ValueError，由调用方转成 400。"""
    padded = cursor + "=" * (-len(cursor) % 4)
    raw = base64.urlsafe_b64decode(padded.encode()).decode()
    stamp, sep, row_id = raw.partition("|")
    if not sep or not row_id:
        raise ValueError("invalid cursor")
    return datetime.fromisoformat(stamp), row_id


async def _cached_total(
    session: AsyncSession,
    conds: list[ColumnElement[bool]],
    key: tuple[Any, ...],
) -> int:
    """总数带短期缓存：翻页时不再重复全量聚合。"""
    now = time.monotonic()
    with _total_lock:
        cached = _total_cache.get(key)
        if cached is not None and cached[0] > now:
            return cached[1]
    subquery = select(RetrievalLogDB).where(*conds).subquery()
    total = int(await session.scalar(select(func.count()).select_from(subquery)) or 0)
    with _total_lock:
        _total_cache[key] = (now + _TOTAL_CACHE_TTL, total)
    return total


async def paginate_retrieval_logs(
    user_id: str,
    page_size: int = 20,
    cursor: str | None = None,
    min_hit_count: int | None = None,
    max_latency_ms: int | None = None,
    empty_only: bool = False,
    since_hours: int | None = None,
    since: datetime | None = None,
    until: datetime | None = None,
) -> RetrievalLogPage:
    """按 (created_at, id) 倒序游标翻页。

    不带 ``cursor`` 取第一页；带游标时只比游标更旧的行进入结果，
    因此查询代价与页深无关。多取一行用于判断是否还有下一页。
    """
    conds = _build_conds(
        user_id, min_hit_count, max_latency_ms, empty_only, since_hours, since, until
    )
    key = (user_id, min_hit_count, max_latency_ms, empty_only, since_hours, since, until)

    factory = get_session_factory()
    async with factory() as session:
        total = await _cached_total(session, conds, key)

        query = select(RetrievalLogDB).where(*conds)
        if cursor:
            stamp, row_id = _decode_cursor(cursor)
            # sqlite 不保存时区，比较前统一成 naive UTC
            stamp = _aware(stamp).astimezone(UTC)
            if session.get_bind().dialect.name == "sqlite":
                stamp = stamp.replace(tzinfo=None)
            query = query.where(
                tuple_(RetrievalLogDB.created_at, RetrievalLogDB.id)
                < tuple_(stamp, row_id)
            )

        query = (
            query.order_by(
                RetrievalLogDB.created_at.desc(), RetrievalLogDB.id.desc()
            )
            .limit(page_size + 1)
        )
        rows = list((await session.execute(query)).scalars().all())

    has_more = len(rows) > page_size
    items = rows[:page_size]
    next_cursor = _encode_cursor(items[-1]) if has_more and items else None
    return RetrievalLogPage(items=items, total=total, next_cursor=next_cursor)


def _time_conds(
    since_hours: int | None,
    since: datetime | None,
    until: datetime | None,
) -> list[ColumnElement[bool]]:
    """构建 created_at 窗口条件。

    自定义绝对范围（since/until）优先于回溯式 ``since_hours`` 预设——
    同时支撑日志页面的下钻链接和顶部 RangePicker。
    """
    conds: list[ColumnElement[bool]] = []
    if since is not None:
        conds.append(RetrievalLogDB.created_at >= since)
    elif since_hours is not None and since_hours > 0:
        conds.append(
            RetrievalLogDB.created_at
            >= datetime.now(UTC) - timedelta(hours=since_hours)
        )
    if until is not None:
        conds.append(RetrievalLogDB.created_at <= until)
    return conds


def _aware(dt: datetime) -> datetime:
    return dt if dt.tzinfo else dt.replace(tzinfo=UTC)


def _bucket_seconds(span: timedelta) -> int:
    """整点分桶大小，使整个窗口约产生 24 个点。"""
    hours = max(1.0, span.total_seconds() / 3600)
    return int(-(-hours // 24)) * 3600


async def _trend_window(
    session: AsyncSession,
    base_conds: list[ColumnElement[bool]],
    since_hours: int | None,
    since: datetime | None,
    until: datetime | None,
) -> tuple[datetime, datetime] | None:
    """解析趋势图覆盖的 [start, end) 窗口。

    绝对范围 > 回溯预设 > 全部时间（最早记录 → 现在）。
    用户没有任何记录时返回 None。
    """
    now = datetime.now(UTC)
    if since is not None:
        start = _aware(since)
        return start, _aware(until) if until is not None else now
    if since_hours is not None and since_hours > 0:
        return now - timedelta(hours=since_hours), now
    earliest = await session.scalar(
        select(func.min(RetrievalLogDB.created_at)).where(*base_conds)
    )
    if earliest is None:
        return None
    return _aware(earliest), now


async def list_retrieval_logs(
    user_id: str,
    page: int = 1,
    page_size: int = 20,
    min_hit_count: int | None = None,
    max_latency_ms: int | None = None,
    empty_only: bool = False,
    since_hours: int | None = None,
    since: datetime | None = None,
    until: datetime | None = None,
) -> tuple[list[RetrievalLogDB], int]:
    """分页并带过滤地列出用户的检索日志。

    窗口解析：绝对 ``since``/``until`` 优先于回溯式 ``since_hours`` 预设
    （None/<=0 = 全部时间）。
    """
    factory = get_session_factory()
    async with factory() as session:
        conds = _build_conds(
            user_id, min_hit_count, max_latency_ms, empty_only, since_hours, since, until
        )
        query = select(RetrievalLogDB).where(*conds)

        count_query = select(func.count()).select_from(query.subquery())
        total_result = await session.execute(count_query)
        total = total_result.scalar() or 0

        query = query.order_by(RetrievalLogDB.created_at.desc())
        query = query.offset((page - 1) * page_size).limit(page_size)
        result = await session.execute(query)
        items = list(result.scalars().all())

        return items, total


async def get_retrieval_stats(
    user_id: str,
    since_hours: int | None = None,
    empty_only: bool = False,
    max_latency_ms: int | None = None,
    since: datetime | None = None,
    until: datetime | None = None,
) -> RetrievalStats:
    """获取用于图表可视化的聚合检索统计。

    返回延迟分布、命中率、自适应分桶的量趋势以及每日活跃度。

    条件作用域——组成类指标绝不能受其自身维度上的过滤条件约束，否则会退化为
    恒真命题（仅空结果 → 命中率恒为 100%；最大延迟 → >300ms 桶恒为零）：

    - ``latency_distribution`` / ``hit_rate``：基线作用域（用户 + 时间窗口）
      ——始终展示全窗口图景。
    - ``volume_trend`` / ``daily_activity``：子集作用域（基线 + 行过滤条件）
      ——“过滤后的失败发生在何时”仍具有信息量。
    """
    factory = get_session_factory()
    async with factory() as session:
        base_conds: list[ColumnElement[bool]] = [RetrievalLogDB.user_id == user_id]
        base_conds.extend(_time_conds(since_hours, since, until))

        subset_conds = list(base_conds)
        if empty_only:
            subset_conds.append(RetrievalLogDB.hit_count == 0)
        if max_latency_ms is not None:
            subset_conds.append(RetrievalLogDB.latency_ms <= max_latency_ms)

        # 1. 延迟分布：<150ms、150-300ms、>300ms（基线口径）
        latency_query = select(
            case(
                (RetrievalLogDB.latency_ms < 150, "<150ms"),
                (RetrievalLogDB.latency_ms < 300, "150-300ms"),
                else_=">300ms",
            ).label("latency_bucket"),
            func.count().label("cnt"),
        ).where(*base_conds).group_by("latency_bucket")
        latency_result = await session.execute(latency_query)
        latency_rows = latency_result.all()
        total_count = sum(int(r.cnt) for r in latency_rows)
        latency_distribution = [
            {
                "range": r.latency_bucket,
                "count": r.cnt,
                "percentage": round(int(r.cnt) / total_count * 100, 1) if total_count > 0 else 0,
            }
            for r in latency_rows
        ]

        # 2. 命中率：空召回与命中召回（基线范围）
        total = await session.scalar(select(func.count()).where(*base_conds)) or 0
        empty_recall = await session.scalar(
            select(func.count()).where(*base_conds, RetrievalLogDB.hit_count == 0)
        ) or 0
        hit_rate = {
            "total": total,
            "empty_recall": empty_recall,
            "hit_recall": total - empty_recall,
            "empty_recall_rate": round(empty_recall / total * 100, 1) if total > 0 else 0,
        }

        # 3. 流量趋势——自适应时间桶（约 24 点），子集范围。
        #    跟随所选时间窗（预设或自定义范围），而不是
        #    将所有数据折叠到一天内的小时维度。
        window = await _trend_window(
            session, base_conds, since_hours, since, until
        )
        volume_trend: list[dict[str, Any]] = []
        if window is not None:
            start, end = window
            bucket_secs = _bucket_seconds(end - start)
            # 按 epoch 整数分桶——兼容 Postgres 与 SQLite
            # （测试环境）。to_timestamp() 仅 Postgres 支持。
            bucket = (
                func.floor(
                    func.extract("epoch", RetrievalLogDB.created_at)
                    / bucket_secs
                )
                * bucket_secs
            ).label("bucket")
            trend_query = (
                select(
                    bucket,
                    func.count().label("cnt"),
                    func.avg(RetrievalLogDB.latency_ms).label("avg_lat"),
                )
                .where(*subset_conds)
                .group_by("bucket")
                .order_by("bucket")
            )
            trend_result = await session.execute(trend_query)
            counts = {
                int(r.bucket): (int(r.cnt), r.avg_lat)
                for r in trend_result.all()
            }
            first = int(start.timestamp()) // bucket_secs * bucket_secs
            last = int(end.timestamp())
            for ts in range(first, last + 1, bucket_secs):
                cnt, avg_lat = counts.get(ts, (0, None))
                volume_trend.append(
                    {
                        "ts": datetime.fromtimestamp(ts, UTC).isoformat(),
                        "count": cnt,
                        "avg_latency": round(float(avg_lat), 1)
                        if avg_lat
                        else 0,
                    }
                )

        # 4. 每日活跃度（星期 × 小时）热力图——子集范围
        daily_query = select(
            func.extract("dow", RetrievalLogDB.created_at).label("dow"),
            func.extract("hour", RetrievalLogDB.created_at).label("hr"),
            func.count().label("cnt"),
        ).where(*subset_conds).group_by("dow", "hr").order_by("dow", "hr")
        daily_result = await session.execute(daily_query)
        daily_activity = [
            {
                "day": int(r.dow),
                "hour": int(r.hr),
                "count": r.cnt,
            }
            for r in daily_result.all()
        ]

    return RetrievalStats(
        latency_distribution=latency_distribution,
        hit_rate=hit_rate,
        volume_trend=volume_trend,
        daily_activity=daily_activity,
    )
