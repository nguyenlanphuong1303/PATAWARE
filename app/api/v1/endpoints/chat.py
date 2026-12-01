import os
import re
from typing import List, Optional
from dotenv import dotenv_values
from fastapi import APIRouter
from pydantic import BaseModel
from app.core.config import settings

from app.services import gemini_client
from app.services.scan_context_store import scan_context_store
from app.services.evidence_explainer import EvidenceExplainer

router = APIRouter()


class ChatRequest(BaseModel):
    message: str
    scan_id: Optional[str] = None
    history: Optional[List[dict]] = None  # [{"role": "user"|"ai", "text": "..."}]


class ChatResponse(BaseModel):
    reply: str


def get_active_gemini_key() -> str:
    """Lấy API Key từ file .env hoặc biến môi trường thời gian thực."""
    key = (settings.GEMINI_API_KEY or "").strip()
    if not key:
        env_dict = dotenv_values(".env")
        key = (env_dict.get("GEMINI_API_KEY") or os.getenv("GEMINI_API_KEY") or "").strip()
    return key


# Danh sách kiến thức mẫu để định hướng nội dung cho Gemini (Giúp AI hiểu sâu hơn về nghiệp vụ Pataware)
PATAWARE_GUIDELINES = """
Thông tin nền tảng PATAWARE (Anti-Scam AI & Network Defense):
- Sứ mệnh: Hỗ trợ cộng đồng phát hiện, ngăn chặn và phòng chống lừa đảo trực tuyến tại Việt Nam.
- Các kịch bản lừa đảo phổ biến cần cảnh giác:
  1. Lừa chuyển tiền: Hướng dẫn gọi ngay hotline ngân hàng khóa thẻ/tài khoản, chụp biên lai, báo công an phường hoặc Cục A05, tuyệt đối không tin dịch vụ 'lấy lại tiền bị lừa'.
  2. Mạo danh Công an, Viện kiểm sát, Tòa án đe dọa lệnh bắt/rửa tiền: Khẳng định 100% cơ quan nhà nước không làm việc qua điện thoại/Zalo, yêu cầu cúp máy ngay.
  3. Bẫy cộng tác viên (CTV) Shopee/Lazada/Tiki giật đơn ảo hưởng hoa hồng: Cảnh báo chiêu trò nạp tiền ban đầu trả hoa hồng nhỏ rồi lừa số tiền lớn.
  4. Deepfake gọi video giả mạo người thân mượn tiền: Hướng dẫn gọi điện xác nhận qua sóng SIM thông thường.
  5. Link/Website giả mạo: Hướng dẫn sử dụng tính năng 'Kiểm Tra Toàn Diện Ngay' trên Pataware để quét WHOIS và tuổi tên miền.
"""


def call_gemini_smart(prompt: str, api_key: str = "", history: Optional[List[dict]] = None, scan_context_text: str = "") -> Optional[str]:
    """
    Gọi Google Gemini qua bộ gọi dùng chung (tự dò model còn hoạt động, tự chuyển model dự phòng khi quá tải).
    """
    system_instruction = (
        "Bạn là Trợ lý Trí tuệ Nhân tạo PATAWARE (Anti-Scam AI & Network Defense) - chuyên gia an ninh mạng thông minh. "
        "Hãy tư vấn bằng tiếng Việt, trực tiếp, ngắn gọn, vào thẳng trọng tâm vấn đề. "
        "Tuyệt đối KHÔNG lặp lại câu hỏi của người dùng, KHÔNG đưa ra văn mẫu lan man ngoài lề. "
        "Nền tảng PATAWARE có lưu lịch sử trò chuyện và lịch sử quét rủi ro trên trình duyệt của người dùng.\n"
        f"{PATAWARE_GUIDELINES}"
    )
    if scan_context_text:
        system_instruction += f"\n\nBỐI CẢNH QUÉT VỪA THỰC HIỆN CỦA NGƯỜI DÙNG:\n{scan_context_text}\nHãy ưu tiên trả lời và giải thích chi tiết dựa trên các trích dẫn [C1], [C2], [B1]... này khi người dùng thắc mắc."

    # Ghép tối đa 6 lượt hội thoại gần nhất để AI hiểu ngữ cảnh
    context = ""
    for turn in (history or [])[-6:]:
        role = "Người dùng" if turn.get("role") == "user" else "Trợ lý"
        text = str(turn.get("text", ""))[:600]
        if text:
            context += f"{role}: {text}\n"
    full_prompt = f"Ngữ cảnh hội thoại trước đó:\n{context}\nCâu hỏi mới: {prompt}" if context else prompt
    return gemini_client.generate(full_prompt, system_instruction=system_instruction, max_output_tokens=1000, timeout=25)


@router.post("", response_model=ChatResponse)
@router.post("/", response_model=ChatResponse)
def handle_chat(req: ChatRequest):
    """
    Điểm cuối tiếp nhận tin nhắn trò chuyện với Trợ lý AI PATAWARE.
    Luôn ưu tiên sử dụng Gemini AI để sinh câu trả lời thông minh, linh hoạt như ChatGPT.
    """
    user_msg = (req.message or "").strip()
    if not user_msg:
        return ChatResponse(reply="👋 Chào bạn! Tôi là Trợ lý AI PATAWARE. Bạn cần tư vấn về vấn đề an toàn mạng hay kiểm tra rủi ro nào hôm nay?")

    print(f"[*] Nhận câu hỏi từ người dùng: '{user_msg}'")

    scan_ctx_text = ""
    if req.scan_id:
        stored_ctx = scan_context_store.get(req.scan_id)
        if stored_ctx:
            scan_ctx_text = EvidenceExplainer.build_chat_prompt_context(stored_ctx)

    api_key = get_active_gemini_key()

    # 1. ƯU TIÊN SỐ 1: Luôn gọi Gemini AI để có câu trả lời linh hoạt, thông minh như ChatGPT
    if api_key:
        ai_reply = call_gemini_smart(user_msg, api_key, req.history, scan_context_text=scan_ctx_text)
        if ai_reply:
            print("[+] Đã trả lời thông minh qua Gemini API thành công!")
            return ChatResponse(reply=ai_reply)

    # 2. PHÒNG HỜ (FALLBACK): Chỉ dùng khi mất API key hoặc lỗi mạng không gọi được Google Gemini
    print("[!] Không gọi được Gemini API, chuyển sang cơ chế dự phòng khẩn cấp.")
    
    # Bạn có thể giữ lại một vài phản hồi cơ bản nhất cho trường hợp ngoại lệ mất mạng
    lowered = user_msg.lower()
    if any(k in lowered for k in ["lịch sử", "lưu tin nhắn", "lưu cuộc trò chuyện"]):
        return ChatResponse(
            reply="Cuộc trò chuyện này và lịch sử tìm kiếm đã được lưu trữ tự động trên trình duyệt của bạn. Bạn có thể xem lại hoặc bấm biểu tượng thùng rác để xóa khi muốn."
        )

    if any(k in lowered for k in ["bị lừa", "chuyển tiền", "mất tiền"]):
        return ChatResponse(
            reply="🚨 Hãy gọi ngay hotline ngân hàng để khóa tài khoản, lưu lại biên lai và đến cơ quan công an trình báo ngay lập tức!"
        )

    return ChatResponse(
        reply="Hiện tại hệ thống AI đang bận. Bạn hãy nhập thông tin cụ thể (SĐT, STK, Link) vào ô tìm kiếm để kiểm tra an toàn nhé!"
    )