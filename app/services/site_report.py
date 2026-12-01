"""
Báo cáo chi tiết cho trang kết quả kiểm tra (3 cột):
- Kết quả từng nguồn đối soát (danh sách đen Pataware, cộng đồng, URLhaus, Google Safe Browsing, VirusTotal...)
- Thông tin bổ sung về tên miền (IP, vị trí, nhà cung cấp, WHOIS, nameservers)
- Thông tin số điện thoại / tài khoản ngân hàng / tin nhắn
Mọi truy vấn mạng đều có timeout ngắn và bộ nhớ đệm 1 giờ để trang kết quả hiển thị nhanh.
"""
import base64
import ipaddress
import re
import socket
import time
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime
from typing import Any, Dict, List, Optional
from urllib.parse import urlparse

import httpx
from sqlalchemy.orm import Session

from app.core.config import settings
from app.models.blacklist import Blacklist
from app.models.community import CommunityStory
from app.models.report import ScamReport

try:
    import whois
except ImportError:  # pragma: no cover
    whois = None

_CACHE: Dict[str, tuple] = {}
_CACHE_TTL = 3600
_TIMEOUT = httpx.Timeout(connect=3.0, read=5.0, write=3.0, pool=3.0)

# Trạng thái hiển thị cho từng nguồn
SAFE, MALICIOUS, NOT_FOUND, UNCONFIGURED, ERROR = "safe", "malicious", "not_found", "unconfigured", "error"

# Đầu số di động Việt Nam theo nhà mạng
CARRIER_PREFIXES = {
    "Viettel": ["086", "096", "097", "098", "032", "033", "034", "035", "036", "037", "038", "039"],
    "Vinaphone": ["088", "091", "094", "081", "082", "083", "084", "085"],
    "MobiFone": ["089", "090", "093", "070", "076", "077", "078", "079"],
    "Vietnamobile": ["092", "056", "058"],
    "Gmobile": ["099", "059"],
    "iTel": ["087"],
    "Reddi": ["055"],
}


def _cached(key: str):
    item = _CACHE.get(key)
    if item and time.time() - item[0] < _CACHE_TTL:
        return item[1]
    return None


def _store(key: str, value):
    if len(_CACHE) > 2000:
        _CACHE.clear()
    _CACHE[key] = (time.time(), value)
    return value


def normalize_url(raw: str) -> str:
    raw = (raw or "").strip()
    if not re.match(r"^https?://", raw, re.I):
        raw = "http://" + raw
    return raw


def get_host(raw: str) -> str:
    host = (urlparse(normalize_url(raw)).hostname or "").lower()
    return host[4:] if host.startswith("www.") else host


def is_public_host(host: str) -> bool:
    """Chặn truy cập địa chỉ nội bộ (localhost, mạng LAN...) để tránh lỗ hổng SSRF."""
    if not host or host in ("localhost",) or host.endswith(".local") or host.endswith(".internal"):
        return False
    try:
        infos = socket.getaddrinfo(host, None)
    except (socket.gaierror, UnicodeError):
        return False
    for info in infos:
        try:
            ip = ipaddress.ip_address(info[4][0])
        except ValueError:
            return False
        if not ip.is_global:
            return False
    return True


# ======================== CÁC NGUỒN ĐỐI SOÁT ========================

def _src(name: str, status: str, detail: str = "") -> Dict[str, str]:
    return {"name": name, "status": status, "detail": detail}


def check_pataware_blacklist(db: Session, values: List[str]) -> Dict[str, str]:
    item = db.query(Blacklist).filter(Blacklist.value.in_([v for v in values if v])).first()
    if item:
        return _src("Danh sách đen Pataware", MALICIOUS, f"{item.report_count} lượt tố cáo · {item.reason or ''}".strip(" ·"))
    return _src("Danh sách đen Pataware", SAFE, "Không có trong danh sách đen")


