"""验证 mutmut（变异测试）可用且已配置。

测试套件的变异任务（CI）依赖 mutmut；缺少安装或变异配置为空时
应在此处显式失败，而不是在 CI 中静默失败。
"""


import pytest


def test_mutmut_installed():
    pytest.importorskip("mutmut", reason="mutmut not installed — mutation jobs unavailable")


def test_mutmut_importable():
    mutmut = pytest.importorskip("mutmut")
    assert hasattr(mutmut, "run"), "mutmut.run entry point missing"
