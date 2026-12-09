"""HTTP 与连接池指标打点回归测试。"""

from unittest.mock import AsyncMock, MagicMock, patch

import core.infra.database as database_mod
import core.infra.request_logger as rl_mod
import pytest
from core.infra.request_logger import RequestLogMiddleware, _endpoint_label


def _scope(path: str, route_path: str | None = None) -> dict:
    scope = {"type": "http", "path": path, "method": "GET", "headers": []}
    if route_path:
        scope["route"] = MagicMock(path=route_path)
    return scope


@pytest.mark.asyncio
async def test_response_records_request_and_duration():
    with (
        patch.object(rl_mod, "http_requests_total") as requests,
        patch.object(rl_mod, "http_request_duration_seconds") as duration,
        patch.object(rl_mod, "http_errors_total") as errors,
    ):
        async def app(scope, receive, send):
            await send({"type": "http.response.start", "status": 200, "headers": []})

        await RequestLogMiddleware(app)(
            _scope("/api/prompts/123", "/api/prompts/{id}"),
            AsyncMock(return_value={"type": "http.request", "body": b""}),
            AsyncMock(),
        )

    requests.labels.assert_called_once_with(
        method="GET", endpoint="/api/prompts/{id}", status="200"
    )
    requests.labels.return_value.inc.assert_called_once()
    duration.labels.assert_called_once_with(
        method="GET", endpoint="/api/prompts/{id}"
    )
    duration.labels.return_value.observe.assert_called_once()
    errors.labels.assert_not_called()


@pytest.mark.asyncio
async def test_error_status_records_error_counter():
    with (
        patch.object(rl_mod, "http_requests_total"),
        patch.object(rl_mod, "http_request_duration_seconds"),
        patch.object(rl_mod, "http_errors_total") as errors,
    ):
        async def app(scope, receive, send):
            await send({"type": "http.response.start", "status": 404, "headers": []})

        await RequestLogMiddleware(app)(
            _scope("/api/prompts/123", "/api/prompts/{id}"),
            AsyncMock(return_value={"type": "http.request", "body": b""}),
            AsyncMock(),
        )

    errors.labels.assert_called_once_with(
        method="GET", endpoint="/api/prompts/{id}", status="404"
    )
    errors.labels.return_value.inc.assert_called_once()


@pytest.mark.asyncio
async def test_metrics_endpoint_not_counted():
    with (
        patch.object(rl_mod, "http_requests_total") as requests,
        patch.object(rl_mod, "http_request_duration_seconds") as duration,
    ):
        async def app(scope, receive, send):
            await send({"type": "http.response.start", "status": 200, "headers": []})

        await RequestLogMiddleware(app)(
            _scope("/api/metrics"),
            AsyncMock(return_value={"type": "http.request", "body": b""}),
            AsyncMock(),
        )

    requests.labels.assert_not_called()
    duration.labels.assert_not_called()


@pytest.mark.asyncio
async def test_unhandled_exception_counted_as_500():
    with (
        patch.object(rl_mod, "http_requests_total") as requests,
        patch.object(rl_mod, "http_request_duration_seconds"),
    ):
        async def app(scope, receive, send):
            raise RuntimeError("boom")

        with pytest.raises(RuntimeError):
            await RequestLogMiddleware(app)(
                _scope("/api/retrieval-logs", "/api/retrieval-logs"),
                AsyncMock(return_value={"type": "http.request", "body": b""}),
                AsyncMock(),
            )

    requests.labels.assert_called_once_with(
        method="GET", endpoint="/api/retrieval-logs", status="500"
    )


def test_endpoint_label_normalizes_dynamic_segments():
    scope = _scope("/api/knowledge-items/123e4567-e89b-12d3-a456-426614174000/detail")
    assert _endpoint_label(scope) == "/api/knowledge-items/*/detail"


def test_pool_metrics_sampled_on_checkout():
    pool = MagicMock()
    pool.checkedout.return_value = 3
    pool.size.return_value = 2

    with (
        patch.object(database_mod, "db_pool_active") as active,
        patch.object(database_mod, "db_pool_overflow") as overflow,
    ):
        database_mod._sample_pool_metrics(pool)

    active.set.assert_called_once_with(3)
    overflow.set.assert_called_once_with(1)


def test_pool_metrics_without_size_support():
    pool = MagicMock(spec=["checkedout"])
    pool.checkedout.return_value = 1

    with (
        patch.object(database_mod, "db_pool_active") as active,
        patch.object(database_mod, "db_pool_overflow") as overflow,
    ):
        database_mod._sample_pool_metrics(pool)

    active.set.assert_called_once_with(1)
    overflow.set.assert_called_once_with(0)