def check_community(db: Session, values: List[str]) -> Dict[str, str]:
    values = [v for v in values if v]
    if not values:
        return _src("Báo cáo cộng đồng", NOT_FOUND)
    # Chỉ đếm tố cáo đã được quản trị viên duyệt (tố cáo chờ duyệt chưa được tính)
    reports = db.query(ScamReport).filter(ScamReport.value.in_(values), ScamReport.report_type == "scam",
                                          ScamReport.status == "approved").count()
    stories = 0
    for v in values:
        stories += db.query(CommunityStory).filter(
            CommunityStory.status == "approved",
            (CommunityStory.raw_content.contains(v)) | (CommunityStory.reported_scammer_url.contains(v))
            | (CommunityStory.reported_scammer_phone.contains(v)) | (CommunityStory.reported_scammer_bank.contains(v)),
        ).count()
    total = reports + stories
    if total:
        return _src("Báo cáo cộng đồng", MALICIOUS, f"{reports} báo cáo · {stories} bài chia sẻ nhắc đến")
    return _src("Báo cáo cộng đồng", NOT_FOUND, "Chưa có ai báo cáo")


def check_urlhaus(url: str) -> Dict[str, str]:
    name = "URLhaus (abuse.ch)"
    if not getattr(settings, "ENABLE_URLHAUS_CHECK", True):
        return _src(name, UNCONFIGURED, "Đã tắt")
    headers = {"User-Agent": "Pataware-AntiScam/1.0"}
    key = (getattr(settings, "URLHAUS_AUTH_KEY", "") or "").strip()
    if key:
        headers["Auth-Key"] = key
    try:
        with httpx.Client(timeout=_TIMEOUT) as c:
            r = c.post("https://urlhaus-api.abuse.ch/v1/url/", data={"url": url}, headers=headers)
        if r.status_code in (401, 403):
            return _src(name, UNCONFIGURED, "Cần URLHAUS_AUTH_KEY")
        if r.status_code != 200:
            return _src(name, ERROR, f"HTTP {r.status_code}")
        data = r.json()
        if data.get("query_status") == "ok":
            return _src(name, MALICIOUS, f"Phát tán mã độc ({data.get('threat', 'malware')})")
        if data.get("query_status") == "no_results":
            return _src(name, SAFE, "Không có trong CSDL mã độc")
        return _src(name, NOT_FOUND, str(data.get("query_status", "")))
    except httpx.HTTPError:
        return _src(name, ERROR, "Không phản hồi")


def check_google_safe_browsing(url: str) -> Dict[str, str]:
    name = "Google Safe Browsing"
    key = (settings.GOOGLE_SAFE_BROWSING_API_KEY or "").strip()
    if not key:
        return _src(name, UNCONFIGURED, "Chưa cấu hình API key")
    payload = {
        "client": {"clientId": "pataware", "clientVersion": "1.0"},
        "threatInfo": {
            "threatTypes": ["MALWARE", "SOCIAL_ENGINEERING", "UNWANTED_SOFTWARE", "POTENTIALLY_HARMFUL_APPLICATION"],
            "platformTypes": ["ANY_PLATFORM"],
            "threatEntryTypes": ["URL"],
            "threatEntries": [{"url": url}],
        },
    }
    try:
        with httpx.Client(timeout=_TIMEOUT) as c:
            r = c.post("https://safebrowsing.googleapis.com/v4/threatMatches:find", params={"key": key}, json=payload)
        if r.status_code != 200:
            return _src(name, ERROR, f"HTTP {r.status_code}")
        matches = r.json().get("matches", [])
        if matches:
            return _src(name, MALICIOUS, ", ".join(sorted({m.get("threatType", "") for m in matches})))
        return _src(name, SAFE, "Không phát hiện mối đe dọa")
    except httpx.HTTPError:
        return _src(name, ERROR, "Không phản hồi")


def check_virustotal(url: str) -> Dict[str, str]:
    name = "VirusTotal"
    key = (settings.VIRUSTOTAL_API_KEY or "").strip()
    if not key:
        return _src(name, UNCONFIGURED, "Chưa cấu hình API key")
    url_id = base64.urlsafe_b64encode(url.encode()).decode().strip("=")
    try:
        with httpx.Client(timeout=_TIMEOUT) as c:
            r = c.get(f"https://www.virustotal.com/api/v3/urls/{url_id}", headers={"x-apikey": key})
        if r.status_code == 404:
            return _src(name, NOT_FOUND, "Chưa từng được quét")
        if r.status_code != 200:
            return _src(name, ERROR, f"HTTP {r.status_code}")
        stats = r.json().get("data", {}).get("attributes", {}).get("last_analysis_stats", {})
        mal, sus = stats.get("malicious", 0), stats.get("suspicious", 0)
        total = sum(stats.values()) if stats else 0
        if mal or sus >= 2:
            return _src(name, MALICIOUS, f"{mal}/{total} hãng bảo mật cảnh báo")
        return _src(name, SAFE, f"0/{total} hãng bảo mật cảnh báo")
    except httpx.HTTPError:
        return _src(name, ERROR, "Không phản hồi")


