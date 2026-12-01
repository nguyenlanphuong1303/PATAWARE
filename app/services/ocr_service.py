import os
import re
from typing import Optional, Dict, Any
from PIL import Image
import io

try:
    import pytesseract
except ImportError:
    pytesseract = None

from app.services import gemini_client

from app.core.config import settings


def configure_tesseract() -> bool:
    """Tìm tesseract.exe: ưu tiên TESSERACT_CMD trong .env, sau đó PATH, rồi các thư mục cài đặt mặc định trên Windows."""
    if not pytesseract:
        return False
    import shutil
    candidates = [
        settings.TESSERACT_CMD,
        shutil.which("tesseract"),
        r"C:\Program Files\Tesseract-OCR\tesseract.exe",
        r"C:\Program Files (x86)\Tesseract-OCR\tesseract.exe",
        os.path.expandvars(r"%LOCALAPPDATA%\Programs\Tesseract-OCR\tesseract.exe"),
    ]
    for c in candidates:
        if c and os.path.isfile(c):
            pytesseract.pytesseract.tesseract_cmd = c
            return True
    return False


TESSERACT_AVAILABLE = configure_tesseract()

# Thư mục ngôn ngữ OCR đi kèm dự án (có tiếng Việt vie.traineddata); dùng khi bản cài Tesseract chỉ có tiếng Anh
_PROJECT_TESSDATA = os.path.join(os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__)))), "tessdata")
if os.path.isfile(os.path.join(_PROJECT_TESSDATA, "vie.traineddata")):
    # Dùng biến môi trường thay vì --tessdata-dir vì đường dẫn có dấu cách bị pytesseract xử lý sai trên Windows
    os.environ["TESSDATA_PREFIX"] = _PROJECT_TESSDATA
TESSDATA_CONFIG = ""


