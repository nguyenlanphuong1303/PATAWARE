"""
API khu vực quản trị (/api/v1/admin/...): duyệt báo cáo của người dùng và quản lý danh sách đen.

Nguyên tắc:
- Chỉ tài khoản role "admin" / "moderator" được gọi.
- Báo cáo người dùng chỉ ảnh hưởng điểm rủi ro SAU KHI được duyệt (khi duyệt mới cộng vào danh sách đen).
- Duyệt 2 lần không cộng 2 lần; từ chối một bài đã duyệt thì trừ lại đúng lượt đã cộng.
"""
from datetime import datetime, timedelta
from typing import List, Optional

from fastapi import APIRouter, Depends, HTTPException, Query
from pydantic import BaseModel, Field
from sqlalchemy import func, or_
from sqlalchemy.orm import Session

from app.api.v1.endpoints.auth import get_current_user
from app.core.database import get_db
from app.models.blacklist import Blacklist
from app.models.community import CommunityStory
from app.models.report import ScamReport
from app.models.khieu_nai import KhieuNai
from app.models.user import User
from app.services.blacklist_utils import MUC_DO, chuan_hoa_gia_tri, doi_tuong_cua_bai
from app.services.evidence_upload import UPLOAD_DIR, TEN_FILE_HOP_LE, doc_danh_sach_anh, xoa_anh
from fastapi.responses import FileResponse
import os

router = APIRouter()

LOAI_HOP_LE = ("phone", "bank_account", "domain", "url")


def require_admin(current_user: User = Depends(get_current_user)) -> User:
    """Chỉ Quản trị viên / Kiểm duyệt viên được vào khu vực quản trị."""
    if current_user.role not in ("admin", "moderator"):
        raise HTTPException(status_code=403, detail="Bạn không có quyền vào khu vực quản trị")
    return current_user


# ======================== SCHEMA ========================

class ApproveBody(BaseModel):
    severity: str = Field("high", description="low | medium | high | critical")
    them_vao_danh_sach_den: bool = True
    ghi_chu: Optional[str] = Field(None, max_length=1000)


class RejectBody(BaseModel):
    ghi_chu: Optional[str] = Field(None, max_length=1000)


class BlacklistIn(BaseModel):
    type: str
    value: str = Field(..., max_length=255)
    bank_name: Optional[str] = Field(None, max_length=100)
    owner_name: Optional[str] = Field(None, max_length=100)
    reason: Optional[str] = Field(None, max_length=2000)
    severity: str = "high"


class BlacklistUpdate(BaseModel):
    reason: Optional[str] = Field(None, max_length=2000)
    severity: Optional[str] = None
    bank_name: Optional[str] = Field(None, max_length=100)
    owner_name: Optional[str] = Field(None, max_length=100)


def _bl_dict(b: Blacklist) -> dict:
    return {
        "id": b.id, "type": b.type, "value": b.value, "bank_name": b.bank_name, "owner_name": b.owner_name,
        "reason": b.reason, "report_count": b.report_count or 0, "severity": b.severity or "high",
        "nguon": b.nguon or "admin", "created_at": b.created_at.isoformat() if b.created_at else None,
    }


def _check_severity(sev: Optional[str]) -> str:
    sev = (sev or "high").lower()
    if sev not in MUC_DO:
        raise HTTPException(status_code=400, detail="Mức độ không hợp lệ (low / medium / high / critical)")
    return sev


# ======================== TỔNG QUAN ========================

@router.get("/stats")
def admin_stats(admin: User = Depends(require_admin), db: Session = Depends(get_db)):
    by_status = dict(db.query(CommunityStory.status, func.count(CommunityStory.id)).group_by(CommunityStory.status).all())
    by_nguon = dict(db.query(func.coalesce(Blacklist.nguon, "admin"), func.count(Blacklist.id)).group_by(func.coalesce(Blacklist.nguon, "admin")).all())
    by_type = dict(db.query(Blacklist.type, func.count(Blacklist.id)).group_by(Blacklist.type).all())

    today = datetime.utcnow().date()
    start = datetime.combine(today - timedelta(days=6), datetime.min.time())
    days = {today - timedelta(days=i): 0 for i in range(6, -1, -1)}
    for (created_at,) in db.query(CommunityStory.created_at).filter(CommunityStory.created_at >= start).all():
        if created_at and created_at.date() in days:
            days[created_at.date()] += 1

    return {
        "pending": by_status.get("pending", 0),
        "approved": by_status.get("approved", 0),
        "rejected": by_status.get("rejected", 0),
        "blacklist_total": db.query(Blacklist).count(),
        "blacklist_by_nguon": by_nguon,
        "blacklist_by_type": by_type,
        "reports_7_days": [{"date": d.strftime("%d/%m"), "count": c} for d, c in sorted(days.items())],
        # Khiếu nại đánh giá (trang /khieu-nai) đang chờ xử lý
        "complaints_pending": db.query(KhieuNai).filter(KhieuNai.status == "pending").count(),
    }


