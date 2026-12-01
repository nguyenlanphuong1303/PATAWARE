"""
Đối soát đường link với nhiều nguồn tình báo mối đe dọa, chạy song song (tối đa 5 giây).

Quy tắc:
- Mỗi nguồn chỉ trả về 1 trong 3 trạng thái chắc chắn: "flagged" (có bằng chứng lừa đảo/mã độc),
  "suspicious" (có dấu hiệu nhưng chưa chắc), "clean" (nguồn đã kiểm tra, không có cảnh báo).
- Nguồn thiếu API key, lỗi mạng, quá thời gian hoặc không có dữ liệu => BỎ QUA hoàn toàn
  (không hiển thị, không bao giờ được tính là dấu hiệu nguy hiểm).

Nguồn:
  Không cần key : ChongLuaDao.vn, URLhaus (có thể cần key), OpenPhish (feed công khai), Spamhaus DBL (DNS)
  Cần key (.env): Google Safe Browsing, VirusTotal, PhishTank, IPQualityScore, APIVoid
"""
import socket
import threading
import time
from concurrent.futures import ThreadPoolExecutor, wait
from typing import Dict, List, Optional
from urllib.parse import quote, urlparse

import httpx

from app.core.config import settings
from app.services import site_report

FLAGGED, SUSPICIOUS, CLEAN = "flagged", "suspicious", "clean"
_ORDER = {FLAGGED: 0, SUSPICIOUS: 1, CLEAN: 2}
_TIMEOUT = httpx.Timeout(connect=2.5, read=4.0, write=2.0, pool=2.0)
_UA = {"User-Agent": "Pataware-AntiScam/1.0"}

# Nền tảng dùng chung tên miền cho nhiều trang khác nhau: không suy luận "đáng ngờ" chỉ vì trùng tên miền
_SHARED_HOSTS = {
    "docs.google.com", "sites.google.com", "drive.google.com", "forms.gle", "storage.googleapis.com",
    "github.com", "raw.githubusercontent.com", "ipfs.io", "dropbox.com", "www.dropbox.com", "onedrive.live.com",
}


def _res(name: str, status: str, detail: str = "") -> Dict[str, str]:
    return {"name": name, "status": status, "detail": detail}


def _setting(name: str) -> str:
    return str(getattr(settings, name, "") or "").strip()


# ---------------- Nguồn sẵn có (dùng lại bộ kiểm tra trong site_report) ----------------

def _from_site_report(fn, url: str) -> Optional[Dict[str, str]]:
    r = fn(url)
    if r["status"] == site_report.MALICIOUS:
        return _res(r["name"], FLAGGED, r.get("detail", ""))
    if r["status"] == site_report.SAFE:
        return _res(r["name"], CLEAN, r.get("detail", ""))
    return None  # chưa cấu hình / lỗi / không có dữ liệu => bỏ qua


def check_virustotal(url: str) -> Optional[Dict[str, str]]:
    key = _setting("VIRUSTOTAL_API_KEY")
    if not key:
        return None
    import base64
    url_id = base64.urlsafe_b64encode(url.encode()).decode().strip("=")
    with httpx.Client(timeout=_TIMEOUT) as c:
        r = c.get(f"https://www.virustotal.com/api/v3/urls/{url_id}", headers={"x-apikey": key})
    if r.status_code != 200:
        return None
    stats = r.json().get("data", {}).get("attributes", {}).get("last_analysis_stats", {}) or {}
    mal, sus = int(stats.get("malicious", 0)), int(stats.get("suspicious", 0))
    total = sum(int(v) for v in stats.values()) if stats else 0
    if not total:
        return None
    if mal >= 3:
        return _res("VirusTotal", FLAGGED, f"{mal}/{total} hãng bảo mật đánh giá độc hại")
    if mal >= 1 or sus >= 2:
        return _res("VirusTotal", SUSPICIOUS, f"{mal} độc hại, {sus} đáng ngờ trên {total} hãng bảo mật")
    return _res("VirusTotal", CLEAN, f"0/{total} hãng bảo mật cảnh báo")


# ---------------- OpenPhish (feed công khai, cập nhật định kỳ) ----------------

_openphish = {"ts": 0.0, "urls": set(), "hosts": set()}
_openphish_lock = threading.Lock()


