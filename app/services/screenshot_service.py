"""
Chụp ảnh màn hình website bằng trình duyệt Chrome/Edge chạy ẩn (headless) trên máy chủ.

An toàn:
- Chỉ chụp địa chỉ http/https công khai (chặn localhost, mạng LAN... chống SSRF).
- Mỗi lần chụp dùng hồ sơ trình duyệt tạm, ẩn danh, tắt tiện ích, xóa sau khi chụp.
- Giới hạn 2 lượt chụp đồng thời, timeout 30 giây, lưu đệm ảnh 1 giờ (chỉ trong RAM).
- Kiểm tra từng bước chuyển hướng: không cho trang chuyển hướng về mạng nội bộ.
"""
import io
import os
import socket
import shutil
import subprocess
import tempfile
import threading
import time
from collections import OrderedDict
from typing import Optional

import httpx
from PIL import Image

from app.services.site_report import get_host, is_public_host, normalize_url

_CACHE: "OrderedDict[str, tuple]" = OrderedDict()
_CACHE_MAX = 60
_CACHE_TTL = 3600
_SEMAPHORE = threading.Semaphore(2)
_LOCK = threading.Lock()
_INFLIGHT: dict = {}          # URL đang được chụp -> threading.Event
_ERRORS: dict = {}            # URL chụp lỗi gần đây -> (thời điểm, thông báo), tránh mở trình duyệt lặp lại
_ERROR_TTL = 300

BROWSER_CANDIDATES = [
    os.getenv("CHROME_PATH", ""),
    r"C:\Program Files\Google\Chrome\Application\chrome.exe",
    r"C:\Program Files (x86)\Google\Chrome\Application\chrome.exe",
    os.path.expandvars(r"%LOCALAPPDATA%\Google\Chrome\Application\chrome.exe"),
    r"C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe",
    r"C:\Program Files\Microsoft\Edge\Application\msedge.exe",
]


# Chụp ở khổ điện thoại: vừa khít cột giữa của trang kết quả, chữ vẫn đọc được
USER_AGENT = (
    "Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 "
    "(KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36"
)
# Chrome trên Windows không dựng được cửa sổ hẹp hơn ~500px, nên dùng 500px để ảnh không bị cắt
VIEWPORT = (500, 1000)


class ScreenshotError(Exception):
    pass


def find_browser() -> Optional[str]:
    for path in BROWSER_CANDIDATES:
        if path and os.path.isfile(path):
            return path
    for name in ("google-chrome", "chromium", "chromium-browser", "chrome", "msedge"):
        found = shutil.which(name)
        if found:
            return found
    return None


def capture(raw_url: str) -> bytes:
    """Trả về ảnh JPEG chụp phần đầu trang web. Ném ScreenshotError nếu không chụp được."""
    url = normalize_url(raw_url)
    host = get_host(url)
    if not is_public_host(host):
        raise ScreenshotError("Không thể chụp địa chỉ này (tên miền không tồn tại hoặc là địa chỉ nội bộ).")

    key = url.lower()
    with _LOCK:
        item = _CACHE.get(key)
        if item and time.time() - item[0] < _CACHE_TTL:
            _CACHE.move_to_end(key)
            return item[1]
        err = _ERRORS.get(key)
        if err and time.time() - err[0] < _ERROR_TTL:
            raise ScreenshotError(err[1])
        # Nếu trang này đang được chụp (vd. chụp nền ngay sau khi quét) thì chờ dùng chung kết quả
        event = _INFLIGHT.get(key)
        is_owner = event is None
        if is_owner:
            event = threading.Event()
            _INFLIGHT[key] = event

    if not is_owner:
        event.wait(timeout=60)
        with _LOCK:
            item = _CACHE.get(key)
            err = _ERRORS.get(key)
        if item:
            return item[1]
        raise ScreenshotError(err[1] if err else "Không chụp được ảnh trang web.")

    try:
        data = _shoot(url)
    except ScreenshotError as e:
        with _LOCK:
            _ERRORS[key] = (time.time(), str(e))
            if len(_ERRORS) > 500:
                _ERRORS.clear()
        raise
    finally:
        with _LOCK:
            _INFLIGHT.pop(key, None)
        event.set()

    with _LOCK:
        _CACHE[key] = (time.time(), data)
        while len(_CACHE) > _CACHE_MAX:
            _CACHE.popitem(last=False)
    return data


