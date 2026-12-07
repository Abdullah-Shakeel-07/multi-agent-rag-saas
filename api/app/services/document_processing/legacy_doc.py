"""
Text extraction for legacy Word files (.doc, Word 97-2003).

Reads the binary format directly (MS-DOC piece table), so no Word, LibreOffice
or other system tool is needed on the server. Only the main text is extracted:
headers, footers, footnotes and text boxes are skipped.
"""

import io
import re
import struct

import olefile

from app.core.exceptions import ValidationError

_UNREADABLE = "This .doc file could not be read. Save it as DOCX or PDF and upload it again."


def extract_text_from_doc(file_content: bytes) -> str:
    """Return the main text of a Word 97-2003 document."""
    if not olefile.isOleFile(io.BytesIO(file_content)):
        raise ValidationError(_UNREADABLE)
    try:
        with olefile.OleFileIO(io.BytesIO(file_content)) as ole:
            word = ole.openstream("WordDocument").read()
            magic, version = struct.unpack_from("<HH", word, 0)
            flags = struct.unpack_from("<H", word, 0x0A)[0]
            if magic != 0xA5EC or version < 0xC1:  # Word 95 or older
                raise ValidationError(_UNREADABLE)
            if flags & 0x0100:
                raise ValidationError("This .doc file is password protected. Remove the password and upload it again.")
            table = ole.openstream("1Table" if flags & 0x0200 else "0Table").read()
        return _clean(_read_pieces(word, table))
    except (OSError, struct.error, ValueError, IndexError) as error:
        raise ValidationError(_UNREADABLE) from error


def _read_pieces(word: bytes, table: bytes) -> str:
    """Join the text pieces, which can be stored out of order in the file."""
    text_length = struct.unpack_from("<I", word, 0x4C)[0]
    clx_start, clx_size = struct.unpack_from("<II", word, 0x1A2)
    if text_length > len(word):
        raise ValueError("invalid text length")

    clx = table[clx_start:clx_start + clx_size]
    position = 0
    while clx[position] == 0x01:  # skip formatting blocks before the piece table
        position += 3 + struct.unpack_from("<H", clx, position + 1)[0]
    if clx[position] != 0x02:
        raise ValueError("missing piece table")
    size = struct.unpack_from("<I", clx, position + 1)[0]
    pieces = clx[position + 5:position + 5 + size]
    count = (size - 4) // 12
    bounds = struct.unpack_from(f"<{count + 1}I", pieces, 0)

    parts = []
    for i in range(count):
        start, end = bounds[i], min(bounds[i + 1], text_length)
        if start >= text_length:
            break
        if end < start:
            raise ValueError("invalid piece order")
        location = struct.unpack_from("<I", pieces, (count + 1) * 4 + i * 8 + 2)[0]
        offset = location & 0x3FFFFFFF
        if location & 0x40000000:  # one byte per character
            offset //= 2
            parts.append(word[offset:offset + end - start].decode("cp1252", errors="replace"))
        else:
            parts.append(word[offset:offset + (end - start) * 2].decode("utf-16-le", errors="replace"))
    return "".join(parts)


def _clean(text: str) -> str:
    """Drop field codes (e.g. HYPERLINK) and turn Word control characters into plain text."""
    visible = []
    fields = []  # one entry per open field: True while inside its hidden code
    for char in text:
        if char == "\x13":
            fields.append(True)
        elif char == "\x14" and fields:
            fields[-1] = False
        elif char == "\x15" and fields:
            fields.pop()
        elif not any(fields):
            visible.append(char)
    text = "".join(visible)
    text = text.replace("\x07\x07", "\n").replace("\x07", "\t")  # table rows and cells
    text = text.replace("\r", "\n").replace("\x0b", "\n").replace("\x0c", "\n\n").replace("\x1e", "-")
    return re.sub(r"[\x00-\x08\x0e-\x1f]", "", text).strip()
