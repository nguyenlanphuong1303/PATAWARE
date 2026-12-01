"""
Xử lý ảnh bằng chứng và chống lạm dụng cho các form công khai (Báo cáo lừa đảo, Khiếu nại).

Bảo mật:
- KHÔNG tin đuôi file hay Content-Type: mở và kiểm tra bằng Pillow, chỉ nhận PNG / JPEG / GIF / WEBP thật.
- Ảnh tĩnh được lưu lại (re-encode) để loại bỏ dữ liệu ẩn và thông tin EXIF (vị trí GPS, thiết bị...).
- Tên file ngẫu nhiên uuid4().hex, lưu trong uploads/bang-chung/ (ngoài thư mục static, không truy cập công khai).
- Giới hạn số lần gửi theo IP (mặc định 5 lần / 10 phút) chống spam.
"""
import hashlib
import io
import json
import os
import re
import threading
import time
import uuid
from collections import defaultdict, deque
from typing import List, Optional

from fastapi import HTTPException, Request, UploadFile
from PIL import Image, UnidentifiedImageError

# Thư mục lưu ảnh bằng chứng (đã nằm trong .gitignore qua mục uploads/)
UPLOAD_DIR = os.path.join(os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__)))), "uploads", "bang-chung")
MAX_BYTES = 5 * 1024 * 1024
MAX_PIXELS = 40_000_000  # Chặn "bom giải nén" (ảnh nhỏ nhưng kích thước điểm ảnh khổng lồ)
_FORMATS = {"PNG": "png", "JPEG": "jpg", "GIF": "gif", "WEBP": "webp"}
TEN_FILE_HOP_LE = re.compile(r"^[a-f0-9]{32}\.(png|jpg|gif|webp)$")

Image.MAX_IMAGE_PIXELS = MAX_PIXELS


async def luu_anh_bang_chung(files: Optional[List[UploadFile]], toi_da: int) -> List[str]:
    """Kiểm tra và lưu ảnh. Trả về danh sách tên file. Ảnh không hợp lệ => lỗi 400 (không lưu ảnh nào)."""
    files = [f for f in (files or []) if f is not None and (f.filename or "").strip()]
    if len(files) > toi_da:
        raise HTTPException(status_code=400, detail=f"Chỉ được gửi tối đa {toi_da} ảnh")
    da_doc = []
    for f in files:
        data = await f.read(MAX_BYTES + 1)
        if len(data) > MAX_BYTES:
            raise HTTPException(status_code=400, detail=f"Ảnh \"{f.filename}\" vượt quá 5 MB")
        try:
            with Image.open(io.BytesIO(data)) as img:
                fmt = img.format
                img.verify()  # phát hiện file hỏng / giả mạo
        except (UnidentifiedImageError, OSError, SyntaxError, ValueError, Image.DecompressionBombError):
            raise HTTPException(status_code=400, detail=f"\"{f.filename}\" không phải là ảnh hợp lệ (chỉ nhận PNG, JPG, GIF, WEBP)")
        if fmt not in _FORMATS:
            raise HTTPException(status_code=400, detail=f"\"{f.filename}\": định dạng {fmt} không được hỗ trợ (chỉ nhận PNG, JPG, GIF, WEBP)")
        da_doc.append((fmt, data))

    os.makedirs(UPLOAD_DIR, exist_ok=True)
    ten_files = []
    for fmt, data in da_doc:
        ext = _FORMATS[fmt]
        ten = f"{uuid.uuid4().hex}.{ext}"
        duong_dan = os.path.join(UPLOAD_DIR, ten)
        if fmt == "GIF":
            # Giữ nguyên ảnh động (đã được Pillow xác minh là GIF thật)
            with open(duong_dan, "wb") as out:
                out.write(data)
        else:
            # Lưu lại ảnh để xóa EXIF / dữ liệu chèn thêm sau ảnh
            with Image.open(io.BytesIO(data)) as img:
                if fmt == "JPEG":
                    img.convert("RGB").save(duong_dan, "JPEG", quality=90)
                elif fmt == "PNG":
                    img.save(duong_dan, "PNG")
                else:
                    img.save(duong_dan, "WEBP", quality=90)
        ten_files.append(ten)
    return ten_files


def xoa_anh(ten_files_json: Optional[str]) -> None:
    """Xóa các file ảnh bằng chứng (khi xóa báo cáo / khiếu nại)."""
    for ten in doc_danh_sach_anh(ten_files_json):
        try:
            os.remove(os.path.join(UPLOAD_DIR, ten))
        except OSError:
            pass


def doc_danh_sach_anh(ten_files_json: Optional[str]) -> List[str]:
    try:
        ds = json.loads(ten_files_json or "[]")
    except ValueError:
        return []
    return [t for t in ds if isinstance(t, str) and TEN_FILE_HOP_LE.match(t)]


# ======================== GIỚI HẠN SỐ LẦN GỬI THEO IP ========================

class GioiHanGui:
    """Mỗi IP được gửi tối đa `so_lan` lần trong `giay` giây cho mỗi loại form (lưu trong RAM)."""

    def __init__(self, so_lan: int = 5, giay: int = 600):
        self.so_lan, self.giay = so_lan, giay
        self._lich_su = defaultdict(deque)
        self._lock = threading.Lock()

    def kiem_tra(self, request: Request, loai_form: str) -> None:
        ip = request.client.host if request.client else "unknown"
        key = (loai_form, ip)
        now = time.time()
        with self._lock:
            q = self._lich_su[key]
            while q and now - q[0] > self.giay:
                q.popleft()
            if len(q) >= self.so_lan:
                cho = int(self.giay - (now - q[0])) + 1
                raise HTTPException(status_code=429, detail=f"Bạn đã gửi quá nhiều lần. Vui lòng thử lại sau {max(cho // 60, 1)} phút.")
            q.append(now)
            if len(self._lich_su) > 10000:
                self._lich_su.clear()


gioi_han_gui = GioiHanGui()


def bam_ip(request: Request) -> str:
    ip = request.client.host if request.client else "unknown"
    return hashlib.sha256(ip.encode()).hexdigest()[:16]
