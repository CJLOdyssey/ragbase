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
from bisect import bisect_right
from dataclasses import dataclass, field
from datetime import UTC, datetime, timedelta
from typing import Any

from core.infra.database import get_session_factory
from orm import KnowledgeBaseDB, KnowledgeItemDB, RetrievalLogDB, UserDB
from sqlalchemy import ColumnElement, case, func, select, tuple_
from sqlalchemy.ext.asyncio import AsyncSession

from repository.latency_distribution import LATENCY_BIN_EDGES_MS
from repository.monitoring_shared import LATENCY_SAMPLE_LIMIT, percentile_nearest_rank


@dataclass
class RetrievalStats:
    """用于图表可视化的聚合检索统计。"""

    latency_distribution: list[dict[str, Any]] = field(default_factory=list)
    hit_rate: dict[str, Any] = field(default_factory=dict)
    volume_trend: list[dict[str, Any]] = field(default_factory=list)
    daily_activity: list[dict[str, Any]] = field(default_factory=list)
    # 窗口级分位延迟：列表只展示单条，KPI 之外还需要“整体长尾”口径。
    latency_percentiles: dict[str, int] = field(default_factory=dict)


@dataclass
class RetrievalLogEnrichment:
    """列表与导出共用的派生字段。

    ``knowledge_bases``：knowledge_item_id → 当前归属的知识库；
    素材已删除时缺失该键，调用方据此显示“未归类”。
    ``user_names``：仅全站视角填充，用于标注“这是谁的检索”。
    """

    knowledge_bases: dict[str, dict[str, str | None]] = field(default_factory=dict)
    user_names: dict[str, str] = field(default_factory=dict)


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
    （knowledge_item_id, knowledge_item_name, similarity, text）。
    """
    if not sources:
        return None
    return json.dumps(
        [
            {
                "knowledge_item_id": s.get("knowledge_item_id"),
                "knowledge_item_name": s.get("knowledge_item_name"),
                "similarity": s.get("similarity"),
                "text": s.get("text"),
            }
            for s in sources
        ],
        ensure_ascii=False,
    )


def parse_sources(sources_json: str | None) -> list[dict[str, Any]] | None:
    """将 sources JSON 列解析为字典列表；损坏或非数组一律视为无来源。"""
    if not sources_json:
        return None
    try:
        result = json.loads(sources_json)
        return result if isinstance(result, list) else None
    except (json.JSONDecodeError, TypeError):
        return None


def latency_bin_index(latency_ms: int) -> int:
    """右闭区间分档：[0,500)…[4000,8000)、≥8000。"""
    return bisect_right(LATENCY_BIN_EDGES_MS, latency_ms)


def latency_bin_label(index: int) -> str:
    """分档标签；边界与质量监控的延迟热力图保持一致。"""
    edges = LATENCY_BIN_EDGES_MS
    if index <= 0:
        return f"<{_seconds_label(edges[0])}"
    if index >= len(edges):
        return f"≥{_seconds_label(edges[-1])}"
    lower = _seconds_label(edges[index - 1]).removesuffix("s")
    upper = _seconds_label(edges[index])
    return f"{lower}-{upper}"


def _seconds_label(ms: int) -> str:
    seconds = ms / 1000
    return f"{seconds:g}s"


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
    q: str | None = None,
    all_users: bool = False,
) -> list[ColumnElement[bool]]:
    """组装用户隔离与筛选条件，供 offset 与游标两条分页路径共用。"""
    conds: list[ColumnElement[bool]] = []
    # 全站视角（管理员/审计）不加 user_id 条件；其余一律强制本人隔离。
    if not all_users:
        conds.append(RetrievalLogDB.user_id == user_id)
    if min_hit_count is not None:
        conds.append(RetrievalLogDB.hit_count >= min_hit_count)
    if max_latency_ms is not None:
        conds.append(RetrievalLogDB.latency_ms <= max_latency_ms)
    if empty_only:
        conds.append(RetrievalLogDB.hit_count == 0)
    conds.extend(_search_conds(q))
    conds.extend(_time_conds(since_hours, since, until))
    return conds


def _search_conds(q: str | None) -> list[ColumnElement[bool]]:
    """query 内容的大小写不敏感模糊匹配；空白关键词视为未筛选。"""
    term = (q or "").strip().lower()
    if not term:
        return []
    # autoescape：把用户输入里的 % / _ 当普通字符，避免通配符扩大命中。
    return [func.lower(RetrievalLogDB.query).contains(term, autoescape=True)]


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
    q: str | None = None,
    all_users: bool = False,
) -> RetrievalLogPage:
    """按 (created_at, id) 倒序游标翻页。

    不带 ``cursor`` 取第一页；带游标时只比游标更旧的行进入结果，
    因此查询代价与页深无关。多取一行用于判断是否还有下一页。
    """
    conds = _build_conds(
        user_id,
        min_hit_count,
        max_latency_ms,
        empty_only,
        since_hours,
        since,
        until,
        q,
        all_users,
    )
    key = (
        user_id,
        all_users,
        min_hit_count,
        max_latency_ms,
        empty_only,
        since_hours,
        since,
        until,
        (q or "").strip(),
    )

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
    q: str | None = None,
    all_users: bool = False,
) -> tuple[list[RetrievalLogDB], int]:
    """分页并带过滤地列出用户的检索日志。

    窗口解析：绝对 ``since``/``until`` 优先于回溯式 ``since_hours`` 预设
    （None/<=0 = 全部时间）。
    """
    factory = get_session_factory()
    async with factory() as session:
        conds = _build_conds(
            user_id,
            min_hit_count,
            max_latency_ms,
            empty_only,
            since_hours,
            since,
            until,
            q,
            all_users,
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
    q: str | None = None,
    all_users: bool = False,
) -> RetrievalStats:
    """获取用于图表可视化的聚合检索统计。

    返回延迟分布、命中率、自适应分桶的量趋势、每日活跃度与窗口级分位延迟。

    条件作用域——组成类指标绝不能受其自身维度上的过滤条件约束，否则会退化为
    恒真命题（仅空结果 → 命中率恒为 100%；最大延迟 → 慢桶恒为零）：

    - ``latency_distribution`` / ``hit_rate`` / ``latency_percentiles``：基线作用域
      （用户范围 + 时间窗口）——始终展示全窗口图景。
    - ``volume_trend`` / ``daily_activity``：子集作用域（基线 + 行过滤条件）
      ——“过滤后的失败发生在何时”仍具有信息量。
    """
    factory = get_session_factory()
    async with factory() as session:
        base_conds: list[ColumnElement[bool]] = []
        if not all_users:
            base_conds.append(RetrievalLogDB.user_id == user_id)
        base_conds.extend(_time_conds(since_hours, since, until))

        subset_conds = list(base_conds)
        subset_conds.extend(_search_conds(q))
        if empty_only:
            subset_conds.append(RetrievalLogDB.hit_count == 0)
        if max_latency_ms is not None:
            subset_conds.append(RetrievalLogDB.latency_ms <= max_latency_ms)

        # 1. 延迟分布：与质量监控共用 500ms/1s/2s/4s/8s 分档（基线口径）。
        #    空桶也必须返回，图表才能稳定显示完整的六档。
        bin_count = len(LATENCY_BIN_EDGES_MS) + 1
        latency_query = select(
            case(
                *[
                    (RetrievalLogDB.latency_ms < edge, index)
                    for index, edge in enumerate(LATENCY_BIN_EDGES_MS)
                ],
                else_=len(LATENCY_BIN_EDGES_MS),
            ).label("latency_bin"),
            func.count().label("cnt"),
        ).where(*base_conds).group_by("latency_bin")
        latency_result = await session.execute(latency_query)
        bucket_counts = [0] * bin_count
        for row in latency_result.all():
            bucket_counts[int(row.latency_bin)] = int(row.cnt)
        total_count = sum(bucket_counts)
        latency_distribution = [
            {
                "range": latency_bin_label(index),
                "count": bucket_counts[index],
                "percentage": round(bucket_counts[index] / total_count * 100, 1)
                if total_count > 0
                else 0,
            }
            for index in range(bin_count)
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

        # 3. 窗口级分位延迟（基线范围，最近 1 万条样本与监控口径一致）
        latency_sample = (
            await session.execute(
                select(RetrievalLogDB.latency_ms)
                .where(*base_conds)
                .order_by(RetrievalLogDB.created_at.desc())
                .limit(LATENCY_SAMPLE_LIMIT)
            )
        ).scalars().all()
        latencies = [int(value) for value in latency_sample if value is not None]
        latency_percentiles = {
            "p50": percentile_nearest_rank(latencies, 50) or 0,
            "p90": percentile_nearest_rank(latencies, 90) or 0,
            "max": max(latencies) if latencies else 0,
        }

        # 4. 流量趋势——自适应时间桶（约 24 点），子集范围。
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

        # 5. 每日活跃度（星期 × 小时）热力图——子集范围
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
        latency_percentiles=latency_percentiles,
    )


async def enrich_retrieval_logs(
    items: list[RetrievalLogDB], *, include_users: bool = False
) -> RetrievalLogEnrichment:
    """批量补齐日志列表/导出的派生字段。

    来源 JSON 固化的是命中时刻的素材快照（id/名称/相似度/正文），
    知识库归属需按 ``knowledge_item_id`` 回查当前映射；素材已被删除时
    保持缺失，调用方据此显示“未归类”。整页只做 2~3 次 IN 查询，
    避免逐行往返。
    """
    knowledge_item_ids: set[str] = set()
    for log in items:
        for source in parse_sources(log.sources) or []:
            item_id = source.get("knowledge_item_id")
            if isinstance(item_id, str) and item_id:
                knowledge_item_ids.add(item_id)
    user_ids = {log.user_id for log in items} if include_users else set()

    enrichment = RetrievalLogEnrichment()
    if not knowledge_item_ids and not user_ids:
        return enrichment

    # SQLite 的绑定变量上限是 999；导出 2000 行时来源 id 可能超过，
    # 因此对 IN 查询按批切分（Postgres 下同样只是多几次往返）。
    def chunks(values: list[str]) -> list[list[str]]:
        size = 500
        return [values[i : i + size] for i in range(0, len(values), size)]

    factory = get_session_factory()
    async with factory() as session:
        item_rows: list[Any] = []
        for chunk in chunks(sorted(knowledge_item_ids)):
            item_rows.extend(
                (
                    await session.execute(
                        select(
                            KnowledgeItemDB.id,
                            KnowledgeItemDB.knowledge_base_id,
                        ).where(KnowledgeItemDB.id.in_(chunk))
                    )
                ).all()
            )
        if item_rows:
            kb_ids = {
                row.knowledge_base_id
                for row in item_rows
                if row.knowledge_base_id
            }
            kb_names: dict[str, str] = {}
            for chunk in chunks(sorted(kb_ids)):
                kb_rows = (
                    await session.execute(
                        select(KnowledgeBaseDB.id, KnowledgeBaseDB.name).where(
                            KnowledgeBaseDB.id.in_(chunk)
                        )
                    )
                ).all()
                kb_names.update({row.id: row.name for row in kb_rows})
            enrichment.knowledge_bases = {
                row.id: {
                    "knowledge_base_id": row.knowledge_base_id,
                    "knowledge_base_name": kb_names.get(row.knowledge_base_id or ""),
                }
                for row in item_rows
            }

        user_rows: list[Any] = []
        for chunk in chunks(sorted(user_ids)):
            user_rows.extend(
                (
                    await session.execute(
                        select(UserDB.id, UserDB.username).where(
                            UserDB.id.in_(chunk)
                        )
                    )
                ).all()
            )
        if user_rows:
            enrichment.user_names = {row.id: row.username for row in user_rows}

    return enrichment


async def export_retrieval_logs(
    user_id: str,
    *,
    max_rows: int,
    min_hit_count: int | None = None,
    max_latency_ms: int | None = None,
    empty_only: bool = False,
    since_hours: int | None = None,
    since: datetime | None = None,
    until: datetime | None = None,
    q: str | None = None,
    all_users: bool = False,
) -> tuple[list[RetrievalLogDB], int]:
    """按当前筛选取导出行（新→旧，上限 ``max_rows``），并返回命中总数。"""
    conds = _build_conds(
        user_id,
        min_hit_count,
        max_latency_ms,
        empty_only,
        since_hours,
        since,
        until,
        q,
        all_users,
    )
    key = (
        user_id,
        all_users,
        min_hit_count,
        max_latency_ms,
        empty_only,
        since_hours,
        since,
        until,
        (q or "").strip(),
    )
    factory = get_session_factory()
    async with factory() as session:
        total = await _cached_total(session, conds, key)
        rows = (
            await session.execute(
                select(RetrievalLogDB)
                .where(*conds)
                .order_by(
                    RetrievalLogDB.created_at.desc(), RetrievalLogDB.id.desc()
                )
                .limit(max_rows)
            )
        ).scalars().all()
    return list(rows), total
