from datetime import datetime
from sqlalchemy import Column, Integer, String, Text, ForeignKey, DateTime
from app.core.database import Base


class KhieuNai(Base):
    """
    Bảng khiếu nại của người bị cảnh báo nhầm (chủ website / chủ số điện thoại / chủ tài khoản)
    hoặc người dùng thấy PATAWARE đánh giá chưa đúng. Quản trị viên xem xét rồi chấp nhận / từ chối.
    """
    __tablename__ = "khieu_nai"

    id = Column(Integer, primary_key=True, index=True)
    email = Column(String(120), nullable=False, index=True)        # Email nhận kết quả (không bao giờ hiện công khai)
    loai = Column(String(20), nullable=False)                      # url | phone | bank_account
    gia_tri = Column(String(255), nullable=False, index=True)      # Giá trị đã chuẩn hóa
    vai_tro = Column(String(20), nullable=False, default="nguoi_dung")  # chu_so_huu | nguoi_dung
    ly_do = Column(Text, nullable=False)                           # Bằng chứng và giải thích
    anh = Column(Text, nullable=True)                              # JSON danh sách tên file ảnh bằng chứng
    blacklist_id = Column(Integer, ForeignKey("blacklists.id", ondelete="SET NULL"), nullable=True)
    status = Column(String(20), default="pending", index=True)     # pending | accepted | rejected
    ket_qua = Column(String(30), nullable=True)                    # xoa_khoi_danh_sach_den | ha_muc_do | giu_nguyen
    ghi_chu_admin = Column(Text, nullable=True)
    handled_by = Column(Integer, ForeignKey("users.id", ondelete="SET NULL"), nullable=True)
    handled_at = Column(DateTime, nullable=True)
    client_ip_hash = Column(String(64), nullable=True)
    created_at = Column(DateTime, default=datetime.utcnow, index=True)