# ======================== DUYỆT BÁO CÁO ========================

def _report_dict(db: Session, s: CommunityStory) -> dict:
    trung_khop = []
    for loai, value, bank in doi_tuong_cua_bai(s):
        b = db.query(Blacklist).filter(Blacklist.value == value).first()
        trung_khop.append({
            "type": loai, "value": value, "bank_name": bank,
            "in_blacklist": b is not None,
            "report_count": (b.report_count or 0) if b else 0,
            "nguon": (b.nguon or "admin") if b else None,
        })
    return {
        "id": s.id, "title": s.title, "scam_type": s.scam_type, "status": s.status, "nguon": s.nguon or "nguoi_dung",
        "raw_content": s.raw_content, "redacted_content": s.redacted_content,
        "reported_scammer_phone": s.reported_scammer_phone, "reported_scammer_bank": s.reported_scammer_bank,
        "reported_scammer_url": s.reported_scammer_url, "loss_amount": s.loss_amount,
        "moderation_notes": s.moderation_notes, "upvotes": s.upvotes or 0, "user_id": s.user_id,
        "created_at": s.created_at.isoformat() if s.created_at else None,
        "trung_khop": trung_khop,
        "email_nguoi_bao": s.email_nguoi_bao,
        "anh": doc_danh_sach_anh(s.anh_bang_chung),
    }


@router.get("/reports")
def admin_list_reports(
    status: str = Query("pending"),
    nguon: Optional[str] = None,
    q: Optional[str] = None,
    page: int = Query(1, ge=1),
    page_size: int = Query(20, ge=1, le=100),
    admin: User = Depends(require_admin),
    db: Session = Depends(get_db),
):
    query = db.query(CommunityStory)
    if status != "all":
        query = query.filter(CommunityStory.status == status)
    if nguon:
        query = query.filter(CommunityStory.nguon == nguon)
    if q and q.strip():
        like = f"%{q.strip()}%"
        query = query.filter(or_(CommunityStory.title.ilike(like), CommunityStory.redacted_content.ilike(like),
                                 CommunityStory.reported_scammer_phone.ilike(like), CommunityStory.reported_scammer_bank.ilike(like),
                                 CommunityStory.reported_scammer_url.ilike(like)))
    total = query.count()
    rows = query.order_by(CommunityStory.created_at.desc()).offset((page - 1) * page_size).limit(page_size).all()
    return {"total": total, "page": page, "page_size": page_size, "items": [_report_dict(db, s) for s in rows]}


def _get_story(db: Session, story_id: int) -> CommunityStory:
    s = db.query(CommunityStory).filter(CommunityStory.id == story_id).first()
    if not s:
        raise HTTPException(status_code=404, detail="Không tìm thấy báo cáo")
    return s


@router.post("/reports/{story_id}/approve")
def admin_approve_report(story_id: int, body: ApproveBody, admin: User = Depends(require_admin), db: Session = Depends(get_db)):
    s = _get_story(db, story_id)
    sev = _check_severity(body.severity)
    them, gop = 0, 0
    # Chỉ cộng lượt khi chuyển từ chưa duyệt sang duyệt (bấm duyệt lại không cộng thêm)
    if s.status != "approved" and body.them_vao_danh_sach_den:
        for loai, value, bank in doi_tuong_cua_bai(s):
            b = db.query(Blacklist).filter(Blacklist.value == value).first()
            if b:
                b.report_count = (b.report_count or 0) + 1
                if MUC_DO.get(sev, 2) > MUC_DO.get(b.severity or "high", 2):
                    b.severity = sev  # chỉ nâng mức độ, giữ nguồn cũ
                gop += 1
            else:
                db.add(Blacklist(type=loai, value=value, bank_name=bank, reason=s.title[:1000],
                                 report_count=1, severity=sev, nguon="nguoi_dung"))
                them += 1
        s.da_them_dsd = (them + gop) > 0
    s.status = "approved"
    s.moderated_by = admin.id
    s.moderation_notes = body.ghi_chu
    db.commit()
    return {"message": "Đã duyệt báo cáo", "them_moi": them, "gop": gop}


