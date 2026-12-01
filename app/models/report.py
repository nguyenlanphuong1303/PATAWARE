from datetime import datetime
from sqlalchemy import Column, Integer, String, Text, ForeignKey, DateTime
from app.core.database import Base


class ScamReport(Base):
    """
    Bảng lưu báo cáo do người dùng gửi lên, chờ Quản trị viên xử lý:
    - report_type = 'scam'         : Tố cáo một SĐT / STK / tên miền / link lừa đảo => duyệt xong sẽ đưa vào Blacklist.
    - report_type = 'wrong_result' : Báo kết quả quét sai (cảnh báo nhầm hoặc bỏ sót) để cải thiện hệ thống.
    """
    __tablename__ = "scam_reports"

    id = Column(Integer, primary_key=True, index=True)
    user_id = Column(Integer, ForeignKey("users.id", ondelete="SET NULL"), nullable=True)
    report_type = Column(String(20), default="scam", index=True, nullable=False)
    target_type = Column(String(30), nullable=False)        # 'phone', 'bank_account', 'domain', 'url', 'text'
    value = Column(String(500), nullable=False)             # Giá trị bị tố cáo
    bank_name = Column(String(100), nullable=True)
    description = Column(Text, nullable=True)               # Mô tả hành vi / lý do báo sai
    system_risk_level = Column(String(20), nullable=True)   # Kết quả hệ thống đã trả (với báo cáo kết quả sai)
    # Với khiếu nại: 'false_positive' (bị đánh giá nguy hiểm nhầm) | 'false_negative' (hệ thống bỏ sót lừa đảo)
    complaint_kind = Column(String(20), nullable=True)
    contact_email = Column(String(120), nullable=True)      # Email liên hệ để phản hồi (không bắt buộc)
    status = Column(String(20), default="pending", index=True)  # pending | approved | rejected
    handled_by = Column(Integer, ForeignKey("users.id", ondelete="SET NULL"), nullable=True)
    created_at = Column(DateTime, default=datetime.utcnow, index=True)
