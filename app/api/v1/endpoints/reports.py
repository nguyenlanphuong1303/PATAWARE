"""
Báo cáo của người dùng & Quản trị danh sách đen:
- Người dùng tố cáo SĐT / STK / tên miền / link lừa đảo, hoặc báo "kết quả quét sai".
- Quản trị viên duyệt báo cáo => tự động thêm (hoặc tăng lượt tố cáo) trong Blacklist.
"""
import re
from datetime import datetime, timedelta
from typing import List, Optional
from urllib.parse import urlparse

from fastapi import APIRouter, Depends, HTTPException, Query, status
from pydantic import BaseModel, Field
from sqlalchemy import func
from sqlalchemy.orm import Session

from app.core.database import get_db
from app.models.blacklist import Blacklist
from app.models.community import CommunityStory
from app.models.report import ScamReport
from app.models.scan_log import ScanLog
from app.models.user import User
from app.api.v1.endpoints.auth import get_optional_user, get_current_user, require_admin

router = APIRouter()

TARGET_TYPES = {"phone", "bank_account", "domain", "url", "text"}


class ReportCreate(BaseModel):
    report_type: str = Field("scam", description="'scam' hoặc 'wrong_result'")
    target_type: str = Field(..., description="'phone', 'bank_account', 'domain', 'url', 'text'")
    value: str = Field(..., max_length=500)
    bank_name: Optional[str] = Field(None, max_length=100)
    description: Optional[str] = Field(None, max_length=2000)
    system_risk_level: Optional[str] = None
    complaint_kind: Optional[str] = Field(None, description="'false_positive' hoặc 'false_negative' (chỉ với khiếu nại)")
    contact_email: Optional[str] = Field(None, max_length=120)


class ReportResponse(BaseModel):
    id: int
    report_type: str
    target_type: str
    value: str
    bank_name: Optional[str]
    description: Optional[str]
    system_risk_level: Optional[str]
    complaint_kind: Optional[str] = None
    contact_email: Optional[str] = None
    status: str
    user_id: Optional[int]
    created_at: datetime
    in_blacklist: Optional[bool] = None   # Chỉ trả về cho Quản trị viên
    action: Optional[str] = None          # Hành động tự động sau khi duyệt (added_to_blacklist / removed_from_blacklist)

    class Config:
        from_attributes = True


class ReportDecision(BaseModel):
    status: str = Field(..., description="'approved' hoặc 'rejected'")
    severity: Optional[str] = Field("high", description="low | medium | high | critical")


class BlacklistItem(BaseModel):
    id: int
    type: str
    value: str
    bank_name: Optional[str]
    reason: Optional[str]
    report_count: int
    severity: str
    created_at: datetime

    class Config:
        from_attributes = True


class BlacklistCreate(BaseModel):
    type: str
    value: str = Field(..., max_length=255)
    bank_name: Optional[str] = None
    reason: Optional[str] = None
    severity: str = "high"


def normalize_value(target_type: str, value: str) -> str:
    """Chuẩn hóa giá trị để so khớp Blacklist (bỏ dấu cách, lấy tên miền từ URL...)."""
    v = value.strip()
    if target_type in ("phone", "bank_account"):
        v = re.sub(r"[\s.\-()]", "", v)
        if target_type == "phone" and v.startswith("+84"):
            v = "0" + v[3:]
    elif target_type in ("domain", "url"):
        v = v.lower()
        if target_type == "domain":
            host = urlparse(v if "://" in v else f"http://{v}").hostname or v
            v = host[4:] if host.startswith("www.") else host
    return v