@router.post("/reports/{story_id}/reject")
def admin_reject_report(story_id: int, body: RejectBody, admin: User = Depends(require_admin), db: Session = Depends(get_db)):
    s = _get_story(db, story_id)
    tru, xoa = 0, 0
    # Bài đã duyệt (và đã cộng vào danh sách đen) bị từ chối lại: trừ đúng 1 lượt đã cộng
    if s.status == "approved" and s.da_them_dsd:
        for loai, value, bank in doi_tuong_cua_bai(s):
            b = db.query(Blacklist).filter(Blacklist.value == value).first()
            if not b:
                continue
            b.report_count = max((b.report_count or 0) - 1, 0)
            tru += 1
            if b.report_count == 0 and (b.nguon or "") == "nguoi_dung":
                db.delete(b)
                xoa += 1
        s.da_them_dsd = False
    s.status = "rejected"
    s.moderated_by = admin.id
    s.moderation_notes = body.ghi_chu
    db.commit()
    return {"message": "Đã từ chối báo cáo", "tru_luot": tru, "xoa": xoa}


@router.delete("/reports/{story_id}")
def admin_delete_report(story_id: int, admin: User = Depends(require_admin), db: Session = Depends(get_db)):
    """Xóa hẳn báo cáo rác (spam). Bài đã duyệt nên Từ chối trước để trừ lượt trong danh sách đen."""
    s = _get_story(db, story_id)
    if s.status == "approved" and s.da_them_dsd:
        raise HTTPException(status_code=400, detail="Báo cáo đã duyệt và đã cộng vào danh sách đen: hãy Từ chối trước khi xóa")
    anh = s.anh_bang_chung
    db.delete(s)
    db.commit()
    xoa_anh(anh)
    return {"message": "Đã xóa báo cáo"}


# ======================== DANH SÁCH ĐEN ========================

@router.get("/blacklist")
def admin_list_blacklist(
    nguon: Optional[str] = None,
    type: Optional[str] = None,
    q: Optional[str] = None,
    page: int = Query(1, ge=1),
    page_size: int = Query(50, ge=1, le=200),
    admin: User = Depends(require_admin),
    db: Session = Depends(get_db),
):
    query = db.query(Blacklist)
    if nguon:
        query = query.filter(func.coalesce(Blacklist.nguon, "admin") == nguon)
    if type:
        query = query.filter(Blacklist.type == type)
    if q and q.strip():
        like = f"%{q.strip()}%"
        query = query.filter(or_(Blacklist.value.ilike(like), Blacklist.reason.ilike(like),
                                 Blacklist.bank_name.ilike(like), Blacklist.owner_name.ilike(like)))
    total = query.count()
    rows = (query.order_by(Blacklist.report_count.desc(), Blacklist.id.desc())
            .offset((page - 1) * page_size).limit(page_size).all())
    return {"total": total, "page": page, "page_size": page_size, "items": [_bl_dict(b) for b in rows]}


@router.post("/blacklist")
def admin_add_blacklist(data: BlacklistIn, admin: User = Depends(require_admin), db: Session = Depends(get_db)):
    if data.type not in LOAI_HOP_LE:
        raise HTTPException(status_code=400, detail="Loại không hợp lệ")
    loai = "domain" if data.type == "url" else data.type
    value = chuan_hoa_gia_tri(loai, data.value)
    if loai == "phone" and len(value) not in (10, 11):
        raise HTTPException(status_code=400, detail="Số điện thoại không hợp lệ")
    if loai == "bank_account" and not (6 <= len(value) <= 19):
        raise HTTPException(status_code=400, detail="Số tài khoản phải gồm 6-19 chữ số")
    if loai == "domain" and "." not in value:
        raise HTTPException(status_code=400, detail="Tên miền không hợp lệ")
    sev = _check_severity(data.severity)
    b = db.query(Blacklist).filter(Blacklist.value == value).first()
    if b:
        # Đã có: cộng lượt thay vì báo lỗi
        b.report_count = (b.report_count or 0) + 1
        if MUC_DO[sev] > MUC_DO.get(b.severity or "high", 2):
            b.severity = sev
        db.commit()
        return {"message": "Đối tượng đã có trong danh sách đen, đã cộng thêm 1 lượt", "created": False, "item": _bl_dict(b)}
    b = Blacklist(type=loai, value=value, bank_name=data.bank_name, owner_name=data.owner_name,
                  reason=data.reason, severity=sev, report_count=1, nguon="admin")
    db.add(b)
    db.commit()
    db.refresh(b)
    return {"message": "Đã thêm vào danh sách đen", "created": True, "item": _bl_dict(b)}


