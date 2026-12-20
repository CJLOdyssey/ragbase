"""教材知识库检索评测 —— 验证「数据仓库与数据挖掘」RAG 知识库的检索有效性。

与 eval_rag.py（针对 SPEC.md 离线语料）不同，本脚本直接评测已灌入 pgvector 的
教材知识库：用一组教材知识点构造查询，检查 top_k 召回是否命中预期来源/关键词。

输出：控制台指标 + Markdown 报告（output/textbook_rag_eval.md）。

用法（需 pgvector + 已配置 embedding key）：
    PYTHONPATH=backend/src uv run python backend/scripts/eval_textbook.py \
        --user-id <user-id> \
        --kb-name <knowledge-base-name>
"""

from __future__ import annotations

import argparse
import asyncio
import sys
import time
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "src"))

# 评测用例：query → (预期命中的来源文件名关键字, 预期出现在召回文本中的关键词)
CASES = [
    ("什么是数据仓库？", "数据仓库", ["面向主题", "集成"]),
    ("数据仓库和操作型数据库有什么区别", "数据仓库", ["事务处理", "分析"]),
    ("数据挖掘的主要任务有哪些", "数据挖掘", ["分类", "聚类"]),
    ("数据预处理包含哪些步骤", "数据预处理", ["清洗", "集成"]),
    ("什么是关联规则的支持度和置信度", "关联", ["支持度", "置信度"]),
    ("K-Means 聚类算法如何实现", "聚类", ["KMeans", "聚类"]),
    ("线性回归模型如何做参数估计", "回归", ["回归", "参数"]),
    ("神经网络的 BP 算法原理", "神经网络", ["神经网络", "BP"]),
    ("什么是离群点检测", "离群点", ["离群点"]),
    ("OLTP 和 OLAP 的全称是什么", "数据仓库", ["OLTP", "OLAP"]),
]


async def main() -> int:
    parser = argparse.ArgumentParser(description="教材知识库检索评测")
    parser.add_argument("--user-id", required=True)
    parser.add_argument("--kb-name", required=True)
    parser.add_argument("--top-k", type=int, default=5)
    args = parser.parse_args()

    from rag.rag_embedding import EmbeddingProvider
    from rag.rag_pipeline import retrieve_results_and_context
    from repository.knowledge_bases import list_kbs

    kb = next((k for k in await list_kbs(args.user_id) if k.name == args.kb_name), None)
    if kb is None:
        print("错误：未找到知识库", file=sys.stderr)
        return 2

    from repository.keys_resolve import get_embedding_config

    cfg = await get_embedding_config(args.user_id, preferred_model=kb.embed_model)
    if cfg is None:
        print("错误：embedding 配置不可用", file=sys.stderr)
        return 2
    provider = EmbeddingProvider(
        api_key=cfg["api_key"], model=cfg["model"], base_url=cfg["base_url"]
    )

    hits = 0
    keyword_hits = 0
    rows: list[str] = []
    t0 = time.time()
    for query, source_kw, keywords in CASES:
        _ctx, sources = await retrieve_results_and_context(
            query, args.user_id, top_k=args.top_k, provider=provider
        )
        names = [str(s.get("knowledge_item_name") or "") for s in sources]
        texts = " ".join(str(s.get("text") or "") for s in sources)
        src_hit = any(source_kw in n for n in names)
        kw_hit = all(k in texts for k in keywords)
        hits += int(src_hit)
        keyword_hits += int(kw_hit)
        top = names[0] if names else "（无召回）"
        rows.append(
            f"| {query} | {source_kw} | {'✓' if src_hit else '✗'} | "
            f"{'✓' if kw_hit else '✗'} | {top[:40]} |"
        )
        print(
            f"[{'✓' if src_hit else '✗'}{'✓' if kw_hit else '✗'}] {query} "
            f"→ 命中来源={src_hit} 关键词={kw_hit} top1={top[:30]}"
        )

    elapsed = time.time() - t0
    n = len(CASES)
    recall = hits / n
    kw_rate = keyword_hits / n

    report = [
        "# 教材知识库 RAG 检索评测报告",
        "",
        f"- 知识库：{kb.name}（{kb.id}）",
        f"- 嵌入模型：{kb.embed_model}",
        f"- 评测时间：{time.strftime('%Y-%m-%d %H:%M:%S')}",
        f"- 用例数：{n}，top_k：{args.top_k}，耗时：{elapsed:.1f}s",
        "",
        "## 指标",
        "",
        "| 指标 | 值 |",
        "| --- | --- |",
        f"| 来源命中率（source_hit@5）| {recall:.0%}（{hits}/{n}）|",
        f"| 关键词覆盖率（keyword_coverage@5）| {kw_rate:.0%}（{keyword_hits}/{n}）|",
        "",
        "## 逐例结果",
        "",
        "| 查询 | 预期来源 | 来源命中 | 关键词覆盖 | Top1 来源 |",
        "| --- | --- | --- | --- | --- |",
        *rows,
        "",
        "## 说明",
        "",
        "- 来源命中：top_k 中是否出现预期章节/资源（验证检索定位能力）。",
        "- 关键词覆盖：top_k 文本是否包含预期知识点关键词（验证内容完整性）。",
        "- 数据来自已灌入 pgvector 的教材知识库，检索走生产混合检索（HNSW + pg_trgm + RRF）。",
    ]
    out = Path(__file__).resolve().parents[2] / "output" / "textbook_rag_eval.md"
    out.parent.mkdir(parents=True, exist_ok=True)
    out.parent.mkdir(parents=True, exist_ok=True)
    out.write_text("\n".join(report), encoding="utf-8")
    print(f"\n评测报告已写入: {out}")
    print(f"来源命中率 {recall:.0%} | 关键词覆盖率 {kw_rate:.0%}")
    return 0


if __name__ == "__main__":
    raise SystemExit(asyncio.run(main()))
