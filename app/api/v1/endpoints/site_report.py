"""
API cho trang kết quả kiểm tra đường link (chỉ nhận mã lượt quét, không nhận URL tùy ý):
- GET /api/v1/scan/site-info/{scan_id}          : IP, vị trí, nhà cung cấp, WHOIS/RDAP, nameservers
- GET /api/v1/scan/screenshot/{scan_id}         : trạng thái ảnh chụp (giao diện hỏi lại mỗi 1,5 giây)
- GET /api/v1/scan/screenshot/{scan_id}/image   : ảnh JPEG
"""
from fastapi import APIRouter, Depends, HTTPException
from fastapi.responses import Response
from sqlalchemy.orm import Session

from app.core.database import get_db
from app.models.scan_log import ScanLog
from app.services import screenshot_service, site_report

router = APIRouter()


def _get_link_scan(db: Session, scan_id: int) -> ScanLog:
    log = db.query(ScanLog).filter(ScanLog.id == scan_id).first()
    if not log or log.input_type not in ("url", "domain"):
        raise HTTPException(status_code=404, detail="Không tìm thấy lượt kiểm tra đường link này")
    return log


@router.get("/site-info/{scan_id}")
def get_site_info(scan_id: int, db: Session = Depends(get_db)):
    """Thông tin bổ sung về trang web. Trường nào không tra được thì không có trong kết quả."""
    log = _get_link_scan(db, scan_id)
    host = site_report.get_host(log.raw_input)
    if not host:
        return {"domain": None, "sources": []}
    cache_key = f"site-info:{host}"
    cached = site_report._cached(cache_key)
    if cached is not None:
        return cached
    return site_report._store(cache_key, site_report.domain_info(host))


@router.get("/screenshot/{scan_id}")
def get_screenshot_status(scan_id: int, db: Session = Depends(get_db)):
    log = _get_link_scan(db, scan_id)
    job = screenshot_service.get_job(scan_id)
    if job is None:
        # Máy chủ vừa khởi động lại hoặc ảnh đã hết hạn: chụp lại
        screenshot_service.start_capture(scan_id, log.raw_input)
        job = screenshot_service.get_job(scan_id) or {"status": "pending"}
    if job.get("status") == "ok":
        job["image_url"] = f"/api/v1/scan/screenshot/{scan_id}/image"
    return job


@router.get("/screenshot/{scan_id}/image")
def get_screenshot_image(scan_id: int):
    data = screenshot_service.get_image(scan_id)
    if not data:
        raise HTTPException(status_code=404, detail="Chưa có ảnh chụp")
    return Response(content=data, media_type="image/jpeg", headers={"Cache-Control": "private, max-age=7200"})