def _load_openphish() -> bool:
    with _openphish_lock:
        if _openphish["urls"] and time.time() - _openphish["ts"] < 3600:
            return True
        try:
            with httpx.Client(timeout=_TIMEOUT, follow_redirects=True) as c:
                r = c.get("https://openphish.com/feed.txt", headers=_UA)
            if r.status_code != 200:
                return bool(_openphish["urls"])
            urls = {line.strip().rstrip("/").lower() for line in r.text.splitlines() if line.strip()}
            if not urls:
                return bool(_openphish["urls"])
            _openphish.update(ts=time.time(), urls=urls, hosts={(urlparse(u).hostname or "") for u in urls})
            return True
        except httpx.HTTPError:
            return bool(_openphish["urls"])


def check_openphish(url: str) -> Optional[Dict[str, str]]:
    if not _load_openphish():
        return None
    norm = url.strip().rstrip("/").lower()
    host = (urlparse(norm).hostname or "").lower()
    if norm in _openphish["urls"]:
        return _res("OpenPhish", FLAGGED, "Đường link có trong danh sách trang lừa đảo đang hoạt động")
    if host and host not in _SHARED_HOSTS and host in _openphish["hosts"]:
        return _res("OpenPhish", SUSPICIOUS, "Tên miền này đang chứa trang lừa đảo khác")
    return _res("OpenPhish", CLEAN, "Không có trong danh sách lừa đảo")


# ---------------- Spamhaus DBL (tra qua DNS, không cần key) ----------------

_spamhaus_ok = {"ts": 0.0, "ok": False}

_DBL_CODES = {
    "127.0.1.2": (SUSPICIOUS, "Tên miền phát tán thư rác"),
    "127.0.1.4": (FLAGGED, "Tên miền lừa đảo (phishing)"),
    "127.0.1.5": (FLAGGED, "Tên miền phát tán mã độc"),
    "127.0.1.6": (FLAGGED, "Tên miền điều khiển mạng máy tính ma (botnet)"),
    "127.0.1.102": (SUSPICIOUS, "Tên miền hợp lệ nhưng đang bị lợi dụng phát tán thư rác"),
    "127.0.1.103": (SUSPICIOUS, "Tên miền hợp lệ bị lợi dụng (chuyển hướng thư rác)"),
    "127.0.1.104": (FLAGGED, "Tên miền hợp lệ bị lợi dụng để lừa đảo"),
    "127.0.1.105": (FLAGGED, "Tên miền hợp lệ bị lợi dụng phát tán mã độc"),
    "127.0.1.106": (FLAGGED, "Tên miền hợp lệ bị lợi dụng cho botnet"),
}


def _spamhaus_usable() -> bool:
    """Spamhaus chặn truy vấn qua DNS công cộng (8.8.8.8...). Kiểm tra bằng tên miền thử nghiệm chính thức."""
    if time.time() - _spamhaus_ok["ts"] < 3600:
        return _spamhaus_ok["ok"]
    try:
        ok = socket.gethostbyname("dbltest.com.dbl.spamhaus.org") == "127.0.1.2"
    except (socket.gaierror, OSError):
        ok = False
    _spamhaus_ok.update(ts=time.time(), ok=ok)
    return ok


def check_spamhaus(url: str) -> Optional[Dict[str, str]]:
    if not _spamhaus_usable():
        return None
    domain = site_report.registered_domain(site_report.get_host(url))
    if not domain:
        return None
    try:
        code = socket.gethostbyname(f"{domain}.dbl.spamhaus.org")
    except socket.gaierror:
        return _res("Spamhaus DBL", CLEAN, "Không có trong danh sách chặn")
    if code in _DBL_CODES:
        status, detail = _DBL_CODES[code]
        return _res("Spamhaus DBL", status, detail)
    return None  # 127.255.255.x = lỗi truy vấn => bỏ qua


# ---------------- Nguồn cần API key ----------------

