import logging
from typing import List, Optional
from fastapi import APIRouter, Depends, UploadFile, File, Form, HTTPException, status
from sqlalchemy.orm import Session

from app.core.database import get_db
from app.services.context_analyzer import ContextAnalyzer
from app.schemas.context import ContextAnalyzeResponse, FeedbackRequest

logger = logging.getLogger(__name__)

router = APIRouter()


@router.post("/analyze", response_model=ContextAnalyzeResponse)
async def analyze_context(
    text: Optional[str] = Form(None),
    input_type: str = Form("text"),
    my_account: Optional[str] = Form(None),
    files: Optional[List[UploadFile]] = File(None),
    db: Session = Depends(get_db)
):
    """
    Điểm cuối Phân tích Ngữ cảnh & Tâm lý Thao túng thời gian thực:
    - Tiếp nhận văn bản tin nhắn, email hoặc ảnh chụp chat / hóa đơn chuyển khoản (tối đa 3 ảnh).
    - Tự động che thông tin PII trước khi gửi đến Gemini.
    - Bóc tách từng chiêu thức thao túng kèm trích dẫn nguyên văn và giải thích cái bẫy.
    - Tự kiểm chứng bất thường trên hóa đơn (B01-B08).
    - Chấm điểm rủi ro đa tầng và lưu vào phiên làm việc.
    """
    images_bytes: List[bytes] = []
    if files:
        for f in files[:3]:
            try:
                content = await f.read()
                if content:
                    images_bytes.append(content)
            except Exception as e:
                logger.warning(f"[ContextEndpoint] Lỗi đọc file ảnh {f.filename}: {e}")

    if not (text and text.strip()) and not images_bytes:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Vui lòng cung cấp nội dung văn bản hoặc đính kèm ảnh chụp màn hình."
        )

    analyzer = ContextAnalyzer(db=db)
    result = analyzer.analyze(
        text=text,
        images_data=images_bytes,
        input_type=input_type,
        my_account=my_account
    )
    return result


@router.post("/feedback")
def submit_feedback(
    payload: FeedbackRequest
):
    """Tiếp nhận phản hồi người dùng khi một câu trích dẫn hoặc dấu hiệu bị báo sai."""
    logger.info(f"[ContextFeedback] Scan {payload.scan_id} - Báo cáo sai phần tử {payload.id}: {payload.reason}")
    return {
        "status": "success",
        "message": "Cảm ơn bạn đã phản hồi. Dữ liệu này sẽ được dùng để cải thiện độ chính xác của hệ thống."
    }