@router.post("", response_model=ReportResponse, status_code=status.HTTP_201_CREATED)
def create_report(
    data: ReportCreate,
    db: Session = Depends(get_db),
    current_user: Optional[User] = Depends(get_optional_user),
):
    """Gửi báo cáo lừa đảo hoặc báo kết quả quét sai."""
    if data.report_type not in ("scam", "wrong_result"):
        raise HTTPException(status_code=400, detail="Loại báo cáo không hợp lệ")
    if data.target_type not in TARGET_TYPES:
        raise HTTPException(status_code=400, detail="Loại đối tượng không hợp lệ")
    value = normalize_value(data.target_type, data.value)
    if len(value) < 3:
        raise HTTPException(status_code=400, detail="Giá trị báo cáo quá ngắn")
    if data.target_type == "phone" and not re.fullmatch(r"0\d{8,10}|1[89]00\d{4,6}", value):
        raise HTTPException(status_code=400, detail="Số điện thoại không hợp lệ")
    if data.target_type == "bank_account" and not re.fullmatch(r"\d{6,19}", value):
        raise HTTPException(status_code=400, detail="Số tài khoản phải gồm 6-19 chữ số")

    complaint_kind = None
    if data.report_type == "wrong_result":
        complaint_kind = data.complaint_kind
        if complaint_kind not in ("false_positive", "false_negative"):
            raise HTTPException(status_code=400, detail="Vui lòng chọn nội dung khiếu nại")
        if len((data.description or "").strip()) < 10:
            raise HTTPException(status_code=400, detail="Vui lòng mô tả lý do khiếu nại (tối thiểu 10 ký tự)")
    email = (data.contact_email or "").strip() or None
    if email and not re.fullmatch(r"[^@\s]+@[^@\s]+\.[^@\s]+", email):
        raise HTTPException(status_code=400, detail="Email liên hệ không hợp lệ")

    report = ScamReport(
        user_id=current_user.id if current_user else None,
        report_type=data.report_type,
        target_type=data.target_type,
        value=value,
        bank_name=data.bank_name,
        description=(data.description or "").strip() or None,
        system_risk_level=data.system_risk_level,
        complaint_kind=complaint_kind,
        contact_email=email,
        status="pending",
    )
    db.add(report)
    db.commit()
    db.refresh(report)
    return report


