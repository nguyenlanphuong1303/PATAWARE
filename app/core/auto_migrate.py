"""
Tự động cập nhật cấu trúc CSDL khi khởi động.

Base.metadata.create_all() chỉ tạo bảng mới, KHÔNG thêm cột vào bảng đã có.
Hàm chay_migrate() kiểm tra từng cột cần có, thiếu thì ALTER TABLE ... ADD COLUMN,
rồi điền giá trị cho các dòng cũ. Chạy nhiều lần không sao (chỉ sửa những gì còn thiếu).
"""
from sqlalchemy import inspect, text

# (bảng, cột, kiểu dữ liệu SQL)
CAC_COT_CAN_CO = [
    ("scan_logs", "user_id", "INTEGER"),
    ("scam_reports", "complaint_kind", "VARCHAR(20)"),
    ("scam_reports", "contact_email", "VARCHAR(120)"),
    ("blacklists", "nguon", "VARCHAR(30)"),
    ("community_stories", "nguon", "VARCHAR(30)"),
    ("community_stories", "da_them_dsd", "BOOLEAN"),
    ("community_stories", "email_nguoi_bao", "VARCHAR(120)"),
    ("community_stories", "anh_bang_chung", "TEXT"),
]

# Các mã nguồn hợp lệ và tên hiển thị
NGUON_HOP_LE = {
    "admin": "Quản trị viên",
    "chongluadao": "Chống Lừa Đảo",
    "openphish": "OpenPhish",
    "tinh_bao": "Tình báo mạng",
    "nguoi_dung": "Người dùng",
    "du_lieu_mo": "Dữ liệu mở",
}


def nguon_tu_chu(mo_ta: str) -> str:
    """Đổi mô tả nguồn dạng chữ (vd. cột 'nguon' trong file Excel) sang mã ngắn."""
    s = (mo_ta or "").lower()
    if "chống lừa đảo" in s or "chongluadao" in s:
        return "chongluadao"
    if "openphish" in s:
        return "openphish"
    return "du_lieu_mo"


def chay_migrate(engine) -> None:
    insp = inspect(engine)
    bang_co_san = set(insp.get_table_names())
    for bang, cot, kieu in CAC_COT_CAN_CO:
        if bang not in bang_co_san:
            continue
        if cot in {c["name"] for c in insp.get_columns(bang)}:
            continue
        try:
            with engine.begin() as conn:
                conn.execute(text(f"ALTER TABLE {bang} ADD COLUMN {cot} {kieu} NULL"))
            print(f"[*] Đã bổ sung cột {bang}.{cot}")
        except Exception as e:
            print(f"[!] Không thể thêm cột {bang}.{cot}: {e}")

    # Điền nguồn cho các dòng cũ (chỉ dòng đang NULL)
    try:
        with engine.begin() as conn:
            if "blacklists" in bang_co_san:
                conn.execute(text("UPDATE blacklists SET nguon = 'chongluadao' WHERE nguon IS NULL AND reason LIKE '%Chống Lừa Đảo%'"))
                conn.execute(text("UPDATE blacklists SET nguon = 'openphish' WHERE nguon IS NULL AND reason LIKE '%OpenPhish%'"))
                conn.execute(text("UPDATE blacklists SET nguon = 'tinh_bao' WHERE nguon IS NULL AND reason LIKE '[%'"))
                conn.execute(text("UPDATE blacklists SET nguon = 'admin' WHERE nguon IS NULL"))
            if "community_stories" in bang_co_san:
                conn.execute(text("UPDATE community_stories SET nguon = 'du_lieu_mo' WHERE nguon IS NULL AND raw_content IS NULL"))
                conn.execute(text("UPDATE community_stories SET nguon = 'nguoi_dung' WHERE nguon IS NULL"))
    except Exception as e:
        print(f"[!] Không thể điền nguồn cho dữ liệu cũ: {e}")
