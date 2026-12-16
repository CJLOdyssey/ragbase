"""用于资源索引的文档文本提取。

按后缀驱动：PDF → pypdf；DOCX/XLSX/PPTX → zipfile + 经由 defusedxml 解析 XML
（强化 XXE 防护——上传文件属于不可信输入）；HTML 剥离标签；
CSV/TXT/MD 按 UTF-8 文本读取。
"""

import re
import zipfile
from pathlib import Path
from typing import Any

from defusedxml import ElementTree  # type: ignore[import-untyped]

_DOCX_NS = {"w": "http://schemas.openxmlformats.org/wordprocessingml/2006/main"}
_XLSX_NS = {
    "s": "http://schemas.openxmlformats.org/spreadsheetml/2006/main",
    "r": "http://schemas.openxmlformats.org/officeDocument/2006/relationships",
}
# XLSX cell types: s=shared string (index into sharedStrings.xml), inlineStr=inline text
_XLSX_SHARED = "s"
_XLSX_INLINE = "inlineStr"
_PPTX_NS = {"a": "http://schemas.openxmlformats.org/drawingml/2006/main"}


def extract_text(path: str | Path) -> str:
    """按扩展名从资源文件中提取可读文本。"""
    p = Path(path)
    suffix = p.suffix.lower()
    if suffix == ".pdf":
        return _extract_pdf(p)
    if suffix == ".docx":
        return _extract_docx(p)
    if suffix == ".doc":
        return _extract_doc(p)
    if suffix == ".xlsx":
        return _extract_xlsx(p)
    if suffix == ".pptx":
        return _extract_pptx(p)
    if suffix == ".ipynb":
        return _extract_ipynb(p)
    if suffix in (".html", ".htm"):
        return _extract_html(p)
    # .xls/.ppt (legacy OLE) 无轻量解析，退化为文本读取（乱码但不抛异常）
    # .csv/.txt/.md/.json 等直接按文本读取
    return p.read_text(encoding="utf-8", errors="ignore")


def extract_metadata(path: str | Path) -> dict[str, str | None]:
    """从资源文件中提取文档级元数据（作者、日期、标题）。

    返回包含以下键的字典：author、creation_date、title。当该属性不可用或
    文件类型不支持时，值为 None。
    """
    p = Path(path)
    suffix = p.suffix.lower()
    if suffix == ".pdf":
        return _extract_pdf_metadata(p)
    if suffix == ".docx":
        return _extract_docx_metadata(p)
    return {"author": None, "creation_date": None, "title": None}


def _extract_pdf(path: Path) -> str:
    from pypdf import PdfReader

    try:
        reader = PdfReader(str(path))
    except Exception:
        # 结构损坏/截断的 PDF（如超大扫描件）pypdf 可能直接抛异常，
        # 返回空串交由上层走 OCR 兜底，而不是让索引整体失败。
        return ""
    try:
        return "\n\n".join(page.extract_text() or "" for page in reader.pages)
    except Exception:
        return ""


def _extract_doc(path: Path) -> str:
    """从旧版 .doc（OLE 复合文档）中提取文本。

    优先用 ``olefile`` 直接读 WordDocument 流里可解码的文本；不可用时退回
    ``pymupdf``（部分环境可打开旧 doc）。二者都失败则返回空串，由调用方
    决定是否降级。旧 .doc 是二进制格式，不能按 UTF-8 直接 read_text。
    """
    text = _extract_doc_via_olefile(path)
    if text.strip():
        return text
    return _extract_doc_via_mupdf(path)


def _extract_doc_via_olefile(path: Path) -> str:
    """从旧版 .doc（OLE 复合文档）的 WordDocument 流中提取中文正文。

    中文 Word 文档正文以 UTF-16LE 存储，配合 FIB 的 piece table（CLX）
    记录分片偏移。这里用启发式：直接以 UTF-16LE 解码 WordDocument 流，
    再过滤掉控制字符与孤立噪声，保留可读的中文/ASCII 文本段。
    """
    try:
        # olefile 是解析旧版 .doc 的可选依赖，未安装时退化而非报错。
        import olefile  # type: ignore[import-untyped]  # noqa: PLC0415 — 可选依赖，缺失时降级
    except ImportError:
        return ""
    if not olefile.isOleFile(str(path)):
        return ""
    try:
        ole = olefile.OleFileIO(str(path))
    except OSError:
        return ""
    try:
        if not ole.exists("WordDocument"):
            return ""
        raw = ole.openstream("WordDocument").read()
    finally:
        ole.close()

    import re as _re

    # 优先按 UTF-16LE 解码（中文 Word 正文），容错处理奇数长度。
    text = _decode_word_utf16(raw)
    # 清理：去掉控制字符（保留换行），压缩空白，剔除孤立符号噪声。
    cleaned = _re.sub(r"[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]", "", text)
    lines = [ln.strip() for ln in cleaned.splitlines() if _has_meaningful_text(ln)]
    return "\n".join(lines)


