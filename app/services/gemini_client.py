"""
Bộ gọi Google Gemini dùng chung cho toàn hệ thống (Chatbot, phân tích ngữ cảnh AI, OCR Vision).

- Gọi trực tiếp REST API bằng httpx => không phụ thuộc phiên bản SDK google-generativeai / google-genai.
- Tự động dò model "flash" còn hoạt động qua API ListModels (Google thường xuyên ngừng các model cũ),
  có thể ép model cụ thể bằng biến môi trường GEMINI_MODEL trong file .env.
- Ghi log mã lỗi HTTP rõ ràng (không bao giờ in API key) để dễ chẩn đoán.
"""
import base64
import logging
import os
import re
import threading
from typing import List, Optional

import httpx
from dotenv import dotenv_values

from app.core.config import settings

logger = logging.getLogger("pataware.gemini")

API_BASE = "https://generativelanguage.googleapis.com/v1beta"

_model_cache: Optional[List[str]] = None
_cache_lock = threading.Lock()
last_error: Optional[str] = None


def get_api_key() -> str:
    key = (settings.GEMINI_API_KEY or os.getenv("GEMINI_API_KEY") or "").strip()
    if not key:
        key = (dotenv_values(".env").get("GEMINI_API_KEY") or "").strip()
    if key.startswith("your_") or key.lower() in ("none", "changeme"):
        return ""
    return key


def is_configured() -> bool:
    return bool(get_api_key())


def _set_error(msg: str) -> None:
    global last_error
    last_error = msg
    print(f"[Gemini] {msg}")


def _list_models(api_key: str) -> List[str]:
    """Lấy danh sách model hỗ trợ generateContent, sắp xếp theo mức ưu tiên."""
    try:
        with httpx.Client(timeout=10) as client:
            res = client.get(f"{API_BASE}/models", params={"key": api_key, "pageSize": 200})
        if res.status_code != 200:
            _set_error(f"ListModels lỗi HTTP {res.status_code}: {_error_message(res)}")
            return []
        models = []
        for m in res.json().get("models", []):
            name = m.get("name", "")
            if "generateContent" not in m.get("supportedGenerationMethods", []):
                continue
            short = name.replace("models/", "")
            # Bỏ các model chuyên dụng không phù hợp sinh văn bản thường
            if any(x in short for x in ("embedding", "tts", "image", "audio", "live", "thinking", "exp")):
                continue
            models.append(short)

        # Chỉ giữ các model văn bản phổ thông dạng gemini-X.Y-flash / flash-lite / *-latest (bản ổn định).
        pattern = re.compile(r"^gemini-(?:[\d.]+-)?flash(?:-lite)?(?:-latest)?$")
        stable = [m for m in models if pattern.match(m)]

        def version_key(n: str):
            nums = re.findall(r"\d+", n)
            return [-int(x) for x in nums] if nums else [-999]  # "*-latest" lên đầu

        flash = sorted([m for m in stable if "lite" not in m], key=version_key)
        lite = sorted([m for m in stable if "lite" in m], key=version_key)
        # Xen kẽ flash và flash-lite: hai nhóm có hạn mức (quota) riêng nên tăng khả năng thành công
        ordered = []
        for i in range(max(len(flash), len(lite))):
            if i < len(flash):
                ordered.append(flash[i])
            if i < len(lite):
                ordered.append(lite[i])
        return ordered
    except httpx.HTTPError as e:
        _set_error(f"Không kết nối được Gemini (ListModels): {type(e).__name__}")
        return []


def _candidate_models(api_key: str) -> List[str]:
    global _model_cache
    forced = (os.getenv("GEMINI_MODEL") or dotenv_values(".env").get("GEMINI_MODEL") or "").strip()
    with _cache_lock:
        if _model_cache is None:
            detected = _list_models(api_key)
            if detected:
                _model_cache = detected[:6]
                print(f"[Gemini] Model khả dụng: {', '.join(_model_cache)}")
            else:
                return [forced] if forced else ["gemini-2.5-flash", "gemini-flash-latest"]
        models = list(_model_cache)
    if forced:
        models = [forced] + [m for m in models if m != forced]
    return models


def _error_message(res: httpx.Response) -> str:
    try:
        return res.json().get("error", {}).get("message", "")[:200]
    except Exception:
        return res.text[:200]


def generate(
    prompt: str,
    system_instruction: Optional[str] = None,
    image_bytes: Optional[bytes] = None,
    image_mime: str = "image/jpeg",
    temperature: float = 0.7,
    max_output_tokens: int = 1024,
    timeout: float = 25.0,
    json_mode: bool = False,
) -> Optional[str]:
    """Sinh nội dung từ Gemini. Trả về chuỗi văn bản hoặc None nếu thất bại."""
    global _model_cache
    api_key = get_api_key()
    if not api_key:
        _set_error("Chưa cấu hình GEMINI_API_KEY trong file .env")
        return None

    parts = [{"text": prompt}]
    if image_bytes:
        parts.append({"inline_data": {"mime_type": image_mime, "data": base64.b64encode(image_bytes).decode()}})

    payload = {
        "contents": [{"role": "user", "parts": parts}],
        "generationConfig": {"temperature": temperature, "maxOutputTokens": max_output_tokens},
    }
    if json_mode:
        payload["generationConfig"]["responseMimeType"] = "application/json"
    if system_instruction:
        payload["system_instruction"] = {"parts": [{"text": system_instruction}]}

    for model in _candidate_models(api_key):
        url = f"{API_BASE}/models/{model}:generateContent"
        try:
            with httpx.Client(timeout=httpx.Timeout(timeout, connect=5.0)) as client:
                res = client.post(url, params={"key": api_key}, json=payload)
        except httpx.TimeoutException:
            _set_error(f"Model {model} phản hồi quá {timeout}s")
            continue
        except httpx.HTTPError as e:
            _set_error(f"Lỗi mạng khi gọi {model}: {type(e).__name__}")
            return None

        if res.status_code == 200:
            data = res.json()
            for cand in data.get("candidates", []):
                texts = [p.get("text", "") for p in cand.get("content", {}).get("parts", []) if "text" in p]
                text = "".join(texts).strip()
                if text:
                    return text
            _set_error(f"Model {model} trả về rỗng (finishReason={data.get('candidates', [{}])[0].get('finishReason') if data.get('candidates') else 'blocked'})")
            continue

        msg = _error_message(res)
        _set_error(f"Model {model} lỗi HTTP {res.status_code}: {msg}")
        if res.status_code in (400, 401, 403) and ("API key" in msg or "API_KEY" in msg or res.status_code in (401, 403)):
            return None  # Key sai/bị khóa: thử model khác cũng vô ích
        if res.status_code == 404:
            with _cache_lock:
                if _model_cache and model in _model_cache:
                    _model_cache.remove(model)
    return None
