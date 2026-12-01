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
    if suffix == ".xlsx":
        return _extract_xlsx(p)
    if suffix == ".pptx":
        return _extract_pptx(p)
    if suffix in (".html", ".htm"):
        return _extract_html(p)
    # .doc/.xls/.ppt (legacy OLE) 无轻量解析，退化为文本读取（乱码但不抛异常）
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

    reader = PdfReader(str(path))
    return "\n\n".join(page.extract_text() or "" for page in reader.pages)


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
        return {
            "author": getattr(info, "author", None),
            "creation_date": getattr(info, "creation_date", None),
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