def _decode_word_utf16(raw: bytes) -> str:
    """把 WordDocument 流按 UTF-16LE 解码，跳过明显的非文本区。

    Word 正文流混杂 FIB 头部与正文，直接整段 UTF-16LE 解码会带出大量
    控制字符噪声；这里逐段扫描，只保留「连续可打印字符」构成的高频片段。
    """

    out: list[str] = []
    i = 0
    n = len(raw)
    # 按 2 字节步进解码，累积连续的可读字符
    buf: list[str] = []
    while i + 1 < n:
        try:
            ch = raw[i : i + 2].decode("utf-16-le")
        except UnicodeDecodeError:
            i += 2
            continue
        i += 2
        cp = ord(ch)
        # 可读：汉字 / 常用全角 / ASCII 可见字符 / 换行制表
        if (
            0x4E00 <= cp <= 0x9FFF
            or 0x3000 <= cp <= 0x303F
            or 0xFF00 <= cp <= 0xFFEF
            or 0x20 <= cp <= 0x7E
            or ch in ("\n", "\r", "\t")
        ):
            buf.append(ch)
        else:
            if len(buf) >= 2:
                seg = "".join(buf)
                if _has_meaningful_text(seg):
                    out.append(seg)
            buf = []
    if len(buf) >= 2:
        seg = "".join(buf)
        if _has_meaningful_text(seg):
            out.append(seg)
    return "\n".join(out)


def _has_meaningful_text(s: str) -> bool:
    """判断一段文本是否有可读信息（至少含 2 个汉字或 3 个可读字符）。"""
    import re as _re

    han = _re.findall(r"[\u4e00-\u9fff]", s)
    ascii_readable = _re.findall(r"[A-Za-z0-9]", s)
    return len(han) >= 2 or len(ascii_readable) >= 3


def _extract_doc_via_mupdf(path: Path) -> str:
    try:
        # pymupdf 是旧 .doc 的第二方案，可选依赖，延迟导入使缺失只降级。
        import fitz  # type: ignore[import-untyped]  # noqa: PLC0415 — 可选依赖，缺失时降级
    except ImportError:
        return ""
    try:
        doc = fitz.open(str(path))
    except Exception:
        return ""
    try:
        parts = [page.get_text() for page in doc]
    finally:
        doc.close()
    return "\n\n".join(p for p in parts if p and p.strip())


def _extract_ipynb(path: Path) -> str:
    """从 Jupyter Notebook 中提取代码与 Markdown 文本。

    按 cell 顺序拼接：markdown cell 直接取文本，code cell 以
    ``[代码块]`` 标记包裹源码；输出（outputs）里的文本也一并收录，
    便于检索到示例运行结果。
    """
    # json 在本函数作用域内无需提前导入，延迟导入避免占用模块顶层命名空间。
    import json  # noqa: PLC0415 — 仅本函数用到，避免占用模块顶层命名空间

    try:
        data = json.loads(path.read_text(encoding="utf-8", errors="ignore"))
    except (json.JSONDecodeError, OSError):
        return ""
    cells = data.get("cells") or []
    parts: list[str] = []
    for cell in cells:
        if not isinstance(cell, dict):
            continue
        ctype = cell.get("cell_type")
        source = cell.get("source") or []
        if isinstance(source, str):
            source = source.splitlines(keepends=True)
        source_text = "".join(source).strip()
        if ctype == "markdown":
            if source_text:
                parts.append(source_text)
        elif ctype == "code":
            if source_text:
                parts.append(f"[代码]\n{source_text}")
            # 收集文本型输出（stdout / execute_result 的 text/plain）
            for out in cell.get("outputs") or []:
                if not isinstance(out, dict):
                    continue
                if out.get("output_type") == "stream":
                    txt = out.get("text") or []
                    if isinstance(txt, str):
                        txt = [txt]
                    joined = "".join(txt).strip()
                    if joined:
                        parts.append(f"[输出]\n{joined}")
                elif out.get("output_type") in ("execute_result", "display_data"):
                    data_out = (out.get("data") or {}).get("text/plain") or []
                    if isinstance(data_out, str):
                        data_out = [data_out]
                    joined = "".join(data_out).strip()
                    if joined:
                        parts.append(f"[输出]\n{joined}")
    return "\n\n".join(parts)


def _extract_docx(path: Path) -> str:
    """拼接 word/document.xml 中的段落文本（w:t 节点）。"""
    try:
        with zipfile.ZipFile(path) as zf:
            xml = zf.read("word/document.xml")
    except (KeyError, zipfile.BadZipFile):
        return ""
    root = ElementTree.fromstring(xml)
    paragraphs = []
    for para in root.iter(f"{{{_DOCX_NS['w']}}}p"):
        text = "".join(
            node.text or ""
            for node in para.iter(f"{{{_DOCX_NS['w']}}}t")
        ).strip()
        if text:
            paragraphs.append(text)
    return "\n\n".join(paragraphs)


