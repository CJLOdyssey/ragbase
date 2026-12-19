import pytest
from domain.capabilities import CAPABILITIES, validate_capabilities


def test_capabilities_enum_matches_spec():
    assert CAPABILITIES == (
        "llm", "embedding", "rerank", "speech2text", "tts",
    )


@pytest.mark.parametrize(
    "caps,expected_error",
    [
        (["llm"], None),
        (["llm", "embedding"], None),
        ([], None),
        (["image"], "未知能力: image"),
        (["moderation"], "未知能力: moderation"),
        (["general"], "未知能力: general"),
        (["llm", "audio"], "未知能力: audio"),
        (["tool"], "未知能力: tool"),
    ],
)
def test_validate_capabilities(caps, expected_error):
    assert validate_capabilities(caps) == expected_error