@router.put("/blacklist/{item_id}")
def admin_update_blacklist(item_id: int, data: BlacklistUpdate, admin: User = Depends(require_admin), db: Session = Depends(get_db)):
    b = db.query(Blacklist).filter(Blacklist.id == item_id).first()
    if not b:
        raise HTTPException(status_code=404, detail="Không tìm thấy")
    if data.severity is not None:
        b.severity = _check_severity(data.severity)
    for field in ("reason", "bank_name", "owner_name"):
        val = getattr(data, field)
        if val is not None:
            setattr(b, field, val.strip() or None)
    db.commit()
    return {"message": "Đã cập nhật", "item": _bl_dict(b)}


@router.delete("/blacklist/{item_id}")
def admin_delete_blacklist(item_id: int, admin: User = Depends(require_admin), db: Session = Depends(get_db)):
    b = db.query(Blacklist).filter(Blacklist.id == item_id).first()
    if not b:
        raise HTTPException(status_code=404, detail="Không tìm thấy")
    db.delete(b)
    db.commit()
    return {"message": "Đã xóa khỏi danh sách đen"}



# ======================== ẢNH BẰNG CHỨNG (chỉ admin) ========================

@router.get("/evidence/{ten_file}")
def admin_xem_anh(ten_file: str, admin: User = Depends(require_admin)):
    """Ảnh bằng chứng của báo cáo / khiếu nại. Tên file phải đúng dạng uuid để chống truy cập file khác."""
    if not TEN_FILE_HOP_LE.match(ten_file):
        raise HTTPException(status_code=404, detail="Không tìm thấy ảnh")
    duong_dan = os.path.join(UPLOAD_DIR, ten_file)
    if not os.path.isfile(duong_dan):
        raise HTTPException(status_code=404, detail="Không tìm thấy ảnh")
    return FileResponse(duong_dan, headers={"Cache-Control": "private, no-store", "X-Content-Type-Options": "nosniff"})


# ======================== KHIẾU NẠI ========================

class AcceptComplaintBody(BaseModel):
    cach: str = Field(..., description="xoa (xóa khỏi danh sách đen) | ha_muc (giữ dòng, hạ mức độ)")
    muc_do: Optional[str] = Field("low", description="Mức độ mới khi hạ mức")
    ghi_chu: Optional[str] = Field(None, max_length=1000)


def _bao_cao_cung_gia_tri(db: Session, value: str, status: Optional[str] = None) -> List[CommunityStory]:
    """Các báo cáo người dùng nhắc tới đúng giá trị này (đối chiếu sau khi chuẩn hóa)."""
    like = f"%{value}%"
    q = db.query(CommunityStory).filter(or_(CommunityStory.reported_scammer_phone.ilike(like),
                                            CommunityStory.reported_scammer_bank.ilike(like),
                                            CommunityStory.reported_scammer_url.ilike(like)))
    if status:
        q = q.filter(CommunityStory.status == status)
    return [s for s in q.limit(500).all() if any(v == value for _, v, _ in doi_tuong_cua_bai(s))]


def _complaint_dict(db: Session, k: KhieuNai) -> dict:
    b = db.query(Blacklist).filter(Blacklist.value == k.gia_tri).first()
    return {
        "id": k.id, "email": k.email, "loai": k.loai, "gia_tri": k.gia_tri, "vai_tro": k.vai_tro, "ly_do": k.ly_do,
        "anh": doc_danh_sach_anh(k.anh), "status": k.status, "ket_qua": k.ket_qua, "ghi_chu_admin": k.ghi_chu_admin,
        "created_at": k.created_at.isoformat() if k.created_at else None,
        "danh_sach_den": _bl_dict(b) if b else None,
        "bao_cao_da_duyet": len(_bao_cao_cung_gia_tri(db, k.gia_tri, "approved")),
        "bao_cao_cho_duyet": len(_bao_cao_cung_gia_tri(db, k.gia_tri, "pending")),
    }


