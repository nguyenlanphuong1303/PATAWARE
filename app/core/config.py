import os
from typing import List, Union
from pydantic_settings import BaseSettings


class Settings(BaseSettings):
    """Cấu hình toàn bộ ứng dụng thông qua biến môi trường (.env)."""
    APP_NAME: str = "Pataware Anti-Scam Platform"
    APP_ENV: str = "development"
    DEBUG: bool = True
    PORT: int = 8000
    HOST: str = "0.0.0.0"

    # Cấu hình bảo mật và JWT
    # Không có giá trị mặc định công khai: để trống thì dev tự sinh khóa ngẫu nhiên, production từ chối khởi động
    SECRET_KEY: str = ""
    ALGORITHM: str = "HS256"
    ACCESS_TOKEN_EXPIRE_MINUTES: int = 1440  # Thời hạn token: 24 giờ

    # Cấu hình chuỗi kết nối cơ sở dữ liệu (PostgreSQL/MySQL cho production, SQLite cho dev)
    DATABASE_URL: str = "sqlite:///./pataware.db"
    DB_POOL_SIZE: int = 10
    DB_MAX_OVERFLOW: int = 20
    DB_POOL_RECYCLE: int = 3600
    DB_POOL_TIMEOUT: int = 30

    # Cấu hình API Trí tuệ nhân tạo (Google Gemini) và công cụ OCR (Tesseract)
    GEMINI_API_KEY: str = ""
    TESSERACT_CMD: str = ""

    # Cấu hình các cổng dữ liệu tình báo mã độc & mối đe dọa quốc tế (Threat Intelligence APIs)
    GOOGLE_SAFE_BROWSING_API_KEY: str = ""
    VIRUSTOTAL_API_KEY: str = ""
    ENABLE_URLHAUS_CHECK: bool = True
    ENABLE_CHONGLUADAO_CHECK: bool = True
    URLHAUS_AUTH_KEY: str = ""

    # Nguồn đối soát bổ sung cho trang kết quả kiểm tra link (thiếu key thì nguồn đó tự ẩn)
    IPQS_API_KEY: str = ""
    APIVOID_API_KEY: str = ""
    PHISHTANK_APP_KEY: str = ""

    # Trang kết quả link: chụp ảnh trang web trên máy chủ & tra vị trí IP
    ENABLE_SCREENSHOT: bool = True

    # Tài khoản quản trị: nếu đặt ADMIN_PASSWORD, lúc khởi động hệ thống đảm bảo tài khoản này
    # tồn tại với quyền admin và đúng mật khẩu (thay cho mật khẩu mặc định admin123)
    ADMIN_USERNAME: str = "admin"
    ADMIN_PASSWORD: str = ""
    IPINFO_TOKEN: str = ""

    # Cấu hình nguồn gốc được phép gọi API (CORS)
    BACKEND_CORS_ORIGINS: List[str] = ["*"]

    class Config:
        env_file = ".env"
        extra = "allow"
        case_sensitive = True


    @property
    def is_production(self) -> bool:
        return (self.APP_ENV or "").strip().lower() in ("production", "prod")


# Các giá trị từng được công bố trong mã nguồn / .env.example: coi như không có khóa
_KHOA_KHONG_AN_TOAN = {
    "",
    "pataware-super-secret-key-change-in-production-2025",
    "change-me",
    "changeme",
}


def _kiem_tra_secret_key(s: Settings) -> None:
    key = (s.SECRET_KEY or "").strip()
    yeu = key.lower() in _KHOA_KHONG_AN_TOAN or len(key) < 32
    if not yeu:
        return
    if s.is_production:
        raise RuntimeError(
            "SECRET_KEY chưa đặt hoặc quá yếu (cần >= 32 ký tự, không dùng giá trị mẫu). "
            "Tạo khóa bằng: python -c \"import secrets; print(secrets.token_urlsafe(48))\" rồi đặt vào .env"
        )
    import secrets
    s.SECRET_KEY = secrets.token_urlsafe(48)
    print("[!] SECRET_KEY is missing/weak: using a temporary random key (login tokens are invalidated on restart).")


settings = Settings()
_kiem_tra_secret_key(settings)