def _shoot(url: str) -> bytes:
    """Mở trang bằng trình duyệt ẩn và trả về ảnh JPEG."""
    browser = find_browser()
    if not browser:
        raise ScreenshotError("Máy chủ chưa cài Chrome/Edge để chụp ảnh màn hình.")

    if not _SEMAPHORE.acquire(timeout=40):
        raise ScreenshotError("Hệ thống đang bận, vui lòng thử lại sau.")
    tmp_dir = tempfile.mkdtemp(prefix="pataware_shot_")
    try:
        out_path = os.path.join(tmp_dir, "shot.png")
        cmd = [
            browser,
            "--headless=new",
            "--disable-gpu",
            "--hide-scrollbars",
            "--no-first-run",
            "--no-default-browser-check",
            "--disable-extensions",
            "--disable-sync",
            "--mute-audio",
            "--incognito",
            "--block-new-web-contents",
            f"--user-data-dir={os.path.join(tmp_dir, 'profile')}",
            # Dùng user-agent của Chrome thông thường: nhiều trang chặn hoặc chỉ hiện màn hình chờ với "HeadlessChrome"
            f"--user-agent={USER_AGENT}",
            f"--window-size={VIEWPORT[0]},{VIEWPORT[1]}",
            "--force-device-scale-factor=2",
            "--run-all-compositor-stages-before-draw",
            "--virtual-time-budget=15000",
            f"--screenshot={out_path}",
            url,
        ]
        try:
            subprocess.run(cmd, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, timeout=30, check=False)
        except subprocess.TimeoutExpired:
            raise ScreenshotError("Trang web phản hồi quá lâu.")
        if not os.path.isfile(out_path) or os.path.getsize(out_path) < 1000:
            raise ScreenshotError("Không tải được trang web để chụp.")

        img = Image.open(out_path).convert("RGB")
        img = img.crop((0, 0, img.width, min(img.height, VIEWPORT[1] * 2)))
        img.thumbnail((640, 1300))
        buf = io.BytesIO()
        img.save(buf, format="JPEG", quality=82, optimize=True)
        data = buf.getvalue()
    finally:
        _SEMAPHORE.release()
        shutil.rmtree(tmp_dir, ignore_errors=True)
    return data


# ======================== CHỤP NỀN THEO MÃ LƯỢT QUÉT ========================
# Giao diện gọi /scan/screenshot/{scan_id} mỗi 1,5 giây để lấy trạng thái:
#   pending | ok | unreachable | blocked | error | disabled

_JOBS: "OrderedDict[int, dict]" = OrderedDict()
_JOBS_MAX = 300
_JOB_TTL = 7200


def _set_job(scan_id: int, **fields) -> None:
    with _LOCK:
        job = _JOBS.get(scan_id, {})
        job.update(fields, ts=time.time())
        _JOBS[scan_id] = job
        _JOBS.move_to_end(scan_id)
        while len(_JOBS) > _JOBS_MAX:
            _JOBS.popitem(last=False)


def _guard_request(request: httpx.Request) -> None:
    """Chặn mọi yêu cầu (kể cả sau chuyển hướng) trỏ về mạng nội bộ."""
    if request.url.scheme not in ("http", "https") or not is_public_host(request.url.host or ""):
        raise ScreenshotError("Đã chặn chụp ảnh: địa chỉ trỏ về mạng nội bộ.")


def _probe(url: str):
    """Thử truy cập trang (chỉ đọc phần đầu phản hồi) để lấy mã HTTP và địa chỉ cuối sau chuyển hướng."""
    try:
        with httpx.Client(timeout=httpx.Timeout(8.0, connect=5.0), follow_redirects=True, max_redirects=8,
                          headers={"User-Agent": USER_AGENT}, event_hooks={"request": [_guard_request]}) as c:
            with c.stream("GET", url) as r:
                return r.status_code, str(r.url)
    except ScreenshotError:
        raise
    except httpx.TooManyRedirects:
        raise ScreenshotError("Không truy cập được trang: chuyển hướng quá nhiều lần.")
    except httpx.TimeoutException:
        raise ScreenshotError("Không truy cập được trang: máy chủ của trang không phản hồi.")
    except httpx.HTTPError as e:
        if "CERTIFICATE" in str(e).upper() or "SSL" in str(e).upper():
            raise ScreenshotError("Không truy cập được trang: chứng chỉ bảo mật (SSL) không hợp lệ.")
        raise ScreenshotError("Không truy cập được trang.")


def _run_job(scan_id: int, raw_url: str) -> None:
    url = normalize_url(raw_url)
    host = get_host(url)
    try:
        socket.getaddrinfo(host, None)
    except (socket.gaierror, UnicodeError):
        _set_job(scan_id, status="unreachable", error="Không truy cập được trang: tên miền không tồn tại hoặc đã bị gỡ bỏ.")
        return
    if not is_public_host(host):
        _set_job(scan_id, status="blocked", error="Đã chặn chụp ảnh: địa chỉ trỏ về mạng nội bộ.")
        return
    try:
        http_status, final_url = _probe(url)
    except ScreenshotError as e:
        _set_job(scan_id, status="blocked" if "nội bộ" in str(e) else "unreachable", error=str(e))
        return
    try:
        data = capture(final_url)
    except ScreenshotError as e:
        _set_job(scan_id, status="error", error=str(e), http_status=http_status, final_url=final_url)
        return
    _set_job(scan_id, status="ok", error=None, http_status=http_status, final_url=final_url, image=data)


def start_capture(scan_id: int, raw_url: str) -> None:
    """Bắt đầu chụp ảnh ở luồng nền (không làm chậm kết quả quét)."""
    from app.core.config import settings
    if not getattr(settings, "ENABLE_SCREENSHOT", True):
        _set_job(scan_id, status="disabled", error=None)
        return
    with _LOCK:
        job = _JOBS.get(scan_id)
        if job and job.get("status") == "pending":
            return
    _set_job(scan_id, status="pending", error=None)
    threading.Thread(target=_run_job, args=(scan_id, raw_url), daemon=True).start()


def get_job(scan_id: int) -> Optional[dict]:
    with _LOCK:
        job = _JOBS.get(scan_id)
        if not job or time.time() - job["ts"] > _JOB_TTL:
            return None
        return {k: v for k, v in job.items() if k not in ("image", "ts")}


def get_image(scan_id: int) -> Optional[bytes]:
    with _LOCK:
        job = _JOBS.get(scan_id)
        return job.get("image") if job else None
