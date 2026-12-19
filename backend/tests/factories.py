"""Test data factories for RagBase backend tests.

仅保留 ragbase 实际存在的资源（session）。
"""

import uuid
from dataclasses import dataclass


def _uid() -> str:
    return uuid.uuid4().hex[:12]


@dataclass
class SessionFactory:
    title: str = ""

    def build(self, **overrides) -> dict:
        data = {
            "title": self.title or f"test-session-{_uid()}",
        }
        data.update(overrides)
        return data




# 为方便起见提供的单例实例
session_factory = SessionFactory()
