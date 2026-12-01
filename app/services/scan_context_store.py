import time
import uuid
from typing import Dict, Any, Optional
import threading

class ScanContextStore:
    """
    Kho lưu trữ ngữ cảnh phân tích rủi ro (Scan Context Store).
    Lưu trữ kết quả phân tích (ĐÃ ĐƯỢC ẨN DANH / CHE MỜ THÔNG TIN NHẠY CẢM)
    theo scan_id để phục vụ:
    - AI Security Assistant trò chuyện và trích dẫn [C1], [C2]...
    - Tố cáo cộng đồng và phản hồi kết quả sai
    Tuyệt đối KHÔNG lưu trữ hình ảnh gốc hoặc PII chưa che mờ.
    """
    def __init__(self, ttl_seconds: int = 86400, max_items: int = 1000):
        self._store: Dict[str, Dict[str, Any]] = {}
        self._lock = threading.Lock()
        self.ttl_seconds = ttl_seconds
        self.max_items = max_items

    def save(self, scan_id: str, data: Dict[str, Any]) -> str:
        with self._lock:
            # Dọn dẹp các mục cũ nếu vượt quá kích thước
            if len(self._store) >= self.max_items:
                now = time.time()
                expired = [k for k, v in self._store.items() if now - v.get("_saved_at", 0) > self.ttl_seconds]
                for k in expired:
                    del self._store[k]
                if len(self._store) >= self.max_items:
                    oldest = sorted(self._store.keys(), key=lambda k: self._store[k].get("_saved_at", 0))[:200]
                    for k in oldest:
                        del self._store[k]

            payload = dict(data)
            payload["_saved_at"] = time.time()
            self._store[scan_id] = payload
            return scan_id

    def get(self, scan_id: str) -> Optional[Dict[str, Any]]:
        with self._lock:
            item = self._store.get(scan_id)
            if not item:
                return None
            if time.time() - item.get("_saved_at", 0) > self.ttl_seconds:
                del self._store[scan_id]
                return None
            res = dict(item)
            res.pop("_saved_at", None)
            return res

# Singleton instance
scan_context_store = ScanContextStore()
