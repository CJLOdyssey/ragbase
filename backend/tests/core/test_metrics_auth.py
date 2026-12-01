from types import SimpleNamespace
from unittest.mock import patch

import pytest
from core.app import metrics
from fastapi import Response


def _request(authorization: str = "") -> SimpleNamespace:
    return SimpleNamespace(headers={"Authorization": authorization})


@pytest.mark.parametrize("token", ["", "wrong-token"])
async def test_production_metrics_rejects_missing_or_wrong_token(monkeypatch, token):
    monkeypatch.setenv("RAGBASE_ENV", "production")
    monkeypatch.setenv("METRICS_TOKEN", token)
    with patch("core.infra.metrics.metrics_endpoint", return_value=Response("ok")) as endpoint:
        response = await metrics(_request())
    if token:
        assert response.status_code == 401
    else:
        assert response.status_code == 404
    endpoint.assert_not_called()


async def test_production_metrics_accepts_exact_bearer_token(monkeypatch):
    monkeypatch.setenv("RAGBASE_ENV", "production")
    monkeypatch.setenv("METRICS_TOKEN", "correct-token")
    with patch("core.infra.metrics.metrics_endpoint", return_value=Response("ok")) as endpoint:
        response = await metrics(_request("Bearer correct-token"))
    assert response.status_code == 200
    endpoint.assert_called_once()


async def test_development_metrics_remains_available_without_token(monkeypatch):
    monkeypatch.setenv("RAGBASE_ENV", "development")
    monkeypatch.delenv("METRICS_TOKEN", raising=False)
    with patch("core.infra.metrics.metrics_endpoint", return_value=Response("ok")) as endpoint:
        response = await metrics(_request())
    assert response.status_code == 200
    endpoint.assert_called_once()