def check_chongluadao(url: str) -> Dict[str, str]:
    name = "ChongLuaDao.vn"
    if not getattr(settings, "ENABLE_CHONGLUADAO_CHECK", True):
        return _src(name, UNCONFIGURED, "Đã tắt")
    try:
        with httpx.Client(timeout=_TIMEOUT) as c:
            r = c.post("https://api.chongluadao.vn/v2/antiphishing", json={"url": url},
                       headers={"User-Agent": "Pataware-AntiScam/1.0"})
        if r.status_code != 200:
            return _src(name, ERROR, f"HTTP {r.status_code}")
        data = r.json()
        if data.get("type") == "malicious" or data.get("status") in ("bad", "unsafe", "scam") or data.get("is_malicious") is True:
            return _src(name, MALICIOUS, data.get("reason") or "Có trong danh sách cảnh báo")
        return _src(name, SAFE, "Không có trong danh sách cảnh báo")
    except (httpx.HTTPError, ValueError):
        return _src(name, ERROR, "Không phản hồi")


# ======================== THÔNG TIN TÊN MIỀN ========================

def _fmt_date(v) -> Optional[str]:
    if isinstance(v, list):
        v = v[0] if v else None
    if isinstance(v, datetime):
        return v.strftime("%d/%m/%Y")
    return str(v) if v else None


def lookup_whois(domain: str) -> Dict[str, Any]:
    if not whois:
        return {}
    try:
        old = socket.getdefaulttimeout()
        socket.setdefaulttimeout(5)
        try:
            w = whois.whois(domain)
        finally:
            socket.setdefaulttimeout(old)
    except Exception:
        return {}
    ns = w.get("name_servers") or []
    if isinstance(ns, str):
        ns = [ns]
    created = w.get("creation_date")
    created0 = created[0] if isinstance(created, list) and created else created
    age = None
    if isinstance(created0, datetime):
        age = (datetime.now(created0.tzinfo) - created0).days
    return {
        "registrar": w.get("registrar"),
        "creation_date": _fmt_date(created),
        "expiration_date": _fmt_date(w.get("expiration_date")),
        "updated_date": _fmt_date(w.get("updated_date")),
        "age_days": age,
        "name_servers": sorted({str(n).lower().rstrip(".") for n in ns})[:6],
        "registrant_country": w.get("country"),
    }


def lookup_ip_geo(ip: str) -> Dict[str, Any]:
    token = (getattr(settings, "IPINFO_TOKEN", "") or "").strip()
    if token:
        try:
            with httpx.Client(timeout=_TIMEOUT) as c:
                r = c.get(f"https://ipinfo.io/{ip}/json", params={"token": token})
            if r.status_code == 200:
                d = r.json()
                loc = ", ".join([x for x in [d.get("city"), d.get("country")] if x])
                org = d.get("org") or ""  # dạng "AS13335 Cloudflare, Inc."
                return {"location": loc or None, "isp": org.split(" ", 1)[1] if org.startswith("AS") and " " in org else org or None,
                        "asn": org or None, "geo_source": "ipinfo.io"}
        except (httpx.HTTPError, ValueError):
            pass
    try:
        with httpx.Client(timeout=_TIMEOUT) as c:
            r = c.get(f"http://ip-api.com/json/{ip}", params={"fields": "status,country,regionName,city,isp,org,as"})
        d = r.json()
        if d.get("status") != "success":
            return {}
        loc = ", ".join([x for x in [d.get("city"), d.get("country")] if x])
        return {"location": loc or None, "isp": d.get("isp") or d.get("org"), "asn": d.get("as"), "geo_source": "ip-api.com"}
    except (httpx.HTTPError, ValueError):
        return {}


