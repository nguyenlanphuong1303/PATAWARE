"""
Tiện ích dùng chung cho danh sách đen:
- Tách SĐT / STK / đường link từ ô gõ tự do "Thông tin kẻ lừa đảo".
- Chuẩn hóa giá trị trước khi lưu / so khớp (SĐT, STK chỉ giữ số; tên miền viết thường, bỏ http://, www.).
- Liệt kê các đối tượng (loại, giá trị, ngân hàng) mà một bài báo cáo nhắc tới.
"""
import re
from typing import Dict, List, Optional, Tuple
from urllib.parse import urlparse

# Thứ tự mức độ nghiêm trọng (dùng khi gộp: chỉ nâng, không hạ)
MUC_DO = {"low": 0, "medium": 1, "high": 2, "critical": 3}

_URL_RE = re.compile(r"(?:https?://[^\s,;]+|\b(?:[a-z0-9-]+\.)+[a-z]{2,}(?:/[^\s,;]*)?)", re.I)
_PHONE_RE = re.compile(r"(?<!\d)(?:\+84|84|0)(?:[\s.\-]?\d){9,10}(?!\d)")
_DIGITS_RE = re.compile(r"(?<!\d)\d(?:[\s.\-]?\d){5,18}(?!\d)")


def chuan_hoa_sdt(value: str) -> str:
    d = re.sub(r"\D", "", value or "")
    if d.startswith("84") and len(d) in (11, 12):
        d = "0" + d[2:]
    return d


def ten_mien_tu_link(value: str) -> str:
    v = (value or "").strip().lower()
    host = urlparse(v if "://" in v else f"http://{v}").hostname or ""
    return host[4:] if host.startswith("www.") else host


def chuan_hoa_gia_tri(loai: str, value: str) -> str:
    if loai == "phone":
        return chuan_hoa_sdt(value)
    if loai == "bank_account":
        return re.sub(r"\D", "", value or "")
    if loai in ("domain", "url"):
        return ten_mien_tu_link(value)
    return (value or "").strip()


def tach_thong_tin_ke_lua_dao(text: str) -> Dict[str, Optional[str]]:
    """
    Tách ô gõ tự do thành link / SĐT / STK.
    Ví dụ: "Techcombank: 1903 4567 8901, 0912345678, http://abc.xyz"
    """
    text = (text or "").strip()
    ket_qua = {"url": None, "phone": None, "bank": None}
    if not text:
        return ket_qua
    con_lai = text
    m = _URL_RE.search(con_lai)
    if m and not re.fullmatch(r"[\d.\s]+", m.group(0)):
        ket_qua["url"] = m.group(0).rstrip(".,)")
        con_lai = con_lai.replace(m.group(0), " ")
    m = _PHONE_RE.search(con_lai)
    if m and len(chuan_hoa_sdt(m.group(0))) in (10, 11):
        ket_qua["phone"] = chuan_hoa_sdt(m.group(0))
        con_lai = con_lai.replace(m.group(0), " ")
    m = _DIGITS_RE.search(con_lai)
    if m:
        so = re.sub(r"\D", "", m.group(0))
        if 6 <= len(so) <= 19:
            # Giữ tên ngân hàng nếu người dùng gõ trước số tài khoản (vd. "Techcombank: 1903...")
            truoc = con_lai[:m.start()].strip(" :-,;")
            ten_nh = truoc.split(",")[-1].strip(" :-") if truoc else ""
            if ten_nh.lower() in ("stk", "tk", "số tài khoản", "so tai khoan", "tài khoản", "account"):
                ten_nh = ""
            ket_qua["bank"] = f"{ten_nh}: {so}" if ten_nh and not ten_nh.isdigit() else so
    return ket_qua


def doi_tuong_cua_bai(story) -> List[Tuple[str, str, Optional[str]]]:
    """Các đối tượng (loại, giá trị đã chuẩn hóa, tên ngân hàng) mà bài báo cáo nhắc tới."""
    out: List[Tuple[str, str, Optional[str]]] = []
    if story.reported_scammer_phone:
        v = chuan_hoa_sdt(story.reported_scammer_phone)
        if len(v) in (10, 11):
            out.append(("phone", v, None))
    if story.reported_scammer_bank:
        raw = story.reported_scammer_bank
        so = re.sub(r"\D", "", raw.split(":")[-1])
        if 6 <= len(so) <= 19:
            ten_nh = raw.split(":")[0].strip() if ":" in raw else None
            out.append(("bank_account", so, ten_nh or None))
    if story.reported_scammer_url:
        host = ten_mien_tu_link(story.reported_scammer_url)
        if host and "." in host:
            out.append(("domain", host, None))
    return out
