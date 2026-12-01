"""EventStore —— 将可观测性事件写入 SQLite 并查询。

高内聚：单一职责 —— 持久化和检索事件。
低耦合：调用方传入 Event 对象，绝不接触 SQL。
"""

import logging
import os
import queue
import shutil
import sqlite3
import threading
import time
from pathlib import Path
from typing import Any, cast

from observability.schema import SCHEMA_SQL, Event

_logger = logging.getLogger(__name__)

_DB_PATH = os.environ.get("OBSERVABILITY_DB", str(Path(__file__).parent / "events.db"))

# 拒绝写入前所需的最小可用磁盘空间（字节）。
_DISK_MIN_FREE = int(os.environ.get("OBSERVABILITY_MIN_DISK_MB", "100")) * 1024 * 1024

# 队列停止信号：让阻塞中的 writer 醒来并关闭 SQLite 连接。
_STOP = object()


_INSERT_SQL = """INSERT INTO events
   (timestamp,trace_id,span_id,parent_span_id,level,logger,
    message,error_type,error_stack,duration_ms,tags,event_type)
   VALUES (:timestamp,:trace_id,:span_id,:parent_span_id,:level,:logger,
           :message,:error_type,:error_stack,:duration_ms,:tags,:event_type)"""


class EventStore:
    """基于 SQLite（WAL 模式）的线程安全、非阻塞事件存储。

    写入通过队列交由后台线程处理，因此调用方
    （包括同步日志处理器）永远不会阻塞在 I/O 上。
    """

    def __init__(self, db_path: str = _DB_PATH) -> None:
        self._db_path = db_path
        self._queue: queue.SimpleQueue[dict[str, Any] | object] = queue.SimpleQueue()
        self._closed = False
        self._write_errors: int = 0
        self._disk_errors: int = 0
        self._last_heartbeat: float = 0.0

        conn = sqlite3.connect(db_path, timeout=5)
        conn.executescript(SCHEMA_SQL)
        conn.close()

        self._writer = threading.Thread(target=self._writer_loop, daemon=True)
        self._writer.start()

    def _disk_free(self) -> float:
        """返回可用磁盘空间（字节），失败返回 -1。"""
        try:
            usage = shutil.disk_usage(self._db_path)
            return usage.free
        except OSError:
            return -1.0

    def write(self, event: Event) -> None:
        """将事件入队以在后台持久化。"""
        if self._closed:
            self._write_errors += 1
            return
        free = self._disk_free()
        if 0 < free < _DISK_MIN_FREE:
            self._disk_errors += 1
            return
        try:
            self._queue.put(event.to_row(), block=False)
            self._last_heartbeat = time.time()
        except queue.Full:
            self._write_errors += 1

    def self_check(self) -> dict[str, Any]:
        """返回内部健康指标（队列大小、错误、磁盘、writer 状态）。"""
        free = self._disk_free()
        return {
            "queue_size": _writer_size(self._queue),
            "write_errors": self._write_errors,
            "disk_errors": self._disk_errors,
            "disk_free_mb": round(free / (1024 * 1024), 1) if free > 0 else free,
            "disk_min_free_mb": _DISK_MIN_FREE // (1024 * 1024),
            "writer_alive": self._writer.is_alive(),
            "closed": self._closed,
            "last_heartbeat": self._last_heartbeat,
            "db_path": self._db_path,
        }

    def _query(self, sql: str, params: tuple[Any, ...] = ()) -> list[dict[str, Any]]:
        """执行只读查询并以 dict 形式返回结果。"""
        conn = sqlite3.connect(f"file:{self._db_path}?mode=ro", uri=True)
        conn.row_factory = sqlite3.Row
        try:
            rows = conn.execute(sql, params).fetchall()
            return [dict(r) for r in rows]
        finally:
            conn.close()

    def recent(self, seconds: int = 300, limit: int = 50) -> list[dict[str, Any]]:
        """返回最近 ``seconds`` 秒内的事件，最新优先。"""
        cutoff = time.time() - seconds
        return self._query(
            "SELECT * FROM events WHERE timestamp >= ? ORDER BY timestamp DESC LIMIT ?",
            (cutoff, limit),
        )

    def count(self) -> int:
        """已持久化事件的总数。"""
        row = self._query("SELECT COUNT(*) AS cnt FROM events")[0]
        return int(row["cnt"])

    def by_trace(self, trace_id: str, limit: int = 200) -> list[dict[str, Any]]:
        """返回给定 trace ID 的所有事件。"""
        return self._query(
            "SELECT * FROM events WHERE trace_id=? ORDER BY timestamp ASC LIMIT ?",
            (trace_id, limit),
        )

    def recent_errors(self, seconds: int = 300, limit: int = 50) -> list[dict[str, Any]]:
        """返回 error_type 非空的近期事件。"""
        cutoff = time.time() - seconds
        return self._query(
            """SELECT * FROM events
               WHERE timestamp >= ? AND error_type != ''
               ORDER BY timestamp DESC LIMIT ?""",
            (cutoff, limit),
        )

    def slow_events(self, min_ms: float = 1000, seconds: int = 3600, limit: int = 50) -> list[dict[str, Any]]:
        """返回超过最小耗时阈值的事件。"""
        cutoff = time.time() - seconds
        return self._query(
            """SELECT * FROM events
               WHERE timestamp >= ? AND duration_ms >= ?
               ORDER BY duration_ms DESC LIMIT ?""",
            (cutoff, min_ms, limit),
        )

    def search(self, query: str, limit: int = 50) -> list[dict[str, Any]]:
        """对 message、error_type、logger 和 trace_id 进行全文搜索。"""
        like = f"%{query}%"
        return self._query(
            """SELECT * FROM events
               WHERE message LIKE ? OR error_type LIKE ? OR logger LIKE ? OR trace_id LIKE ?
               ORDER BY timestamp DESC LIMIT ?""",
            (like, like, like, like, limit),
        )

    def stats(self, seconds: int = 300) -> dict[str, Any]:
        """返回时间窗口内各级别的事件计数及错误总数。"""
        cutoff = time.time() - seconds
        data = self._query(
            """SELECT level, COUNT(*) as cnt
               FROM events WHERE timestamp >= ?
               GROUP BY level""",
            (cutoff,),
        )
        by_level = {r["level"]: r["cnt"] for r in data}
        error_count = self._query(
            "SELECT COUNT(*) as cnt FROM events WHERE timestamp >= ? AND error_type != ''",
            (cutoff,),
        )[0]["cnt"]
        return {"window_seconds": seconds, "by_level": by_level, "errors": error_count}

    def error_trace_ids(self, seconds: int = 300, limit: int = 20) -> list[dict[str, Any]]:
        """返回时间窗口内存在错误的去重 trace ID。"""
        cutoff = time.time() - seconds
        return self._query(
            """SELECT trace_id, error_type, message, timestamp
               FROM events
               WHERE timestamp >= ? AND error_type != ''
               GROUP BY trace_id
               ORDER BY MAX(timestamp) DESC
               LIMIT ?""",
            (cutoff, limit),
        )

    def close(self) -> None:
        """停止后台 writer 并释放数据库连接，拒绝后续写入。"""
        if self._closed:
            return
        self._closed = True
        self._queue.put(_STOP)
        if self._writer is not threading.current_thread():
            self._writer.join(timeout=5)
            if self._writer.is_alive():
                # writer 卡在sqlite锁或磁盘IO时不无限等待；事件是尽力而为的
                # 诊断数据，主线程退出不能被它拖死。
                _logger.warning(
                    "observability writer did not stop within 5s; leaving it alive"
                )

    def cleanup(self, retention_days: int = 30) -> int:
        """删除早于 `retention_days` 的事件并返回删除行数。

        内联执行（不经过后台 writer 队列），因此不会与实时写入
        争抢队列槽位。失败时返回 -1。
        """
        if retention_days <= 0:
            return 0
        cutoff = time.time() - retention_days * 86400
        try:
            conn = sqlite3.connect(self._db_path, timeout=10)
            conn.execute("PRAGMA synchronous=NORMAL")
            try:
                cursor = conn.execute(
                    "DELETE FROM events WHERE timestamp < ?", (cutoff,)
                )
                deleted = cursor.rowcount
                conn.commit()
                return deleted
            finally:
                conn.close()
        except Exception:
            return -1


    def _writer_loop(self) -> None:
        """消费队列并批量插入 SQLite 的后台线程。

        必须能扛过瞬时数据库故障：失败的批次会被丢弃并计入
        ``write_errors``（事件只是尽力而为的诊断数据）。
        若让异常逃逸，线程会静默死亡，此后所有写入都会在
        内存中无限堆积。
        """
        conn = sqlite3.connect(self._db_path, timeout=10)
        conn.execute("PRAGMA synchronous=NORMAL")
        consecutive_failures = 0
        try:
            while True:
                item = self._queue.get()
                if item is _STOP:
                    return
                rows = [cast(dict[str, Any], item)]
                while not self._queue.empty() and len(rows) < 100:
                    item = self._queue.get_nowait()
                    if item is _STOP:
                        # 先提交停止信号之前的已入队事件。
                        break
                    rows.append(cast(dict[str, Any], item))
                try:
                    conn.executemany(_INSERT_SQL, rows)
                    conn.commit()
                    consecutive_failures = 0
                except Exception:
                    self._write_errors += 1
                    consecutive_failures += 1
                    _logger.warning(
                        "observability writer dropped %d rows (consecutive=%d)",
                        len(rows),
                        consecutive_failures,
                        exc_info=True,
                    )
                    # 指数退避：0.5/1/2/4/8s，上限 8s。持续故障时减少
                    # 日志刷屏与磁盘压力，恢复后下一次成功立即重置。
                    time.sleep(min(0.5 * (2 ** (consecutive_failures - 1)), 8.0))
                if item is _STOP:
                    return
        finally:
            conn.close()


def _writer_size(q: "queue.SimpleQueue[dict[str, Any] | object]") -> int:
    """返回当前队列大小。"""
    return q.qsize()


# 模块级单例——首次使用时创建。
_store: EventStore | None = None
_store_lock = threading.Lock()


def get_store() -> EventStore:
    """返回模块级 EventStore 单例（线程安全创建）。"""
    global _store
    if _store is None:
        with _store_lock:
            if _store is None:
                _store = EventStore()
    return _store