@router.get("/complaints")
def admin_list_complaints(
    status: str = Query("pending"),
    q: Optional[str] = None,
    page: int = Query(1, ge=1),
    page_size: int = Query(20, ge=1, le=100),
    admin: User = Depends(require_admin),
    db: Session = Depends(get_db),
):
    query = db.query(KhieuNai)
    if status != "all":
        query = query.filter(KhieuNai.status == status)
    if q and q.strip():
        like = f"%{q.strip()}%"
        query = query.filter(or_(KhieuNai.gia_tri.ilike(like), KhieuNai.email.ilike(like), KhieuNai.ly_do.ilike(like)))
    total = query.count()
    rows = query.order_by(KhieuNai.created_at.desc()).offset((page - 1) * page_size).limit(page_size).all()
    return {"total": total, "page": page, "page_size": page_size, "items": [_complaint_dict(db, k) for k in rows]}


def _get_complaint(db: Session, kid: int) -> KhieuNai:
    k = db.query(KhieuNai).filter(KhieuNai.id == kid).first()
    if not k:
        raise HTTPException(status_code=404, detail="Không tìm thấy khiếu nại")
    if k.status != "pending":
        raise HTTPException(status_code=400, detail="Khiếu nại này đã được xử lý")
    return k


@router.post("/complaints/{kid}/accept")
def admin_accept_complaint(kid: int, body: AcceptComplaintBody, admin: User = Depends(require_admin), db: Session = Depends(get_db)):
    """
    Chấp nhận khiếu nại:
    - cach="xoa"   : xóa đối tượng khỏi danh sách đen và tự động từ chối các báo cáo đang chờ cùng giá trị.
    - cach="ha_muc": giữ dòng trong danh sách đen, chỉ hạ mức độ nghiêm trọng.
    """
    k = _get_complaint(db, kid)
    if body.cach not in ("xoa", "ha_muc"):
        raise HTTPException(status_code=400, detail="Cách xử lý không hợp lệ")
    b = db.query(Blacklist).filter(Blacklist.value == k.gia_tri).first()
    tu_choi = 0
    if body.cach == "xoa":
        if b:
            db.delete(b)
        for s in _bao_cao_cung_gia_tri(db, k.gia_tri, "pending"):
            s.status = "rejected"
            s.moderated_by = admin.id
            s.moderation_notes = f"Tự động từ chối: khiếu nại #{k.id} đã được chấp nhận (đối tượng bị cảnh báo nhầm)"
            tu_choi += 1
        k.ket_qua = "xoa_khoi_danh_sach_den"
    else:
        muc = (body.muc_do or "low").lower()
        if muc not in MUC_DO:
            raise HTTPException(status_code=400, detail="Mức độ không hợp lệ")
        if not b:
            raise HTTPException(status_code=400, detail="Đối tượng không còn trong danh sách đen để hạ mức độ")
        b.severity = muc
        k.ket_qua = "ha_muc_do"
    k.status = "accepted"
    k.ghi_chu_admin = body.ghi_chu
    k.handled_by = admin.id
    k.handled_at = datetime.utcnow()
    db.commit()
    return {"message": "Đã chấp nhận khiếu nại", "ket_qua": k.ket_qua, "bao_cao_bi_tu_choi": tu_choi}


@router.post("/complaints/{kid}/reject")
def admin_reject_complaint(kid: int, body: RejectBody, admin: User = Depends(require_admin), db: Session = Depends(get_db)):
    """Từ chối khiếu nại: giữ nguyên đánh giá hiện tại."""
    k = _get_complaint(db, kid)
    k.status = "rejected"
    k.ket_qua = "giu_nguyen"
    k.ghi_chu_admin = body.ghi_chu
    k.handled_by = admin.id
    k.handled_at = datetime.utcnow()
    db.commit()
    return {"message": "Đã từ chối khiếu nại, giữ nguyên đánh giá"}