def _extract_xlsx(path: Path) -> str:
    """读取所有工作表中的单元格文本，保留行顺序。

    共享字符串通过 xl/sharedStrings.xml 解析；内联字符串自带文本。
    仅产出包含文本的单元格。
    """
    try:
        with zipfile.ZipFile(path) as zf:
            shared = _xlsx_shared_strings(zf)
            sheet_names = sorted(
                n for n in zf.namelist() if re.fullmatch(r"xl/worksheets/sheet\d+\.xml", n)
            )
            rows: list[str] = []
            for sheet in sheet_names:
                rows.extend(_xlsx_sheet_rows(zf.read(sheet), shared))
    except (KeyError, zipfile.BadZipFile):
        return ""
    return "\n".join(rows)


def _xlsx_shared_strings(zf: zipfile.ZipFile) -> list[str]:
    if "xl/sharedStrings.xml" not in zf.namelist():
        return []
    root = ElementTree.fromstring(zf.read("xl/sharedStrings.xml"))
    out = []
    for si in root.iter(f"{{{_XLSX_NS['s']}}}si"):
        text = "".join(node.text or "" for node in si.iter(f"{{{_XLSX_NS['s']}}}t"))
        out.append(text)
    return out


def _xlsx_sheet_rows(xml: bytes, shared: list[str]) -> list[str]:
    root = ElementTree.fromstring(xml)
    rows: list[str] = []
    for row in root.iter(f"{{{_XLSX_NS['s']}}}row"):
        cells: list[str] = []
        for cell in row.iter(f"{{{_XLSX_NS['s']}}}c"):
            t = cell.get("t")
            text = ""
            for node in cell.iter(f"{{{_XLSX_NS['s']}}}v"):
                if t == _XLSX_SHARED:
                    idx = int(node.text or "0")
                    text = shared[idx] if idx < len(shared) else ""
                else:
                    text = node.text or ""
            if not text and t == _XLSX_INLINE:
                text = "".join(
                    node.text or ""
                    for node in cell.iter(f"{{{_XLSX_NS['s']}}}t")
                )
            if text:
                cells.append(text)
        if cells:
            rows.append(" | ".join(cells))
    return rows


def _extract_pptx(path: Path) -> str:
    """从 PPTX 幻灯片中提取文本（ppt/slides/ 中的 a:t 节点）。"""
    try:
        with zipfile.ZipFile(path) as zf:
            slide_names = sorted(
                n for n in zf.namelist() if re.fullmatch(r"ppt/slides/slide\d+\.xml", n)
            )
            texts: list[str] = []
            for name in slide_names:
                root = ElementTree.fromstring(zf.read(name))
                for node in root.iter(f"{{{_PPTX_NS['a']}}}t"):
                    if node.text and node.text.strip():
                        texts.append(node.text.strip())
            return "\n\n".join(texts)
    except (KeyError, zipfile.BadZipFile):
        return ""
    return ""


def _extract_html(path: Path) -> str:
    """剥离 HTML 标签为纯文本以便索引。"""
    raw = path.read_text(encoding="utf-8", errors="ignore")
    # 去 script/style 块
    raw = re.sub(r"(?is)<script.*?>.*?</script>", " ", raw)
    raw = re.sub(r"(?is)<style.*?>.*?</style>", " ", raw)
    text = re.sub(r"<[^>]+>", " ", raw)
    text = re.sub(r"\s+", " ", text).strip()
    return text


def _extract_pdf_metadata(path: Path) -> dict[str, str | None]:
    """从 PDF 文档信息中提取作者、创建日期和标题。"""
    try:
        from pypdf import PdfReader

        reader = PdfReader(str(path))
        info: Any = reader.metadata or {}
        creation_date = getattr(info, "creation_date", None)
        # pypdf 返回 datetime 对象，metadata 最终要 json.dumps 入 pgvector，
        # 必须在此归一化为字符串（防御性：任何类型都安全转字符串）。
        if creation_date is not None and not isinstance(creation_date, str):
            creation_date = str(creation_date)
        return {
            "author": getattr(info, "author", None),
            "creation_date": creation_date,
            "title": getattr(info, "title", None),
        }
    except Exception:
        return {"author": None, "creation_date": None, "title": None}


def _extract_docx_metadata(path: Path) -> dict[str, str | None]:
    """从 DOCX 核心属性中提取作者和标题。"""
    try:
        with zipfile.ZipFile(path) as zf:
            if "docProps/core.xml" not in zf.namelist():
                return {"author": None, "creation_date": None, "title": None}
            root = ElementTree.fromstring(zf.read("docProps/core.xml"))
            ns = {"cp": "http://schemas.openxmlformats.org/package/2006/metadata/core-properties",
                  "dc": "http://purl.org/dc/elements/1.1/",
                  "dcterms": "http://purl.org/dc/terms/"}
            author = root.findtext("dc:creator", namespaces=ns)
            title = root.findtext("dc:title", namespaces=ns)
            date = root.findtext("dcterms:created", namespaces=ns)
            return {"author": author, "creation_date": date, "title": title}
    except Exception:
        return {"author": None, "creation_date": None, "title": None}
