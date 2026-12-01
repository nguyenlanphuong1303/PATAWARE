from typing import List, Optional
import json
import re
from fastapi import APIRouter, Depends, HTTPException, status, Query, Request, UploadFile, File, Form
from sqlalchemy.orm import Session

from app.core.database import get_db
from app.models.community import CommunityStory
from app.models.user import User
from app.schemas.community import StoryCreate, StoryResponse, StoryModeration, StoryAdminResponse
from app.services.pii_redactor import PiiRedactor
from app.services.blacklist_utils import tach_thong_tin_ke_lua_dao, chuan_hoa_gia_tri
from app.services.evidence_upload import luu_anh_bang_chung, gioi_han_gui
from app.api.v1.endpoints.auth import get_optional_user, require_admin

router = APIRouter()

VALID_SCAM_TYPES = {"financial_investment", "job_offer", "impersonation", "phishing_link", "otp_theft", "online_shopping", "other"}
SCAM_TYPE_LABELS = {
    "financial_investment": "Đầu tư tài chính", "job_offer": "Tuyển CTV / Làm nhiệm vụ", "impersonation": "Mạo danh",
    "phishing_link": "Link giả mạo", "otp_theft": "Chiếm đoạt OTP", "online_shopping": "Mua bán online", "other": "Lừa đảo khác",
}
EMAIL_RE = re.compile(r"^[^@\s]{1,64}@[^@\s]{1,190}\.[A-Za-z]{2,}$")


@router.post("/stories", response_model=StoryResponse, status_code=status.HTTP_201_CREATED)
def submit_story(
    story_in: StoryCreate,
    db: Session = Depends(get_db),
    current_user: Optional[User] = Depends(get_optional_user),
):
    """
    Gửi câu chuyện chia sẻ tình huống lừa đảo (ẩn danh hoặc đã đăng nhập).
    Bộ lọc PiiRedactor tự động che mờ CCCD, SĐT, STK trước khi lưu.
    Bài viết ở trạng thái 'pending' cho đến khi Quản trị viên duyệt.
    """
    title = story_in.title.strip()
    content = story_in.content.strip()
    if len(title) < 5:
        raise HTTPException(status_code=400, detail="Tiêu đề quá ngắn (tối thiểu 5 ký tự)")
    if len(content) < 20:
        raise HTTPException(status_code=400, detail="Nội dung quá ngắn (tối thiểu 20 ký tự)")
    scam_type = story_in.scam_type if story_in.scam_type in VALID_SCAM_TYPES else "other"

    # Ô gõ tự do "Thông tin kẻ lừa đảo": tự tách thành link / SĐT / STK (nếu các trường riêng chưa có)
    phone, bank, url = story_in.reported_scammer_phone, story_in.reported_scammer_bank, story_in.reported_scammer_url
    if story_in.scammer_info:
        tach = tach_thong_tin_ke_lua_dao(story_in.scammer_info)
        phone = phone or tach["phone"]
        bank = bank or tach["bank"]
        url = url or tach["url"]

    redacted_title, _ = PiiRedactor.redact(title)
    redacted_content, _ = PiiRedactor.redact(content)

    new_story = CommunityStory(
        user_id=current_user.id if current_user else None,
        title=redacted_title,
        raw_content=content,
        redacted_content=redacted_content,
        scam_type=scam_type,
        reported_scammer_phone=phone,
        reported_scammer_bank=bank,
        reported_scammer_url=url,
        loss_amount=story_in.loss_amount,
        status="pending",       # Chờ quản trị viên duyệt; chưa ảnh hưởng điểm rủi ro
        nguon="nguoi_dung",
    )
    db.add(new_story)
    db.commit()
    db.refresh(new_story)
    return new_story


@router.get("/stories", response_model=List[StoryResponse])
def get_public_stories(
    scam_type: Optional[str] = None,
    limit: int = Query(20, ge=1, le=100),
    skip: int = Query(0, ge=0),
    db: Session = Depends(get_db)
):
    """Lấy danh sách các câu chuyện cảnh báo đã được duyệt và che mờ thông tin cá nhân."""
    query = db.query(CommunityStory).filter(CommunityStory.status == "approved")
    if scam_type:
        query = query.filter(CommunityStory.scam_type == scam_type)

    return query.order_by(CommunityStory.created_at.desc()).offset(skip).limit(limit).all()


@router.post("/stories/{story_id}/upvote")
def upvote_story(story_id: int, db: Session = Depends(get_db)):
    """Ghi nhận lượt đánh giá hữu ích (giao diện chặn bấm lặp trên cùng trình duyệt)."""
    story = db.query(CommunityStory).filter(
        CommunityStory.id == story_id, CommunityStory.status == "approved"
    ).first()
    if not story:
        raise HTTPException(status_code=404, detail="Không tìm thấy bài viết chia sẻ")
    story.upvotes = (story.upvotes or 0) + 1
    db.commit()
    return {"message": "Đã ghi nhận tương tác hữu ích", "upvotes": story.upvotes}


@router.get("/admin/stories", response_model=List[StoryAdminResponse])
def list_stories_for_moderation(
    status_filter: str = Query("pending", alias="status"),
    admin: User = Depends(require_admin),
    db: Session = Depends(get_db),
):
    """[Admin] Danh sách bài viết theo trạng thái (pending / approved / rejected / all)."""
    query = db.query(CommunityStory)
    if status_filter != "all":
        query = query.filter(CommunityStory.status == status_filter)
    return query.order_by(CommunityStory.created_at.desc()).limit(200).all()


