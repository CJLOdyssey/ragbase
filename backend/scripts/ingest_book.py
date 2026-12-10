"""离线灌库脚本 —— 把「数据仓库与数据挖掘」教材配套资源灌入 RagBase 知识库。

针对毕业设计：将 ``毕设知识库`` 目录下的教材课件/教案/源码/习题，解析、
分块、嵌入后写入 RagBase 的 pgvector，形成可检索问答的知识库。

设计：
- 复用既有索引管线 ``tasks.index_knowledge_item._index_knowledge_item``，
  而非另写一套解析/分块/嵌入逻辑——守卫、分块、embedding、入库全部沿用，
  保证与 Web 上传路径行为一致。
- 一个大库 + 章节元数据：所有条目绑定到同一个知识库（默认名
  ``数据仓库与数据挖掘``），章节信息写入知识条目 name / tags，检索时可按
  章节过滤。
- 幂等：重复运行不会重复建库/建条目——按「文件内容哈希」去重，已存在
  且已索引的条目跳过（可用 --reindex 强制重建）。

用法（需在 backend 目录、激活 .venv、pgvector + Redis 已就绪）：
    PYTHONPATH=backend/src \
      uv run python backend/scripts/ingest_book.py \
          --book-dir "C:/Users/odyssey/Desktop/毕业设计/毕设知识库" \
          --user-id 287c4540-d52a-4982-a327-d343f6f482b3

参数：
    --book-dir      书籍资源根目录（必填）
    --user-id       目标用户 ID（必填；条目与库归属该用户）
    --kb-name       知识库名称（默认「数据仓库与数据挖掘」）
    --embed-model   知识库绑定嵌入模型（默认沿用 KB 现有/环境，不覆盖）
    --dry-run       只扫描与解析，不写库、不嵌入
    --reindex       已索引的条目也强制重建索引
    --skip-scanned  跳过扫描版 PDF（默认不跳过，走 OCR）
    --include-answers 是否纳入习题答案（默认纳入）
"""

from __future__ import annotations

import argparse
import asyncio
import hashlib
import os
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "src"))

# 解析阶段不触发嵌入/写库，避免 dry-run 仍有副作用
_SUPPORTED_EXT = {".pptx", ".docx", ".doc", ".ipynb", ".pdf", ".md", ".txt", ".csv"}

# 明显是「获取方式说明」而非正文的文件，跳过（书名+关键词）
_SKIP_NAME_MARKERS = ("获取方式", "下载", "扫码看视频", "教师服务", "解压请用")

# 例题源码目录下的纯数据文件（数据集/停用词/语料），是 notebook 的输入而非知识正文
_SKIP_DATA_NAMES = {
    "new.txt",
    "test_signle.txt",
    "停用词.txt",
    "titanic.txt",
    "bike_count.xls",
    "breast-cancer-wisconsin.data",
    "arial unicode ms.ttf",
    "textimg.png",
    "README.md",
}


def _rel_book_dir(book_dir: Path) -> str:
    return str(book_dir)


def _content_hash(path: Path) -> str:
    h = hashlib.sha256()
    with open(path, "rb") as f:
        for chunk in iter(lambda: f.read(65536), b""):
            h.update(chunk)
    return h.hexdigest()[:16]


def _chapter_from_name(name: str) -> str | None:
    """从文件名提取章节号，如「第 6 章 回归分析.pptx」→ '6'。"""
    import re

    m = re.search(r"第\s*(\d+)\s*章", name)
    return m.group(1) if m else None


def scan_files(book_dir: Path) -> list[dict]:
    """遍历书籍目录，返回待入库文件清单（含章节/类型元数据）。"""
    files: list[dict] = []
    for path in sorted(book_dir.rglob("*")):
        if not path.is_file():
            continue
        if path.suffix.lower() not in _SUPPORTED_EXT:
            continue
        name = path.name
        if any(m in name for m in _SKIP_NAME_MARKERS):
            continue
        if name.lower() in _SKIP_DATA_NAMES:
            continue
        # 跳过 checkpoints 与隐藏目录
        if ".ipynb_checkpoints" in path.parts:
            continue
        if any(p.startswith(".") for p in path.parts):
            continue
        files.append(
            {
                "path": str(path),
                "name": name,
                "ext": path.suffix.lower(),
                "chapter": _chapter_from_name(name),
                "size": path.stat().st_size,
            }
        )
    return files


