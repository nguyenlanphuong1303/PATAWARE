
import os
import json
import re
import logging
from typing import Dict, Any
from concurrent.futures import ThreadPoolExecutor, TimeoutError as FutureTimeoutError

from app.core.config import settings

logger = logging.getLogger(__name__)

from app.services import gemini_client


class AiAnalysisService:
    """
    Phân tích ngữ cảnh và hành vi thao túng tâm lý bằng Gemini AI.
    Nếu Gemini không khả dụng, tự động chuyển sang Heuristic.
    """

    def __init__(self):
        # Dùng bộ gọi Gemini REST dùng chung (tự dò model còn hoạt động, không phụ thuộc SDK)
        self.client = gemini_client if gemini_client.is_configured() else None
        if not self.client:
            logger.warning("[AiService] Chưa cấu hình GEMINI_API_KEY. Dùng Heuristic.")

    def analyze_scam_context(
        self,
        content: str,
        input_type: str = "text"
    ) -> Dict[str, Any]:

        if not content or not content.strip():
            return {
                "score": 0,
                "tactics_detected": [],
                "verdict": "Nội dung trống, không đủ dữ liệu đánh giá.",
                "confidence": 0.0
            }

        if self.client:
            try:
                return self._analyze_with_gemini(content, input_type)
            except Exception as e:
                logger.warning(
                    f"[AiService] Gemini failed: {e}. "
                    "Switching to Heuristic."
                )

        return self._analyze_with_heuristic(content, input_type)

    def _call_gemini_raw(self, prompt: str) -> str:
        """Gọi Gemini, trả về chuỗi văn bản (yêu cầu định dạng JSON)."""
        text = gemini_client.generate(prompt, temperature=0.2, max_output_tokens=800, timeout=12, json_mode=True)
        if not text:
            raise RuntimeError(gemini_client.last_error or "Gemini không phản hồi")
        return text

    def _analyze_with_gemini(
        self,
        content: str,
        input_type: str,
        timeout_seconds: float = 15.0
    ) -> Dict[str, Any]:

        prompt = f"""
Bạn là chuyên gia an ninh mạng chuyên phân tích lừa đảo trực tuyến tại Việt Nam.

Hãy phân tích nội dung sau.
Loại dữ liệu: {input_type}

NỘI DUNG CẦN PHÂN TÍCH:
---
{content}
---

Đánh giá các khía cạnh:

1. Thao túng tâm lý:
- Tạo áp lực thời gian.
- Đe dọa công an, tòa án.
- Dụ dỗ hoa hồng cao.
- Yêu cầu cung cấp OTP, mật khẩu.
- Yêu cầu chuyển tiền hoặc đặt cọc.
- Mạo danh tổ chức, ngân hàng, cơ quan nhà nước.

2. Chấm điểm rủi ro từ 0 đến 100:
- 0: Chưa phát hiện dấu hiệu đáng ngờ.
- 1-39: Rủi ro thấp.
- 40-69: Rủi ro trung bình.
- 70-100: Rủi ro cao.

Không kết luận chắc chắn lừa đảo nếu nội dung chưa đủ bằng chứng.
Không tự suy diễn thông tin không xuất hiện trong nội dung.

Chỉ trả về DUY NHẤT một JSON hợp lệ theo cấu trúc:

{{
    "score": 0,
    "tactics_detected": [],
    "verdict": "Nhận xét bằng tiếng Việt",
    "confidence": 0.0
}}
"""

        executor = ThreadPoolExecutor(max_workers=1)

        try:
            future = executor.submit(
                self._call_gemini_raw,
                prompt
            )

            response = future.result(timeout=timeout_seconds)

        except FutureTimeoutError:
            logger.warning(
                f"[AiService] Gemini timeout after "
                f"{timeout_seconds} seconds."
            )
            raise TimeoutError("Gemini API call timed out")

        except Exception as e:
            logger.warning(
                f"[AiService] Gemini API error: {e}"
            )
            raise

        finally:
            executor.shutdown(
                wait=False,
                cancel_futures=True
            )

        text_resp = response or ""
        text_resp = text_resp.strip()

        json_match = re.search(
            r"\{.*\}",
            text_resp,
            re.DOTALL
        )

        if not json_match:
            raise ValueError(
                "Không tìm thấy JSON hợp lệ trong phản hồi Gemini."
            )

        parsed = json.loads(json_match.group(0))

        score = float(parsed.get("score", 0))
        confidence = float(parsed.get("confidence", 0.85))

        score = max(0, min(100, score))
        confidence = max(0.0, min(1.0, confidence))

        tactics = parsed.get("tactics_detected", [])

        if not isinstance(tactics, list):
            tactics = []

        return {
            "score": score,
            "tactics_detected": tactics,
            "verdict": str(
                parsed.get(
                    "verdict",
                    "Phân tích bởi Gemini AI"
                )
            ),
            "confidence": confidence
        }

    def _analyze_with_heuristic(
        self,
        content: str,
        input_type: str
    ) -> Dict[str, Any]:

        lowered = content.lower()
        score = 0
        tactics = []

        patterns = [
            (
                r'(công an|viện kiểm sát|tòa án|bộ công an|lệnh bắt|khởi tố|rửa tiền|ma túy)',
                35,
                "Mạo danh cơ quan tư pháp/công an đe dọa bắt giữ"
            ),
            (
                r'(cộng tác viên|nhiệm vụ|hoa hồng|shopee|lazada|tiki|nạp tiền|nhận thưởng|việc nhẹ lương cao)',
                30,
                "Bẫy tuyển cộng tác viên làm nhiệm vụ giật đơn hưởng hoa hồng"
            ),
            (
                r'(otp|mã xác thực|mật khẩu|pass|cung cấp mã|gửi mã|mã xác nhận)',
                40,
                "Yêu cầu cung cấp mã xác thực OTP / mật khẩu ngân hàng"
            ),
            (
                r'(khóa tài khoản|trong vòng \d+ giờ|ngay lập tức|hết hạn|khẩn cấp|nếu không sẽ bị)',
                25,
                "Tạo áp lực thời gian khẩn cấp, hù dọa khóa dịch vụ"
            ),
            (
                r'(đầu tư|lợi nhuận|bao lỗ|cam kết|lãi suất \d+%|sàn quốc tế|tiền ảo|forex)',
                30,
                "Kêu gọi đầu tư tài chính ảo cam kết lợi nhuận bất thường"
            ),
            (
                r'(vneid|định danh mức 2|kích hoạt lại|cập nhật thông tin cư trú)',
                25,
                "Mạo danh cán bộ hướng dẫn cập nhật thông tin VNeID"
            ),
            (
                r'(chuyển khoản gấp|mượn tiền|tài khoản bị lỗi|chuyển cọc)',
                20,
                "Mượn tiền khẩn cấp hoặc yêu cầu chuyển tiền đặt cọc"
            )
        ]

        for regex, weight, tactic in patterns:
            if re.search(regex, lowered):
                score += weight
                tactics.append(tactic)

        score = min(score, 100)

        if score >= 70:
            verdict = (
                "Nội dung mang dấu hiệu thao túng tâm lý "
                "lừa đảo cực kỳ rõ rệt."
            )
        elif score >= 40:
            verdict = (
                "Nội dung có chứa một số từ khóa đáng ngờ, "
                "người dùng cần đề cao cảnh giác."
            )
        else:
            verdict = (
                "Chưa phát hiện dấu hiệu thao túng tâm lý "
                "hoặc thủ đoạn lừa đảo phổ biến."
            )

        return {
            "score": score,
            "tactics_detected": tactics,
            "verdict": verdict,
            "confidence": 0.80
        }
