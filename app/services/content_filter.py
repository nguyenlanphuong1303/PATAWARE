import re
import unicodedata
from typing import Dict, Any, List, Optional
from urllib.parse import urlparse


def _bo_dau(s: str) -> str:
    """Bỏ dấu tiếng Việt để so khớp cụm từ ('nhà cái' -> 'nha cai')."""
    s = s.replace("đ", "d").replace("Đ", "D")
    return "".join(c for c in unicodedata.normalize("NFD", s) if unicodedata.category(c) != "Mn")


class ParentalControlFilter:
    """
    Bộ lọc cờ bạc / cá độ / game bài đổi thưởng và nội dung người lớn 18+.

    Ba lớp nhận diện:
    1. Tên miền: từ khóa dài (an toàn khi tìm theo chuỗi con) + từ khóa ngắn (chỉ khớp nguyên "token" của tên miền
       để không chặn nhầm, vd. 'daga' không khớp 'dagastore') + mẫu tên nhà cái dạng 'chữ + số + bet/vip/club'.
    2. Đường dẫn: chỉ dùng nhóm từ khóa 18+ rất đặc trưng.
    3. Văn bản / nội dung trang: cụm từ đặc trưng (đã bỏ dấu), cần >= 2 cụm khác nhau để kết luận.
    """

    # Từ khóa cờ bạc đủ dài/đặc trưng: tìm theo chuỗi con trong tên miền
    GAMBLING_STRONG = [
        "kubet", "ku789", "thabet", "tha789", "sunwin", "rikvip", "b52club", "188bet", "bet188", "jun88",
        "shbet", "f8bet", "789bet", "okvip", "789club", "taixiu", "keonhacai", "xoso66", "dagatructiep",
        "cmd368", "dafabet", "bong88", "sbobet", "sbotop", "12bet", "1xbet", "nhacai", "nohu", "xocdia",
        "baccarat", "casino", "fun88", "hitclub", "manclub", "gamebaidoithuong", "sin88", "red88", "five88",
        "lucky88", "sv388", "vn88", "debet", "iwin", "tipclub", "68gamebai", "68club", "bigkool", "zowin",
        "vinwin", "rikwin", "sodo66", "saba-sports", "nhacaiuytin", "soicau", "lode88", "cacuoc",
    ]
    # Từ khóa ngắn, dễ trùng: chỉ khớp khi là nguyên một token (hoặc token + số) của tên miền
    GAMBLING_SHORT = [
        "w88", "m88", "fb88", "bk8", "new88", "hi88", "mb66", "go88", "ku11", "k8vn", "mu9", "banca",
        "daga", "sodo", "b52", "win88", "net88",
    ]
    GAMBLING_PHRASES = [
        "nha cai", "tai xiu", "no hu", "ban ca doi thuong", "game bai doi thuong", "danh bai doi thuong",
        "keo nha cai", "ty le keo", "soi cau", "xoc dia", "baccarat", "slot game", "ca cuoc bong da",
        "casino online", "dai ly nha cai", "nha cai uy tin", "dang ky tang", "rut tien nhanh", "bau cua",
        "lo de online", "danh de online", "xi dach", "mau binh", "poker online", "tien thuong khuyen mai nap dau",
    ]

    ADULT_STRONG = [
        "porn", "xvideos", "xnxx", "phimsex", "javhd", "hentai", "sexvn", "vlxx", "lauxanh", "gaixinh18",
        "goidau", "showhang", "clipnong", "thudam", "sextube", "pornhub", "stripchat", "chaturbate",
        "onlyfans-leak", "sexchat", "subnhanh18", "xhamster", "redtube", "youporn", "phimxx", "sexviet",
        "xemsex", "jav-", "javmost", "9sex", "motsex", "hotgirl18", "clipsex", "livesex", "camsex",
    ]
    # Nhóm đặc trưng đến mức dùng được cả trong đường dẫn URL
    ADULT_PATH = ["porn", "xvideos", "xnxx", "hentai", "phimsex", "clipsex"]
    ADULT_SHORT = ["sex", "xxx", "18plus", "jav", "av18", "nsfw"]
    ADULT_PHRASES = [
        "phim sex", "xem sex", "sex viet", "phim 18+", "khieu dam", "gai goi",
        "adults only", "nội dung người lớn", "noi dung nguoi lon", "clip nong", "phim nguoi lon",
        "porn", "xxx", "hentai", "18+ only", "tuoi 18+", "sex hoc sinh", "chat sex",
    ]

    # Đuôi tên miền hay dùng cho nhà cái (chỉ làm tăng nghi ngờ khi có mẫu tên nhà cái)
    _MAU_NHA_CAI = re.compile(
        r"^(?:[a-z]{0,6}\d{2,4}(?:bet|vip|club|win)|bet\d{2,4})$"
    )

    @staticmethod
    def _co_cum(text: str, phrase: str) -> bool:
        """Khớp nguyên cụm từ (có ranh giới từ), tránh 'lo cu' dính vào 'balo cute'."""
        return re.search(r"(?<![a-z0-9])" + re.escape(phrase) + r"(?![a-z0-9])", text) is not None

    @staticmethod
    def _tach_tokens(host: str) -> List[str]:
        return [t for t in re.split(r"[-._]+", host) if t]

    @classmethod
    def _khop_short(cls, tokens: List[str], keys: List[str]) -> Optional[str]:
        for t in tokens:
            for k in keys:
                if t == k or re.fullmatch(re.escape(k) + r"\d{1,3}", t):
                    return k
        return None

    @classmethod
    def _tach_url(cls, text: str):
        """Trả về (host, path) nếu chuỗi trông như một URL/tên miền, ngược lại (None, None)."""
        t = text.strip().lower()
        if not t or " " in t or "\n" in t:
            return None, None
        p = urlparse(t if "://" in t else "//" + t)
        host = (p.hostname or "").strip(".")
        if "." not in host:
            return None, None
        return host, (p.path or "") + ("?" + p.query if p.query else "")

    @classmethod
    def _ket_qua(cls, loai: str, tu_khoa: List[str]) -> Dict[str, Any]:
        if loai == "GAMBLING":
            return {
                "is_flagged": True, "category": "GAMBLING", "risk_score": 95, "risk_level": "DANGEROUS",
                "badge": "CỜ BẠC / CÁ CƯỢC TRÁI PHÉP",
                "reason": f"Phát hiện dấu hiệu cờ bạc trực tuyến, cá độ hoặc cổng game bài đổi thưởng (Dấu hiệu: {', '.join(tu_khoa[:3])}).",
                "recommendation": "Trang web cờ bạc vi phạm pháp luật và tiềm ẩn rủi ro lừa đảo chiếm đoạt tài sản. Vui lòng đóng trang ngay.",
            }
        return {
            "is_flagged": True, "category": "ADULT", "risk_score": 90, "risk_level": "DANGEROUS",
            "badge": "NỘI DUNG NGƯỜI LỚN 18+ (PARENTAL CONTROL)",
            "reason": f"Phát hiện nội dung nhạy cảm, người lớn hoặc độc hại đối với học sinh/trẻ em (Dấu hiệu: {', '.join(tu_khoa[:3])}).",
            "recommendation": "Nội dung không phù hợp với lứa tuổi vị thành niên. Hệ thống tự động ngăn chặn để bảo vệ trẻ em.",
        }

    @classmethod
    def check_content_or_url(cls, text_or_url: str) -> Dict[str, Any]:
        """Kiểm tra URL / tên miền hoặc đoạn văn bản với bộ lọc Cờ bạc & Người lớn."""
        raw = (text_or_url or "").strip().lower()
        host, path = cls._tach_url(raw)

        if host:
            host_clean = re.sub(r"[^a-z0-9]", "", host)
            tokens = cls._tach_tokens(host)

            # --- Cờ bạc ---
            hit = [k for k in cls.GAMBLING_STRONG if k in host or k in host_clean]
            short = cls._khop_short(tokens, cls.GAMBLING_SHORT)
            if short:
                hit.append(short)
            if not hit and any(cls._MAU_NHA_CAI.match(t) for t in tokens[:-1]):
                hit.append("mẫu tên nhà cái")
            if hit:
                return cls._ket_qua("GAMBLING", hit)

            # --- Người lớn ---
            hit = [k for k in cls.ADULT_STRONG if k in host or k in host_clean]
            short = cls._khop_short(tokens, cls.ADULT_SHORT)
            if short:
                hit.append(short)
            hit += [k for k in cls.ADULT_PATH if k in (path or "")]
            if hit:
                return cls._ket_qua("ADULT", list(dict.fromkeys(hit)))

            return cls._khong_vi_pham()

        # --- Văn bản thường (tin nhắn, nội dung trang): đếm cụm từ khác nhau, cần >= 2 ---
        text = _bo_dau(raw)
        g = [p for p in cls.GAMBLING_PHRASES if cls._co_cum(text, p)]
        if len(g) >= 2:
            return cls._ket_qua("GAMBLING", g)
        a = [p for p in cls.ADULT_PHRASES if cls._co_cum(text, _bo_dau(p))]
        if len(a) >= 2:
            return cls._ket_qua("ADULT", a)
        return cls._khong_vi_pham()

    @staticmethod
    def _khong_vi_pham() -> Dict[str, Any]:
        return {
            "is_flagged": False, "category": "NONE", "risk_score": 0, "risk_level": "SAFE",
            "badge": "AN TOÀN", "reason": "", "recommendation": "",
        }
