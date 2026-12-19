"""backend/orm/ 测试——ORM 表定义。"""
import os

os.environ["DATABASE_URL"] = "sqlite+aiosqlite:///:memory:"

EXPECTED_TABLES = {
    "attachments",
    "audit_logs",
    "chat_messages",
    "feedback_logs",
    "feedback_reviews",
    "health_score_snapshots",
    "kb_export_jobs",
    "kb_import_item_maps",
    "kb_import_jobs",
    "key_usage_logs",
    "knowledge_bases",
    "knowledge_items",
    "memory_entries",
    "monitoring_settings",
    "ocr_page_cache",
    "project_runs",
    "prompts",
    "refresh_tokens",
    "retrieval_logs",
    "roles",
    "sessions",
    "shadow_retrieval_logs",
    "user_api_keys",
    "user_roles",
    "users",
}


def test_tables_registered():
    import orm  # noqa: F401
    from core.base import Base

    tables = {t.name for t in Base.metadata.sorted_tables}
    assert tables == EXPECTED_TABLES
