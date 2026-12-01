"""Nạp file Excel dữ liệu lừa đảo vào database của PATAWARE.

Cách dùng (chạy ở thư mục gốc dự án PATAWARE, nơi có run.py):
    pip install pandas openpyxl
    python themdulieuexcel.py PATAWARE-dulieuluadao.xlsx            # nạp blacklists_VN + whitelist + community_stories
    python themdulieuexcel.py PATAWARE-dulieuluadao.xlsx --day-du   # nạp toàn bộ blacklists_day_du (gồm cả blacklists_VN)

- Giá trị được chuẩn hóa trước khi lưu: chữ thường, bỏ http(s)://, bỏ "www.", bỏ "/" cuối.
  Dòng loại "url" (vd. zalo.me/123, sites.google.com/site/abc) được so khớp theo CẢ đường dẫn,
  không bao giờ chặn cả tên miền dùng chung.
- Dòng nào đã có trong database (sau khi chuẩn hóa) sẽ được bỏ qua => chạy lại nhiều lần không bị trùng,
  báo cáo người dùng đã có vẫn giữ nguyên.
- Cột "nguon" của Excel được đổi sang mã ngắn: chongluadao / openphish / du_lieu_mo.
"""
import sys
from urllib.parse import unquote

import pandas as pd

from app.core.auto_migrate import chay_migrate, nguon_tu_chu
from app.core.database import SessionLocal, engine
from app.models import Base, Blacklist, WhitelistBrand, CommunityStory


def sach(v):
    """Đổi ô trống (NaN) của Excel thành None."""
    return None if pd.isna(v) else v


def chuan_hoa(loai: str, value) -> str:
    """Chuẩn hóa tên miền / link để so khớp được với nội dung người dùng nhập."""
    v = unquote(str(value).strip()).lower()
    for prefix in ("https://", "http://"):
        if v.startswith(prefix):
            v = v[len(prefix):]
    if v.startswith("www."):
        v = v[4:]
    v = v.rstrip("/")
    if loai == "domain":
        v = v.split("/")[0]
    return v


def main():
    if len(sys.argv) < 2:
        print(__doc__)
        return
    file = sys.argv[1]
    day_du = "--day-du" in sys.argv
    Base.metadata.create_all(bind=engine)
    chay_migrate(engine)  # đảm bảo đã có cột "nguon"
    db = SessionLocal()
    try:
        # 1. Danh sách đen
        sheet = "blacklists_day_du" if day_du else "blacklists_VN"
        df = pd.read_excel(file, sheet_name=sheet)
        da_co = {v.lower() for (v,) in db.query(Blacklist.value).all() if v}
        them, bo_qua = 0, 0
        for r in df.itertuples(index=False):
            loai = "url" if r.type == "url" else "domain" if r.type == "domain" else r.type
            value = chuan_hoa(loai, r.value) if loai in ("domain", "url") else str(r.value).strip()
            if not value or value in da_co:
                bo_qua += 1
                continue
            db.add(Blacklist(
                type=loai, value=value[:255], bank_name=sach(r.bank_name), owner_name=sach(r.owner_name),
                reason=sach(r.reason), report_count=int(r.report_count), severity=r.severity,
                nguon=nguon_tu_chu(sach(r.nguon) or ""),
            ))
            da_co.add(value)
            them += 1
            if them % 5000 == 0:
                db.commit()
        db.commit()
        print(f"blacklists: thêm {them} dòng từ sheet {sheet} (bỏ qua {bo_qua} dòng trùng)")

        # 2. Thương hiệu chính thức
        df = pd.read_excel(file, sheet_name="whitelist_brands")
        da_co = {d.lower() for (d,) in db.query(WhitelistBrand.domain).all()}
        them = 0
        for r in df.itertuples(index=False):
            domain = str(r.domain).strip().lower()
            if domain in da_co:
                continue
            db.add(WhitelistBrand(name=r.name, domain=domain, brand_keyword=str(r.brand_keyword).lower(), category=r.category))
            da_co.add(domain)
            them += 1
        db.commit()
        print(f"whitelist_brands: thêm {them} dòng")

        # 3. Câu chuyện cộng đồng (tin nhắn lừa đảo thật, đã được tác giả bộ dữ liệu che thông tin cá nhân)
        df = pd.read_excel(file, sheet_name="community_stories")
        da_co = {c for (c,) in db.query(CommunityStory.redacted_content).all()}
        them = 0
        for r in df.itertuples(index=False):
            if r.redacted_content in da_co:
                continue
            db.add(CommunityStory(
                title=r.title, redacted_content=r.redacted_content, scam_type=r.scam_type,
                reported_scammer_url=sach(r.reported_scammer_url), status=r.status, upvotes=int(r.upvotes),
                nguon=nguon_tu_chu(sach(r.nguon) or ""),  # Vietnamese SMS Dataset => du_lieu_mo
            ))
            da_co.add(r.redacted_content)
            them += 1
        db.commit()
        print(f"community_stories: thêm {them} dòng")
    finally:
        db.close()


if __name__ == "__main__":
    main()