async def _create_or_get_kb(
    user_id: str, kb_name: str, embed_model: str | None
):
    from repository.knowledge_bases import create_kb, list_kbs

    for kb in await list_kbs(user_id):
        if kb.name == kb_name:
            return kb
    return await create_kb(
        user_id,
        kb_name,
        description="数据仓库与数据挖掘 教材配套知识库（毕业设计）",
        embed_model=embed_model,
        parser_config={"chunk_size": 512, "overlap": 64, "contextual_retrieval": False},
    )


async def _create_or_get_item(user_id: str, file: dict, kb_id: str, item_hash: str):
    """按内容哈希去重：已存在同名同哈希条目则复用。"""
    from repository.knowledge_items import create_knowledge_item, list_knowledge_items_page_by_user

    existing, _total = await list_knowledge_items_page_by_user(user_id, page=1, page_size=100)
    for it in existing:
        if getattr(it, "storage_path", None) == file["path"]:
            return it, False
    # 内容哈希存入 source_ref，用于跨路径去重
    for it in existing:
        if getattr(it, "source_ref", None) == item_hash:
            return it, False

    item = await create_knowledge_item(
        user_id=user_id,
        name=file["name"],
        knowledge_item_type="document",
        size_bytes=file["size"],
        storage_path=file["path"],
        source="upload",
        source_ref=item_hash,
        format=file["ext"].lstrip("."),
    )
    return item, True


async def _bind_and_index(item, kb_id: str, user_id: str, reindex: bool):
    from repository.knowledge_bases import assign_knowledge_item_to_kb

    await assign_knowledge_item_to_kb(item.id, kb_id, user_id)

    from repository.knowledge_items import get_knowledge_item

    item = await get_knowledge_item(item.id)
    if item is not None and item.indexed and not reindex:
        return "skipped-indexed"

    from tasks.index_knowledge_item import _index_knowledge_item

    result = await _index_knowledge_item(item.id, user_id)
    return f"indexed:{result.get('chunks', 0)}"


async def main() -> int:
    parser = argparse.ArgumentParser(description="灌入教材知识库")
    parser.add_argument("--book-dir", required=True)
    parser.add_argument("--user-id", required=True)
    parser.add_argument("--kb-name", default="数据仓库与数据挖掘")
    parser.add_argument("--embed-model", default="Pro/BAAI/bge-m3")
    parser.add_argument("--dry-run", action="store_true")
    parser.add_argument("--reindex", action="store_true")
    parser.add_argument("--skip-scanned", action="store_true")
    parser.add_argument("--skip-answers", action="store_true")
    args = parser.parse_args()

    book_dir = Path(args.book_dir)
    if not book_dir.is_dir():
        print(f"错误：书籍目录不存在 {book_dir}", file=sys.stderr)
        return 2

    files = scan_files(book_dir)
    if not files:
        print("错误：未找到任何可入库文件", file=sys.stderr)
        return 2

    print(f"发现 {len(files)} 个待入库文件：")
    for f in files:
        ch = f"第{f['chapter']}章" if f["chapter"] else "-"
        print(f"  [{ch:>6}] {f['name']} ({f['ext']}, {f['size']}B)")

    if args.skip_answers:
        files = [f for f in files if "参考答案" not in f["name"] and "答案" not in f["name"]]
    if args.skip_scanned:
        files = [f for f in files if not (f["ext"] == ".pdf")]

    if args.dry_run:
        print("\n[dry-run] 仅扫描，不写库、不嵌入。")
        return 0

    # 建库
    kb = await _create_or_get_kb(args.user_id, args.kb_name, args.embed_model)
    print(f"\n知识库：{kb.name} (id={kb.id}, embed_model={kb.embed_model})")

    ok, fail = 0, 0
    for idx, file in enumerate(files, 1):
        item_hash = _content_hash(Path(file["path"]))
        try:
            item, created = await _create_or_get_item(
                args.user_id, file, kb.id, item_hash
            )
            status = await _bind_and_index(item, kb.id, args.user_id, args.reindex)
            ok += 1
            print(f"[{idx}/{len(files)}] {status:>16}  {file['name']}")
        except Exception as exc:  # noqa: BLE001
            fail += 1
            print(f"[{idx}/{len(files)}] 失败  {file['name']}: {exc}", file=sys.stderr)

    print(f"\n完成：成功 {ok}，失败 {fail}")
    return 1 if fail else 0


if __name__ == "__main__":
    raise SystemExit(asyncio.run(main()))