def registered_domain(host: str) -> str:
    """login.verify.mbbank.top -> mbbank.top (WHOIS/RDAP chỉ tra được tên miền gốc)."""
    try:
        import tldextract
        ext = tldextract.TLDExtract(suffix_list_urls=())(host)  # dùng danh sách hậu tố có sẵn, không tải mạng
        if ext.domain and ext.suffix:
            return f"{ext.domain}.{ext.suffix}"
    except Exception:
        pass
    return host


def _parse_iso(value: Optional[str]) -> Optional[datetime]:
    if not value:
        return None
    try:
        return datetime.fromisoformat(value.replace("Z", "+00:00"))
    except ValueError:
        return None


def lookup_rdap(domain: str) -> Dict[str, Any]:
    """Dự phòng khi WHOIS không trả dữ liệu: tra RDAP (chuẩn mới thay WHOIS) qua rdap.org."""
    try:
        with httpx.Client(timeout=_TIMEOUT, follow_redirects=True) as c:
            r = c.get(f"https://rdap.org/domain/{domain}", headers={"Accept": "application/rdap+json"})
        if r.status_code != 200:
            return {}
        d = r.json()
    except (httpx.HTTPError, ValueError):
        return {}
    events = {e.get("eventAction"): _parse_iso(e.get("eventDate")) for e in d.get("events", [])}
    registrar = None
    for ent in d.get("entities", []):
        if "registrar" in (ent.get("roles") or []):
            for item in (ent.get("vcardArray") or [None, []])[1]:
                if item and item[0] == "fn":
                    registrar = item[3]
            break
    created = events.get("registration")
    age = (datetime.now(created.tzinfo) - created).days if created else None
    fmt = lambda dt: dt.strftime("%d/%m/%Y") if dt else None
    return {
        "registrar": registrar,
        "creation_date": fmt(created),
        "expiration_date": fmt(events.get("expiration")),
        "updated_date": fmt(events.get("last changed")),
        "age_days": age,
        "name_servers": sorted({(n.get("ldhName") or "").lower().rstrip(".") for n in d.get("nameservers", []) if n.get("ldhName")})[:6],
    }


def domain_info(host: str) -> Dict[str, Any]:
    root = registered_domain(host)
    try:
        ip = socket.gethostbyname(host)
    except (socket.gaierror, UnicodeError):
        ip = None
    sources: List[str] = []
    info: Dict[str, Any] = {"domain": host, "registered_domain": root, "ip": ip, "resolvable": ip is not None}
    if ip:
        sources.append("DNS")
    with ThreadPoolExecutor(max_workers=2) as ex:
        f_whois = ex.submit(lookup_whois, root)
        f_geo = ex.submit(lookup_ip_geo, ip) if ip else None
        try:
            w = f_whois.result(timeout=8)
        except Exception:
            w = {}
        if w.get("registrar") or w.get("creation_date"):
            sources.append("WHOIS")
        else:
            rd = lookup_rdap(root)
            if rd.get("registrar") or rd.get("creation_date"):
                w = rd
                sources.append("RDAP")
        info.update({k: v for k, v in w.items() if v not in (None, [], "")})
        if f_geo:
            try:
                geo = f_geo.result(timeout=8)
            except Exception:
                geo = {}
            if geo:
                sources.append(geo.pop("geo_source", "ip-api.com"))
                info.update(geo)
    info["sources"] = sources
    return info


# ======================== SĐT / STK / TIN NHẮN ========================

def phone_info(phone: str) -> Dict[str, Any]:
    digits = re.sub(r"\D", "", phone)
    if digits.startswith("84") and len(digits) == 11:
        digits = "0" + digits[2:]
    carrier = None
    for name, prefixes in CARRIER_PREFIXES.items():
        if digits[:3] in prefixes:
            carrier = name
            break
    kind = "Di động" if carrier else ("Tổng đài / Dịch vụ" if digits.startswith(("1800", "1900")) else
                                       ("Cố định" if digits.startswith("02") else "Không xác định"))
    return {"normalized": digits, "carrier": carrier, "kind": kind, "valid": bool(re.fullmatch(r"0\d{9}|1[89]00\d{4,6}|02\d{9}", digits))}