def check_phishtank(url: str) -> Optional[Dict[str, str]]:
    key = _setting("PHISHTANK_APP_KEY")
    if not key:
        return None
    with httpx.Client(timeout=_TIMEOUT) as c:
        r = c.post("https://checkurl.phishtank.com/checkurl/",
                   data={"url": url, "format": "json", "app_key": key},
                   headers={"User-Agent": "phishtank/pataware"})
    if r.status_code != 200:
        return None
    res = (r.json() or {}).get("results") or {}
    if res.get("in_database") and res.get("valid"):
        return _res("PhishTank", FLAGGED, "Cộng đồng PhishTank đã xác minh là trang lừa đảo")
    if res.get("in_database"):
        return _res("PhishTank", SUSPICIOUS, "Có trong cơ sở dữ liệu, chưa được xác minh")
    return _res("PhishTank", CLEAN, "Không có trong cơ sở dữ liệu lừa đảo")


def check_ipqs(url: str) -> Optional[Dict[str, str]]:
    key = _setting("IPQS_API_KEY")
    if not key:
        return None
    with httpx.Client(timeout=_TIMEOUT) as c:
        r = c.get(f"https://ipqualityscore.com/api/json/url/{key}/{quote(url, safe='')}", params={"strictness": 0})
    if r.status_code != 200:
        return None
    d = r.json() or {}
    if not d.get("success"):
        return None
    score = int(d.get("risk_score") or 0)
    if d.get("phishing") or d.get("malware") or score >= 85:
        kinds = [label for k, label in (("phishing", "lừa đảo"), ("malware", "mã độc")) if d.get(k)]
        reason = ("Phát hiện " + ", ".join(kinds)) if kinds else "Điểm rủi ro cao"
        return _res("IPQualityScore", FLAGGED, f"{reason} ({score}/100)")
    if d.get("suspicious") or score >= 75:
        return _res("IPQualityScore", SUSPICIOUS, f"Đáng ngờ ({score}/100)")
    return _res("IPQualityScore", CLEAN, f"Điểm rủi ro {score}/100")


def check_apivoid(url: str) -> Optional[Dict[str, str]]:
    key = _setting("APIVOID_API_KEY")
    if not key:
        return None
    score = None
    with httpx.Client(timeout=_TIMEOUT) as c:
        r = c.post("https://api.apivoid.com/v2/url-reputation", json={"url": url},
                   headers={"X-API-Key": key, "Content-Type": "application/json"})
        if r.status_code == 200:
            score = ((r.json() or {}).get("risk_score") or {}).get("result")
        else:  # API phiên bản cũ
            r = c.get("https://endpoint.apivoid.com/urlrep/v1/pay-as-you-go/", params={"key": key, "url": url})
            if r.status_code == 200:
                score = (((r.json() or {}).get("data") or {}).get("report") or {}).get("risk_score", {}).get("result")
    if score is None:
        return None
    score = int(score)
    if score >= 80:
        return _res("APIVoid", FLAGGED, f"Điểm rủi ro {score}/100")
    if score >= 50:
        return _res("APIVoid", SUSPICIOUS, f"Điểm rủi ro {score}/100")
    return _res("APIVoid", CLEAN, f"Điểm rủi ro {score}/100")


# ---------------- Tổng hợp ----------------

def _safe(fn, *args) -> Optional[Dict[str, str]]:
    try:
        return fn(*args)
    except Exception:
        return None


def check_all(url: str, timeout: float = 5.0) -> List[Dict[str, str]]:
    """Chạy song song mọi nguồn. Trả về các nguồn có kết quả chắc chắn, nguồn cảnh báo đứng đầu."""
    url = site_report.normalize_url(url)
    tasks = [
        lambda: _from_site_report(site_report.check_chongluadao, url),
        lambda: _from_site_report(site_report.check_urlhaus, url),
        lambda: _from_site_report(site_report.check_google_safe_browsing, url),
        lambda: check_virustotal(url),
        lambda: check_openphish(url),
        lambda: check_spamhaus(url),
        lambda: check_phishtank(url),
        lambda: check_ipqs(url),
        lambda: check_apivoid(url),
    ]
    ex = ThreadPoolExecutor(max_workers=len(tasks))
    futures = [ex.submit(_safe, t) for t in tasks]
    done, _ = wait(futures, timeout=timeout)
    ex.shutdown(wait=False, cancel_futures=True)  # nguồn quá 5 giây bị bỏ qua, không chặn kết quả
    results = [f.result() for f in futures if f in done and f.result()]
    return sorted(results, key=lambda r: _ORDER.get(r["status"], 9))