class OcrService:
    """
    Dịch vụ bóc tách ký tự quang học từ hình ảnh (OCR Image Extractor):
    Bóc tách nội dung văn bản từ ảnh chụp màn hình tin nhắn đáng ngờ, SMS lừa đảo hoặc biên lai chuyển khoản ngân hàng.
    Hỗ trợ làm sạch nhiễu thông số camera, timestamp, ngày giờ hệ thống trước khi chấm điểm rủi ro.
    """

    def __init__(self):
        # Thiết lập đường dẫn thực thi tesseract nếu người dùng cấu hình trong .env
        if pytesseract:
            configure_tesseract()

    @staticmethod
    def clean_ocr_text(raw_text: str) -> str:
        """
        Lọc bỏ các thông số rác, ngày giờ hệ thống, định dạng camera giám sát / giao thông:
        Loại bỏ các dòng chỉ chứa timestamp, tên thiết bị (CAM, CCTV, HIKVISION), độ phân giải,
        giúp bộ máy chấm điểm rủi ro chỉ tập trung vào nội dung tin nhắn, tài khoản hoặc liên kết thực sự.
        """
        if not raw_text or not raw_text.strip():
            return ""

        # Mẫu nhận diện các dòng chứa thông số camera hoặc ngày giờ thuần túy
        camera_meta_patterns = [
            r'^\s*(?:CAM|CH|CAMERA|CHANNEL|IPC|IPCAM|DEVICE)[-_\s]?\d+.*$',
            r'^\s*(?:HIKVISION|DAHUA|KBVISION|EZVIZ|IMOU|YOOSEE|PANASONIC|BOSCH|SONY|AXIS).{0,30}$',
            r'^\s*(?:NVR|DVR|CCTV|FPS|1080P|720P|4K|HD|FULL\s*HD|H\.26[45]|HEVC).{0,20}$',
            r'^\s*(?:REC|PLAY|LIVE|SPEED|TOC\s*DO|KM/H|LAN\s*DUONG|KM\s*\d+).{0,20}$',
            r'^\s*(?:\d{4}[-/.]\d{1,2}[-/.]\d{1,2}|\d{1,2}[-/.]\d{1,2}[-/.]\d{2,4})\s*(?:[T\s]\s*\d{1,2}:\d{2}(?::\d{2})?(?:\s*(?:AM|PM|SA|CH))?)?\s*$',
            r'^\s*\d{1,2}:\d{2}(?::\d{2})?(?:\s*(?:AM|PM|SA|CH))?\s*$',
            r'^[^a-zA-Z0-9\u00C0-\u1EF9]{1,4}$'  # Dòng chỉ chứa vài ký tự đặc biệt rác
        ]

        cleaned_lines = []
        for line in raw_text.splitlines():
            line_str = line.strip()
            if not line_str:
                continue

            # Kiểm tra xem dòng có khớp hoàn toàn với mẫu rác camera/ngày giờ không
            is_garbage = False
            for pat in camera_meta_patterns:
                if re.match(pat, line_str, re.IGNORECASE):
                    is_garbage = True
                    break

            if not is_garbage:
                # Xóa bớt timestamp ở đầu hoặc cuối dòng nếu có
                inline_cleaned = re.sub(
                    r'(?:\d{4}[-/.]\d{1,2}[-/.]\d{1,2}|\d{1,2}[-/.]\d{1,2}[-/.]\d{2,4})\s*(?:[T\s]\s*\d{1,2}:\d{2}(?::\d{2})?(?:\s*(?:AM|PM|SA|CH))?)?',
                    '',
                    line_str,
                    flags=re.IGNORECASE
                ).strip()

                # Xóa tiếp tag camera inline nếu còn sót
                inline_cleaned = re.sub(r'\b(?:CAM|CH|CHANNEL|CAMERA)[-_\s]?\d+\b', '', inline_cleaned, flags=re.IGNORECASE).strip()

                # Chỉ giữ lại nếu dòng còn ít nhất 2 ký tự chữ/số có nghĩa
                alpha_num_count = len(re.sub(r'[^a-zA-Z0-9\u00C0-\u1EF9]', '', inline_cleaned))
                if alpha_num_count >= 2:
                    cleaned_lines.append(inline_cleaned)

        return "\n".join(cleaned_lines).strip()

    @staticmethod
    def extract_text_from_bytes(image_bytes: bytes) -> Dict[str, Any]:
        """
        Bóc tách văn bản từ mảng byte của tệp hình ảnh:
        Ưu tiên Tesseract OCR cục bộ; nếu Tesseract chưa cài đặt thì tự động dự phòng
        sang Google Gemini Multimodal Vision API để trích xuất văn bản tiếng Việt chính xác.
        """
        raw_text = ""
        source_engine = "none"

        # 1. Thử bóc tách với Tesseract OCR nếu có cấu hình
        if pytesseract:
            try:
                image = Image.open(io.BytesIO(image_bytes))
                if image.mode in ("RGBA", "P"):
                    image = image.convert("RGB")

                try:
                    raw_text = pytesseract.image_to_string(image, lang="vie+eng", config=TESSDATA_CONFIG)
                except Exception:
                    raw_text = pytesseract.image_to_string(image)

                if raw_text and raw_text.strip():
                    source_engine = "tesseract"
            except Exception:
                raw_text = ""

        # 2. Dự phòng bằng Gemini Vision nếu Tesseract chưa cài hoặc không đọc được chữ
        if (not raw_text or not raw_text.strip()) and gemini_client.is_configured():
            try:
                image = Image.open(io.BytesIO(image_bytes))
                if image.mode in ("RGBA", "P", "LA"):
                    image = image.convert("RGB")
                # Nén ảnh lớn để gửi API nhanh hơn
                if image.width > 1600 or image.height > 1600:
                    image.thumbnail((1600, 1600))
                buf = io.BytesIO()
                image.save(buf, format="JPEG", quality=85)
                res_text = gemini_client.generate(
                    "Hãy chép lại CHÍNH XÁC toàn bộ chữ (tiếng Việt), số điện thoại, số tài khoản, đường link xuất hiện "
                    "trong ảnh, giữ nguyên xuống dòng. Không giải thích, không thêm nội dung. Nếu ảnh không có chữ thì trả về chuỗi rỗng.",
                    image_bytes=buf.getvalue(),
                    image_mime="image/jpeg",
                    temperature=0.0,
                    max_output_tokens=2048,
                    timeout=30,
                )
                if res_text:
                    raw_text = res_text
                    source_engine = "gemini_vision"
            except Exception:
                pass

        if not raw_text or not raw_text.strip():
            return {
                "success": False,
                "text": "",
                "raw_text": "",
                "error": "Không bóc tách được văn bản từ hình ảnh."
            }

        cleaned = OcrService.clean_ocr_text(raw_text)

        return {
            "success": True,
            "text": cleaned if cleaned else raw_text.strip(),
            "raw_text": raw_text.strip(),
            "cleaned_text": cleaned,
            "source": source_engine,
            "length": len(cleaned if cleaned else raw_text.strip()),
            "error": None
        }
