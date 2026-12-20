"""审计类接口的角色权限与导航数据范围测试。"""

import os
from inspect import getclosurevars
from unittest.mock import patch

import pytest
from auth.auth_jwt import create_token
from core.infra.database import get_session_factory
from fastapi.routing import APIRoute
from orm import RoleDB, UserDB, UserRoleDB
from sqlalchemy import select

pytestmark = pytest.mark.unit

AUDIT_ENDPOINTS = [
    ("GET", "/api/monitoring/summary"),
    ("GET", "/api/monitoring/health-score/history"),
    ("GET", "/api/monitoring/timeseries"),
    ("GET", "/api/monitoring/root-causes"),
    ("GET", "/api/monitoring/top-queries"),
    ("GET", "/api/monitoring/latency-heatmap"),
    ("GET", "/api/monitoring/latency-scatter"),
    ("GET", "/api/retrieval-logs"),
    ("GET", "/api/retrieval-logs/stats"),
    ("POST", "/api/rag/test-retrieval"),
]


def _request(client, method, path):
    if method == "POST":
        return client.post(path, json={"query": "权限检查"})
    return client.get(path)


async def _create_auditor_and_member() -> None:
    factory = get_session_factory()
    async with factory() as session:
        for user_id, role_name in (("auditor-login", "auditor"), ("member-login", "member")):
            role = (await session.execute(select(RoleDB).where(RoleDB.name == role_name))).scalar_one_or_none()
            assert role is not None
            session.add(
                UserDB(
                    id=user_id,
                    username=user_id,
                    email=f"{user_id}@test.com",
                    password_hash="unused",
                    is_active=True,
                    is_verified=True,
                )
            )
            await session.flush()
            session.add(UserRoleDB(user_id=user_id, role_id=role.id))
        await session.commit()


def _headers(user_id: str) -> dict[str, str]:
    token = create_token(user_id, os.environ["AUTH_SECRET"])
    return {"Authorization": f"Bearer {token}"}


@pytest.mark.parametrize("method,path", AUDIT_ENDPOINTS, ids=[path for _, path in AUDIT_ENDPOINTS])
async def test_audit_endpoints_allow_admin(client, method, path):
    with (
        patch("routers.rag_test.retrieve_sources", return_value=[]),
        patch("rag.rag_pipeline.resolve_embedding_provider", return_value=None),
    ):
        response = _request(client, method, path)
    assert response.status_code == 200, response.text


@pytest.mark.parametrize("method,path", AUDIT_ENDPOINTS, ids=[path for _, path in AUDIT_ENDPOINTS])
async def test_audit_endpoints_allow_auditor(client, method, path):
    client.portal.call(_create_auditor_and_member)
    with (
        patch("routers.rag_test.retrieve_sources", return_value=[]),
        patch("rag.rag_pipeline.resolve_embedding_provider", return_value=None),
    ):
        response = client.request(
            method,
            path,
            headers=_headers("auditor-login"),
            json={"query": "权限检查"} if method == "POST" else None,
        )
    assert response.status_code == 200, response.text


@pytest.mark.parametrize("method,path", AUDIT_ENDPOINTS, ids=[path for _, path in AUDIT_ENDPOINTS])
async def test_audit_endpoints_reject_member(client, method, path):
    client.portal.call(_create_auditor_and_member)
    response = client.request(
        method,
        path,
        headers=_headers("member-login"),
        json={"query": "权限检查"} if method == "POST" else None,
    )
    assert response.status_code == 403, response.text


@pytest.mark.parametrize("method,path", AUDIT_ENDPOINTS, ids=[path for _, path in AUDIT_ENDPOINTS])
async def test_audit_endpoints_reject_anonymous(client, method, path):
    client.cookies.clear()
    response = _request(client, method, path)
    assert response.status_code == 401, response.text


def test_all_audit_routes_declare_admin_and_auditor_dependency():
    from core.app import routers

    routes = {
        (method, route.path): route
        for module in routers
        for route in module.router.routes
        if isinstance(route, APIRoute)
        for method in route.methods
    }
    checked = 0
    for method, path in AUDIT_ENDPOINTS:
        route = routes[(method, path)]
        role_dependencies = []
        for dependant in route.dependant.dependencies:
            names = getclosurevars(dependant.call).nonlocals.get("names")
            if names is not None:
                role_dependencies.append(tuple(names))
        assert ("admin", "auditor") in role_dependencies, path
        checked += 1
    assert checked == 10


async def test_seed_creates_auditor_with_audit_permission(client):
    factory = get_session_factory()
    async with factory() as session:
        role = (await session.execute(select(RoleDB).where(RoleDB.name == "auditor"))).scalar_one_or_none()
        assert role is not None
        assert role.permissions == {"audit": True}

    from core.seed import seed_default_roles_and_admin

    await seed_default_roles_and_admin()
    async with factory() as session:
        roles = (await session.execute(select(RoleDB).where(RoleDB.name == "auditor"))).scalars().all()
        assert len(roles) == 1
        assert roles[0].permissions == {"audit": True}