@router.put("/stories/{story_id}/moderate", response_model=StoryResponse)
def moderate_story(
    story_id: int,
    mod_data: StoryModeration,
    admin: User = Depends(require_admin),
    db: Session = Depends(get_db)
):
    """[Admin] Duyệt hoặc từ chối bài viết."""
    if mod_data.status not in ("approved", "rejected", "pending"):
        raise HTTPException(status_code=400, detail="Trạng thái không hợp lệ")
    story = db.query(CommunityStory).filter(CommunityStory.id == story_id).first()
    if not story:
        raise HTTPException(status_code=404, detail="Bài viết không tồn tại")

    story.status = mod_data.status
    story.moderation_notes = mod_data.moderation_notes
    story.moderated_by = admin.id
    db.commit()
    db.refresh(story)
    return story


@router.delete("/stories/{story_id}")
def delete_story(story_id: int, admin: User = Depends(require_admin), db: Session = Depends(get_db)):
    """[Admin] Xóa vĩnh viễn bài viết."""
    story = db.query(CommunityStory).filter(CommunityStory.id == story_id).first()
    if not story:
        raise HTTPException(status_code=404, detail="Bài viết không tồn tại")
    db.delete(story)
    db.commit()
    return {"message": "Đã xóa bài viết"}


@router.post("/reports", status_code=status.HTTP_201_CREATED)
async def submit_scam_report(
    request: Request,
    loai: str = Form(...),                     # url | phone | bank_account
    gia_tri: str = Form(..., max_length=500),
    the_loai: str = Form(...),
    mo_ta: str = Form(..., max_length=5000),
    ngan_hang: Optional[str] = Form(None, max_length=100),
    so_tien: Optional[str] = Form(None, max_length=50),
    email: Optional[str] = Form(None, max_length=120),
    cam_ket: Optional[str] = Form(None),
    website: Optional[str] = Form(None),        # Ô bẫy ẩn: người thật không thấy nên luôn để trống
    files: Optional[List[UploadFile]] = File(None),
    db: Session = Depends(get_db),
    current_user: Optional[User] = Depends(get_optional_user),
):
    """
    Trang /bao-cao: người dùng báo cáo một đường link / số điện thoại / số tài khoản lừa đảo kèm ảnh bằng chứng.
    Báo cáo ở trạng thái chờ duyệt, chỉ ảnh hưởng điểm rủi ro sau khi Quản trị viên duyệt.
    """
    gioi_han_gui.kiem_tra(request, "bao_cao")
    thanh_cong = {"message": "Cảm ơn bạn! Báo cáo đã được gửi và đang chờ quản trị viên duyệt."}
    if website:  # Bot điền ô bẫy: trả lời như thành công nhưng không lưu
        return thanh_cong

    if loai not in ("url", "phone", "bank_account"):
        raise HTTPException(status_code=400, detail="Loại đối tượng không hợp lệ")
    if the_loai not in VALID_SCAM_TYPES:
        raise HTTPException(status_code=400, detail="Vui lòng chọn thể loại lừa đảo")
    mo_ta = mo_ta.strip()
    if len(mo_ta) < 20:
        raise HTTPException(status_code=400, detail="Mô tả bằng chứng cần ít nhất 20 ký tự")
    if cam_ket not in ("true", "on", "1"):
        raise HTTPException(status_code=400, detail="Vui lòng xác nhận cam kết thông tin là đúng sự thật")
    email = (email or "").strip() or None
    if email and not EMAIL_RE.match(email):
        raise HTTPException(status_code=400, detail="Email không hợp lệ")

    value = chuan_hoa_gia_tri("domain" if loai == "url" else loai, gia_tri)
    phone = bank = url = None
    if loai == "phone":
        if len(value) not in (10, 11):
            raise HTTPException(status_code=400, detail="Số điện thoại không hợp lệ")
        phone = hien_thi = value
    elif loai == "bank_account":
        if not 6 <= len(value) <= 19:
            raise HTTPException(status_code=400, detail="Số tài khoản phải gồm 6-19 chữ số")
        ngan_hang = (ngan_hang or "").strip()
        bank = f"{ngan_hang}: {value}" if ngan_hang else value
        hien_thi = value
    else:
        if "." not in value:
            raise HTTPException(status_code=400, detail="Đường link không hợp lệ")
        url = gia_tri.strip()[:255]
        hien_thi = value

    anh = await luu_anh_bang_chung(files, toi_da=10)
    redacted, _ = PiiRedactor.redact(mo_ta)
    story = CommunityStory(
        user_id=current_user.id if current_user else None,
        title=f"{SCAM_TYPE_LABELS[the_loai]}: {hien_thi}"[:200],
        raw_content=mo_ta,
        redacted_content=redacted,
        scam_type=the_loai,
        reported_scammer_phone=phone,
        reported_scammer_bank=bank,
        reported_scammer_url=url,
        loss_amount=(so_tien or "").strip() or None,
        status="pending",
        nguon="nguoi_dung",
        email_nguoi_bao=email,
        anh_bang_chung=json.dumps(anh) if anh else None,
    )
    db.add(story)
    db.commit()
    return thanh_cong
