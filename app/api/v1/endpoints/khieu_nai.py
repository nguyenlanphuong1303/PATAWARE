"""
Khiếu nại đánh giá (/api/v1/khieu-nai): dành cho người bị PATAWARE cảnh báo nhầm.
- GET  /kiem-tra : đối tượng có đang bị cảnh báo không (chỉ trả có/không và số lượt, không lộ chi tiết).
- POST /         : gửi khiếu nại kèm bằng chứng (tối đa 5 ảnh). Cùng email + cùng giá trị đang chờ thì không gửi lại.
"""
import json
from typing import List, Optional

from fastapi import APIRouter, Depends, File, Form, HTTPException, Query, Request, UploadFile, status
from sqlalchemy.orm import Session

from app.api.v1.endpoints.community import EMAIL_RE
from app.core.database import get_db
from app.models.blacklist import Blacklist
from app.models.khieu_nai import KhieuNai
from app.services.blacklist_utils import chuan_hoa_gia_tri
from app.services.evidence_upload import bam_ip, gioi_han_gui, luu_anh_bang_chung

router = APIRouter()

LOAI_HOP_LE = ("url", "phone", "bank_account")


def chuan_hoa(loai: str, gia_tri: str) -> str:
    """Chuẩn hóa giống danh sách đen để so khớp (link => tên miền, SĐT/STK => chỉ giữ số)."""
    if loai not in LOAI_HOP_LE:
        raise HTTPException(status_code=400, detail="Loại đối tượng không hợp lệ")
    value = chuan_hoa_gia_tri("domain" if loai == "url" else loai, gia_tri or "")
    ok = (len(value) in (10, 11)) if loai == "phone" else (6 <= len(value) <= 19) if loai == "bank_account" else ("." in value)
    if not ok:
        raise HTTPException(status_code=400, detail="Giá trị không hợp lệ")
    return value


def tim_trong_danh_sach_den(db: Session, loai: str, value: str) -> Optional[Blacklist]:
    return db.query(Blacklist).filter(Blacklist.value == value).first()


@router.get("/kiem-tra")
def kiem_tra_doi_tuong(loai: str = Query(...), gia_tri: str = Query(..., max_length=500), db: Session = Depends(get_db)):
    """Chỉ trả về có đang bị cảnh báo không và số lượt báo cáo (không trả lý do, nguồn hay thông tin khác)."""
    value = chuan_hoa(loai, gia_tri)
    b = tim_trong_danh_sach_den(db, loai, value)
    return {"bi_canh_bao": b is not None, "so_luot": (b.report_count or 0) if b else 0}


@router.post("", status_code=status.HTTP_201_CREATED)
async def gui_khieu_nai(
    request: Request,
    email: str = Form(..., max_length=120),
    vai_tro: str = Form("chu_so_huu"),         # chu_so_huu | nguoi_dung
    loai: str = Form(...),
    gia_tri: str = Form(..., max_length=500),
    ly_do: str = Form(..., max_length=5000),
    cam_ket: Optional[str] = Form(None),
    website: Optional[str] = Form(None),        # Ô bẫy ẩn chống bot
    files: Optional[List[UploadFile]] = File(None),
    db: Session = Depends(get_db),
):
    gioi_han_gui.kiem_tra(request, "khieu_nai")
    thanh_cong = {"message": "Đã nhận khiếu nại. Kết quả xử lý sẽ được gửi về email của bạn."}
    if website:
        return thanh_cong

    email = email.strip()
    if not EMAIL_RE.match(email):
        raise HTTPException(status_code=400, detail="Email không hợp lệ")
    if vai_tro not in ("chu_so_huu", "nguoi_dung"):
        raise HTTPException(status_code=400, detail="Vai trò không hợp lệ")
    ly_do = ly_do.strip()
    if len(ly_do) < 20:
        raise HTTPException(status_code=400, detail="Bằng chứng và giải thích cần ít nhất 20 ký tự")
    if cam_ket not in ("true", "on", "1"):
        raise HTTPException(status_code=400, detail="Vui lòng xác nhận cam kết thông tin là đúng sự thật")
    value = chuan_hoa(loai, gia_tri)

    trung = db.query(KhieuNai).filter(KhieuNai.email.ilike(email), KhieuNai.gia_tri == value,
                                      KhieuNai.status == "pending").first()
    if trung:
        raise HTTPException(status_code=409, detail="Bạn đã gửi khiếu nại cho đối tượng này và đang chờ xử lý. Vui lòng chờ kết quả qua email.")

    anh = await luu_anh_bang_chung(files, toi_da=5)
    b = tim_trong_danh_sach_den(db, loai, value)
    db.add(KhieuNai(
        email=email, loai=loai, gia_tri=value, vai_tro=vai_tro, ly_do=ly_do,
        anh=json.dumps(anh) if anh else None, blacklist_id=b.id if b else None,
        status="pending", client_ip_hash=bam_ip(request),
    ))
    db.commit()
    return thanh_cong