def extract_entities(text: str) -> Dict[str, List[str]]:
    urls = re.findall(r"(?:https?://|www\.)[^\s<>\"']+|\b[a-z0-9-]+(?:\.[a-z0-9-]+)*\.(?:com|vn|net|org|xyz|top|site|vip|club|online|info|cc|tk|me|io|app|shop|link|click)(?:/[^\s]*)?",
                      text, re.I)
    phones = re.findall(r"(?<!\d)(?:\+84|0)(?:[\s.-]?\d){9}(?!\d)", text)
    accounts = [a for a in re.findall(r"(?<!\d)\d{8,16}(?!\d)", text) if not re.fullmatch(r"0\d{9}", a)]
    otp = bool(re.search(r"\botp\b|mã xác (thực|nhận)", text, re.I))
    clean = lambda xs: list(dict.fromkeys(x.strip(".,;)") for x in xs))[:8]
    return {"urls": clean(urls), "phones": clean([re.sub(r"[\s.-]", "", p) for p in phones]), "accounts": clean(accounts), "mentions_otp": otp}


# ======================== TỔNG HỢP ========================

def build_details(db: Session, input_type: str, content: str) -> Dict[str, Any]:
    content = (content or "").strip()
    cache_key = f"{input_type}:{content.lower()}"
    if input_type in ("url", "domain"):
        cached = _cached(cache_key)
        if cached:
            # Danh sách đen / cộng đồng có thể thay đổi nên luôn tra lại từ CSDL
            host = cached["domain_info"].get("domain", "")
            cached["sources"][0] = check_pataware_blacklist(db, [host, content])
            cached["sources"][1] = check_community(db, [host, content])
            return cached

    result: Dict[str, Any] = {"input_type": input_type, "target": content, "checked_at": datetime.now().strftime("%H:%M %d/%m/%Y")}

    if input_type in ("url", "domain"):
        url = normalize_url(content)
        host = get_host(content)
        with ThreadPoolExecutor(max_workers=5) as ex:
            futures = [ex.submit(fn, url) for fn in (check_chongluadao, check_urlhaus, check_google_safe_browsing, check_virustotal)]
            f_info = ex.submit(domain_info, host)
            external = []
            for f in futures:
                try:
                    external.append(f.result(timeout=10))
                except Exception:
                    pass
            try:
                info = f_info.result(timeout=12)
            except Exception:
                info = {"domain": host}
        result["sources"] = [check_pataware_blacklist(db, [host, content]), check_community(db, [host, content])] + external
        result["domain_info"] = info
        result["screenshot_allowed"] = bool(host) and is_public_host(host)
        return _store(cache_key, result)

    if input_type == "phone":
        info = phone_info(content)
        values = list({content, info["normalized"]})
        bl = db.query(Blacklist).filter(Blacklist.value.in_(values)).first()
        result["sources"] = [check_pataware_blacklist(db, values), check_community(db, values)]
        result["phone_info"] = {**info, "blacklist_reason": bl.reason if bl else None, "report_count": bl.report_count if bl else 0}
        return result

    if input_type == "bank_account":
        acc = re.sub(r"\D", "", content)
        values = list({content, acc})
        bl = db.query(Blacklist).filter(Blacklist.value.in_(values)).first()
        result["sources"] = [check_pataware_blacklist(db, values), check_community(db, values)]
        result["bank_info"] = {
            "account": acc,
            "bank_name": bl.bank_name if bl else None,
            "owner_name": bl.owner_name if bl else None,
            "blacklist_reason": bl.reason if bl else None,
            "report_count": bl.report_count if bl else 0,
        }
        return result

    # Tin nhắn / ảnh: bóc tách các đối tượng cần kiểm tra thêm
    ents = extract_entities(content)
    bl_hits = []
    for v in ents["urls"] + ents["phones"] + ents["accounts"]:
        host = get_host(v) if v in ents["urls"] else v
        item = db.query(Blacklist).filter(Blacklist.value.in_([v, host])).first()
        if item:
            bl_hits.append(item.value)
    result["sources"] = [
        _src("Danh sách đen Pataware", MALICIOUS if bl_hits else NOT_FOUND,
             ("Khớp: " + ", ".join(bl_hits)) if bl_hits else "Không có đối tượng nào trong danh sách đen"),
    ]
    result["text_info"] = {**ents, "length": len(content)}
    return result
