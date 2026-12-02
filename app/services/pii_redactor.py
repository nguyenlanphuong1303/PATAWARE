import re
from typing import Any, Dict, List, Tuple


class PiiRedactor:
    """
    Bộ lọc bảo vệ quyền riêng tư người dùng (ScamGuard & PII Redaction):
    Tự động che mờ thông tin định danh cá nhân nhạy cảm trước khi công khai lên cộng đồng:
    - Căn cước công dân (CCCD 12 số) và Chứng minh nhân dân (CMND 9 số)
    - Số điện thoại cá nhân tại Việt Nam (chấp nhận dấu cách, dấu chấm, dấu gạch: 0987 654 321, 0987.654.321, +84...)
    - Số tài khoản ngân hàng / số thẻ (có từ khóa stk/tài khoản, hoặc dãy 10-19 chữ số đứng riêng)
    - Địa chỉ thư điện tử (Email)

    Chỉ giữ lại 3 chữ số cuối của mỗi dãy số để người đọc vẫn đối chiếu được mà không lộ thông tin.
    """

    # Đứng sau số tiền (vd. "500000000 đồng", "1000000000 vnd", "20tr") thì KHÔNG phải số định danh
    _SAU_SO_TIEN = r"(?!\s?(?:đồng|đ|₫|vnđ|vnd|usd|k|tr|triệu|nghìn|ngàn|tỷ)(?![a-zà-ỹ]))"

    # CCCD 12 số (đầu 0), CMND 9 số - không dính vào dãy số dài hơn
    CCCD_PATTERN = re.compile(r"(?<!\d)0\d{11}(?!\d)")
    CMND_PATTERN = re.compile(r"(?<![\d*])\d{9}(?!\d)" + _SAU_SO_TIEN, re.IGNORECASE)

    # SĐT Việt Nam: đầu số 03/05/07/08/09, hoặc +84 / 84; cho phép dấu cách . - giữa các nhóm số
    VN_PHONE_PATTERN = re.compile(
        r"(?<![\d*])(?:\+?84|0)[\s.\-]?[35789]\d{2}[\s.\-]?\d{3}[\s.\-]?\d{3}(?!\d)"
    )

    EMAIL_PATTERN = re.compile(r"\b[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,7}\b")

    # Số tài khoản kèm từ khóa
    BANK_ACC_PATTERN = re.compile(
        r"(?i)\b(?:stk|tk|số\s+tài\s+khoản|tài\s+khoản|account)[\s:]*([0-9]{8,19})(?!\d)"
    )
    # Dãy 10-19 chữ số đứng riêng (số tài khoản / số thẻ không kèm từ khóa)
    STANDALONE_LONG_DIGIT_PATTERN = re.compile(r"(?<![\d*])\d{10,19}(?!\d)" + _SAU_SO_TIEN, re.IGNORECASE)

    # Thứ tự ưu tiên khi hai mẫu trùng vị trí (số nhỏ = ưu tiên cao)
    _UU_TIEN = {"CCCD": 0, "SĐT": 1, "EMAIL": 2, "STK": 3, "CMND": 4}

    @classmethod
    def mask_string(cls, val: str, keep_start: int = 0, keep_end: int = 3) -> str:
        """Che phần đầu/giữa của chuỗi bằng dấu sao (*), chỉ chừa lại vài ký tự cuối."""
        val = val.strip()
        if len(val) <= keep_start + keep_end:
            return "***"
        return val[:keep_start] + "*" * (len(val) - keep_start - keep_end) + val[len(val) - keep_end:]

    @classmethod
    def _tim_thuc_the(cls, text: str) -> List[Dict[str, Any]]:
        """Tìm mọi thông tin cá nhân; mỗi mục: {type, start, end, original}. Đã loại bỏ các mục chồng lấn."""
        found: List[Dict[str, Any]] = []

        def them(loai: str, m: "re.Match", group: int = 0):
            found.append({"type": loai, "start": m.start(group), "end": m.end(group), "original": m.group(group)})

        for m in cls.CCCD_PATTERN.finditer(text):
            them("CCCD", m)
        for m in cls.VN_PHONE_PATTERN.finditer(text):
            them("SĐT", m)
        for m in cls.EMAIL_PATTERN.finditer(text):
            them("EMAIL", m)
        for m in cls.BANK_ACC_PATTERN.finditer(text):
            them("STK", m, 1)  # chỉ che phần số, giữ lại tiền tố 'stk:' / 'tài khoản'
        for m in cls.STANDALONE_LONG_DIGIT_PATTERN.finditer(text):
            them("STK", m)
        for m in cls.CMND_PATTERN.finditer(text):
            them("CMND", m)

        found.sort(key=lambda x: (x["start"], cls._UU_TIEN[x["type"]], -(x["end"] - x["start"])))
        ket_qua, last_end = [], -1
        for x in found:
            if x["start"] >= last_end:
                ket_qua.append(x)
                last_end = x["end"]
        return ket_qua

    @classmethod
    def _che(cls, loai: str, original: str) -> str:
        if loai == "EMAIL":
            user, _, domain = original.partition("@")
            return f"{cls.mask_string(user, 2, 1)}@{domain}"
        return cls.mask_string(re.sub(r"[\s.\-]", "", original) if loai == "SĐT" else original, 0, 3)

    @classmethod
    def redact(cls, text: str) -> Tuple[str, List[Dict[str, str]]]:
        """
        Che mờ thông tin cá nhân nhạy cảm khỏi văn bản.
        Trả về (văn_bản_đã_che, danh_sách_thực_thể_được_bảo_vệ).
        """
        if not text:
            return "", []

        parts, entities, pos = [], [], 0
        for m in cls._tim_thuc_the(text):
            masked = cls._che(m["type"], m["original"])
            nhan = {"CCCD": "CCCD", "CMND": "CMND", "SĐT": "SĐT", "EMAIL": "EMAIL", "STK": "STK"}[m["type"]]
            parts.append(text[pos:m["start"]])
            parts.append(f"[{nhan}:{masked}]")
            pos = m["end"]
            loai_ngoai = {"SĐT": "PHONE", "STK": "BANK_ACCOUNT"}.get(m["type"], m["type"])
            entities.append({"type": loai_ngoai, "original": m["original"], "masked": masked})
        parts.append(text[pos:])
        return "".join(parts), entities

    @classmethod
    def redact_numbered(cls, text: str) -> Tuple[str, Dict[str, str], List[Dict[str, Any]]]:
        """
        Che mờ bằng nhãn đánh số: [SĐT_1], [STK_1], [CCCD_1], [CMND_1], [EMAIL_1].

        Trả về (văn_bản_đã_che, bảng_ánh_xạ_token_sang_gốc, danh_sách_vị_trí_thay_thế)
        - bảng_ánh_xạ: {"[SĐT_1]": "0987654321", ...}
        - danh_sách_vị_trí: [{token, original, type, start_orig, end_orig, start_red, end_red}]
        """
        if not text:
            return "", {}, []

        dem: Dict[str, int] = {}
        token_map: Dict[str, str] = {}
        records: List[Dict[str, Any]] = []
        parts, pos, red_pos = [], 0, 0

        for m in cls._tim_thuc_the(text):
            giua = text[pos:m["start"]]
            parts.append(giua)
            red_pos += len(giua)

            t = m["type"]
            dem[t] = dem.get(t, 0) + 1
            token = f"[{t}_{dem[t]}]"
            token_map[token] = m["original"]
            records.append({
                "token": token, "original": m["original"], "type": t,
                "start_orig": m["start"], "end_orig": m["end"],
                "start_red": red_pos, "end_red": red_pos + len(token),
            })
            parts.append(token)
            red_pos += len(token)
            pos = m["end"]

        parts.append(text[pos:])
        return "".join(parts), token_map, records

    @classmethod
    def restore_numbered(cls, redacted_text: str, token_map: Dict[str, str]) -> str:
        """Khôi phục văn bản từ các nhãn đánh số về văn bản gốc."""
        restored = redacted_text
        for token, original in token_map.items():
            restored = restored.replace(token, original)
        return restored