@router.get("/me", response_model=List[ReportResponse])
def my_reports(current_user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    """Danh sách báo cáo / khiếu nại của người dùng đang đăng nhập để theo dõi trạng thái duyệt."""
    return (
        db.query(ScamReport)
        .filter(ScamReport.user_id == current_user.id)
        .order_by(ScamReport.created_at.desc())
        .limit(50)
        .all()
    )


def blacklist_key(report: ScamReport):
    """Trả về (loại, giá trị) dùng trong bảng Blacklist cho một báo cáo; None nếu không áp dụng."""
    if report.target_type == "text":
        return None
    if report.target_type in ("url", "domain"):
        return "domain", normalize_value("domain", report.value)
    return report.target_type, report.value


# ======================== KHU VỰC QUẢN TRỊ ========================

@router.get("/admin/overview")
def admin_overview(admin: User = Depends(require_admin), db: Session = Depends(get_db)):
    """[Admin] Số liệu tổng quan cho trang quản trị."""
    week_ago = datetime.utcnow() - timedelta(days=7)
    return {
        "users": db.query(User).count(),
        "scans_total": db.query(ScanLog).count(),
        "scans_7d": db.query(ScanLog).filter(ScanLog.created_at >= week_ago).count(),
        "dangerous_total": db.query(ScanLog).filter(ScanLog.risk_level == "DANGEROUS").count(),
        "blacklist_total": db.query(Blacklist).count(),
        "stories_pending": db.query(CommunityStory).filter(CommunityStory.status == "pending").count(),
        "reports_pending": db.query(ScamReport).filter(ScamReport.status == "pending").count(),
    }


@router.get("/admin/list", response_model=List[ReportResponse])
def admin_list_reports(
    status_filter: str = Query("pending", alias="status"),
    admin: User = Depends(require_admin),
    db: Session = Depends(get_db),
):
    """[Admin] Danh sách báo cáo theo trạng thái."""
    q = db.query(ScamReport)
    if status_filter != "all":
        q = q.filter(ScamReport.status == status_filter)
    rows = q.order_by(ScamReport.created_at.desc()).limit(200).all()
    result = []
    for r in rows:
        item = ReportResponse.model_validate(r)
        key = blacklist_key(r)
        item.in_blacklist = bool(key and db.query(Blacklist).filter(Blacklist.value == key[1]).first())
        result.append(item)
    return result


@router.put("/admin/{report_id}", response_model=ReportResponse)
def admin_decide_report(
    report_id: int,
    decision: ReportDecision,
    admin: User = Depends(require_admin),
    db: Session = Depends(get_db),
):
    """[Admin] Duyệt / từ chối báo cáo. Duyệt báo cáo lừa đảo sẽ cập nhật Blacklist."""
    if decision.status not in ("approved", "rejected"):
        raise HTTPException(status_code=400, detail="Trạng thái không hợp lệ")
    report = db.query(ScamReport).filter(ScamReport.id == report_id).first()
    if not report:
        raise HTTPException(status_code=404, detail="Không tìm thấy báo cáo")

    action = None
    if decision.status == "approved" and report.status != "approved":
        key = blacklist_key(report)
        adds_to_blacklist = report.report_type == "scam" or report.complaint_kind == "false_negative"
        if adds_to_blacklist:
            # Tố cáo lừa đảo / khiếu nại "bỏ sót": thêm hoặc tăng lượt tố cáo trong danh sách đen
            if key is None and report.report_type == "scam":
                raise HTTPException(status_code=400, detail="Báo cáo dạng văn bản không thể thêm vào danh sách đen")
            if key:
                existing = db.query(Blacklist).filter(Blacklist.value == key[1]).first()
                if existing:
                    existing.report_count = (existing.report_count or 0) + 1
                else:
                    db.add(Blacklist(
                        type=key[0],
                        value=key[1],
                        bank_name=report.bank_name,
                        reason=report.description or "Cộng đồng tố cáo lừa đảo (đã được kiểm duyệt)",
                        report_count=1,
                        severity=decision.severity or "high",
                        nguon="nguoi_dung",
                    ))
                action = "added_to_blacklist"
        elif report.complaint_kind == "false_positive" and key:
            # Khiếu nại "bị đánh giá nhầm" được chấp nhận: gỡ khỏi danh sách đen
            existing = db.query(Blacklist).filter(Blacklist.value == key[1]).first()
            if existing:
                db.delete(existing)
                action = "removed_from_blacklist"

    report.status = decision.status
    report.handled_by = admin.id
    db.commit()
    db.refresh(report)
    item = ReportResponse.model_validate(report)
    item.action = action  # Cho giao diện quản trị biết đã thêm / gỡ danh sách đen
    return item


@router.get("/admin/blacklist", response_model=List[BlacklistItem])
def admin_list_blacklist(
    q: Optional[str] = None,
    admin: User = Depends(require_admin),
    db: Session = Depends(get_db),
):
    """[Admin] Danh sách đen (có tìm kiếm)."""
    query = db.query(Blacklist)
    if q:
        query = query.filter(Blacklist.value.contains(q.strip()))
    return query.order_by(Blacklist.report_count.desc()).limit(300).all()


@router.post("/admin/blacklist", response_model=BlacklistItem, status_code=status.HTTP_201_CREATED)
def admin_add_blacklist(data: BlacklistCreate, admin: User = Depends(require_admin), db: Session = Depends(get_db)):
    """[Admin] Thêm thủ công một đối tượng vào danh sách đen."""
    if data.type not in ("phone", "bank_account", "domain", "url"):
        raise HTTPException(status_code=400, detail="Loại không hợp lệ")
    value = normalize_value(data.type, data.value)
    if db.query(Blacklist).filter(Blacklist.value == value).first():
        raise HTTPException(status_code=400, detail="Đối tượng này đã có trong danh sách đen")
    item = Blacklist(type=data.type, value=value, bank_name=data.bank_name, reason=data.reason,
                     severity=data.severity, report_count=1, nguon="admin")
    db.add(item)
    db.commit()
    db.refresh(item)
    return item


@router.delete("/admin/blacklist/{item_id}")
def admin_delete_blacklist(item_id: int, admin: User = Depends(require_admin), db: Session = Depends(get_db)):
    """[Admin] Gỡ một đối tượng khỏi danh sách đen (khi xác minh bị tố cáo nhầm)."""
    item = db.query(Blacklist).filter(Blacklist.id == item_id).first()
    if not item:
        raise HTTPException(status_code=404, detail="Không tìm thấy")
    db.delete(item)
    db.commit()
    return {"message": "Đã gỡ khỏi danh sách đen"}
