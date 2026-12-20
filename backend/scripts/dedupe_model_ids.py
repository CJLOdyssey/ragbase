#!/usr/bin/env python
"""审计并清理同一用户、同一供应商下的重复模型 ID。

默认只读（dry-run）；确认清单后使用 ``--apply`` 才会修改数据。
每个重复组优先保留有实际调用记录、可解密的 Key；其余条件相同时保留
创建时间最早的 Key。从后续 Key 中移除重复模型；若后续 Key 的模型被
清空，则删除该 Key（历史用量日志保留）。

用法（在 backend 目录下）：
    python scripts/dedupe_model_ids.py
    python scripts/dedupe_model_ids.py --apply
    python scripts/dedupe_model_ids.py --dsn sqlite+aiosqlite:///dev-ui.db
"""

from __future__ import annotations

import argparse
import asyncio
import sys
from collections import defaultdict
from pathlib import Path

BACKEND_DIR = Path(__file__).resolve().parents[1]
SRC_DIR = BACKEND_DIR / "src"
sys.path.insert(0, str(SRC_DIR))

try:  # 与运行时同源，保证 DATABASE_URL 一致
    from dotenv import load_dotenv

    load_dotenv(BACKEND_DIR / ".env")
except Exception:  # pragma: no cover
    pass

from core.infra.database import get_session_factory  # noqa: E402
from core.infra.key_vault import try_decrypt_api_key  # noqa: E402
from orm import KeyUsageLog, UserApiKey  # noqa: E402
from repository.keys_crud_core import _normalize_provider, _parse_models  # noqa: E402
from sqlalchemy import func, select  # noqa: E402
from sqlalchemy.ext.asyncio import async_sessionmaker, create_async_engine  # noqa: E402


def _created_order(key: UserApiKey) -> tuple[float, str]:
    created = key.created_at
    return (created.timestamp() if created else 0.0, key.id)


def _key_rank(key: UserApiKey, usage_counts: dict[str, int]) -> tuple[int, int, float, str]:
    """优先保留有实际调用记录的 Key，其次保留可解密的 Key。"""
    has_usage = 0 if usage_counts.get(key.id, 0) else 1
    decryptable = 0 if try_decrypt_api_key(key.encrypted_key) is not None else 1
    return (has_usage, decryptable, *_created_order(key))


def _label(key: UserApiKey) -> str:
    return key.label or key.id


async def _run(apply: bool, dsn: str | None) -> int:
    engine = create_async_engine(dsn) if dsn else None
    factory = async_sessionmaker(engine, expire_on_commit=False) if engine else get_session_factory()

    try:
        async with factory() as session:
            keys = list(
                (
                    await session.execute(
                        select(UserApiKey).order_by(UserApiKey.created_at, UserApiKey.id)
                    )
                )
                .scalars()
                .all()
            )

            # (user, normalized provider, model) -> keys that carry it
            usage_counts = dict(
                (
                    await session.execute(
                        select(KeyUsageLog.key_id, func.count()).group_by(KeyUsageLog.key_id)
                    )
                ).all()
            )
            owners: dict[tuple[str, str, str], list[UserApiKey]] = defaultdict(list)
            for key in keys:
                for model in dict.fromkeys(_parse_models(key.models)):
                    owners[(key.user_id, _normalize_provider(key.provider), model)].append(key)

            duplicate_groups = {
                triple: sorted(group, key=lambda key: _key_rank(key, usage_counts))
                for triple, group in owners.items()
                if len(group) > 1
            }

            print(f"Scanned {len(keys)} key(s); found {len(duplicate_groups)} duplicate model group(s).")
            if not duplicate_groups:
                print("No duplicate models found.")
                return 0

            planned: dict[str, set[str]] = defaultdict(set)
            for (user_id, provider, model), group in sorted(duplicate_groups.items()):
                keeper = group[0]
                print(f"\n[user {user_id}] [{provider or '(empty)'}] {model}")
                print(f"  keep   : {keeper.id}  {_label(keeper)}")
                for other in group[1:]:
                    planned[other.id].add(model)
                    print(f"  remove : {other.id}  {_label(other)}")

            if not apply:
                print("\nDry-run only. Re-run with --apply after reviewing the plan.")
                return 0

            updated = 0
            deleted = 0
            for key in keys:
                remove_models = planned.get(key.id)
                if not remove_models:
                    continue

                original_models = _parse_models(key.models)
                remaining = [m for m in dict.fromkeys(original_models) if m not in remove_models]
                if key.model_types:
                    key.model_types = {
                        model: value
                        for model, value in key.model_types.items()
                        if model not in remove_models
                    }
                if key.advanced_config:
                    key.advanced_config = {
                        model: value
                        for model, value in key.advanced_config.items()
                        if model not in remove_models
                    }

                if not remaining:
                    await session.delete(key)
                    deleted += 1
                    print(f"Deleted empty key: {key.id}  {_label(key)}")
                else:
                    key.models = ",".join(remaining)
                    updated += 1
                    print(
                        f"Updated key: {key.id}  {_label(key)} | "
                        f"{','.join(original_models)} -> {','.join(remaining)}"
                    )

            await session.commit()
            print(f"\nApplied: {updated} key(s) updated, {deleted} empty key(s) deleted.")
            return 0
    finally:
        if engine is not None:
            await engine.dispose()


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument(
        "--apply",
        action="store_true",
        help="执行清理；不传时只输出 dry-run 审计清单",
    )
    parser.add_argument("--dsn", help="覆盖数据库连接串，默认使用 backend/.env 的 DATABASE_URL")
    args = parser.parse_args()
    return asyncio.run(_run(args.apply, args.dsn))


if __name__ == "__main__":
    raise SystemExit(main())
