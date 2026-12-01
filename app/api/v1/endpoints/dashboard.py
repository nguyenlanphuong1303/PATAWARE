from datetime import datetime, timedelta
from fastapi import APIRouter, Depends
from sqlalchemy.orm import Session
from sqlalchemy import func

from app.core.database import get_db
from app.models.scan_log import ScanLog
from app.models.blacklist import Blacklist
from app.schemas.dashboard import DashboardStatsResponse, ScamStatItem, TopReportedEntity

router = APIRouter()

# Nhãn tiếng Việt cho từng loại dữ liệu được kiểm tra
INPUT_TYPE_LABELS = {
    "url": "Đường link / Website",
    "domain": "Tên miền",
    "phone": "Số điện thoại",
    "bank_account": "Tài khoản ngân hàng",
    "text": "Tin nhắn / Đoạn chat",
    "image": "Ảnh chụp màn hình (OCR)",
}


@router.get("/stats", response_model=DashboardStatsResponse)
def get_dashboard_stats(db: Session = Depends(get_db)):
    """
    Dữ liệu cho Bản đồ Xu hướng & Bảng điều khiển Thời gian thực (Mục 3.3).
    Toàn bộ số liệu được tính trực tiếp từ bảng scan_logs và blacklists (không dùng số liệu giả).
    """
    total_scans = db.query(ScanLog).count()
    threats_blocked = db.query(ScanLog).filter(ScanLog.risk_level == "DANGEROUS").count()
    high_risk_ratio = round((threats_blocked / total_scans * 100), 1) if total_scans > 0 else 0.0

    # Phân bổ lượt kiểm tra có rủi ro (SUSPICIOUS + DANGEROUS) theo loại dữ liệu đầu vào
    type_counts = (
        db.query(ScanLog.input_type, func.count(ScanLog.id))
        .filter(ScanLog.risk_level.in_(["SUSPICIOUS", "DANGEROUS"]))
        .group_by(ScanLog.input_type)
        .all()
    )
    risky_total = sum(c for _, c in type_counts)
    categories = [
        ScamStatItem(
            label=INPUT_TYPE_LABELS.get(itype, itype),
            count=count,
            percentage=round(count / risky_total * 100, 1) if risky_total else 0.0,
        )
        for itype, count in sorted(type_counts, key=lambda x: -x[1])
    ]

    # Top các đối tượng lừa đảo bị tố cáo nhiều nhất từ danh sách đen
    top_scammers = [
        TopReportedEntity(value=b.value, type=b.type, report_count=b.report_count or 0, severity=b.severity or "high")
        for b in db.query(Blacklist).order_by(Blacklist.report_count.desc()).limit(5).all()
    ]

    # Xu hướng 7 ngày gần nhất: đếm thật theo ngày
    today = datetime.utcnow().date()
    start = datetime.combine(today - timedelta(days=6), datetime.min.time())
    logs = db.query(ScanLog.created_at, ScanLog.risk_level).filter(ScanLog.created_at >= start).all()
    buckets = {today - timedelta(days=i): {"scans": 0, "threats": 0} for i in range(6, -1, -1)}
    for created_at, level in logs:
        if not created_at:
            continue
        d = created_at.date()
        if d in buckets:
            buckets[d]["scans"] += 1
            if level == "DANGEROUS":
                buckets[d]["threats"] += 1
    recent_trend = [
        {"date": d.strftime("%d/%m"), "scans": v["scans"], "threats": v["threats"]}
        for d, v in sorted(buckets.items())
    ]

    return DashboardStatsResponse(
        total_scans=total_scans,
        threats_blocked=threats_blocked,
        high_risk_ratio=high_risk_ratio,
        scam_by_category=categories,
        top_reported_scammers=top_scammers,
        recent_trend_days=recent_trend,
    )
