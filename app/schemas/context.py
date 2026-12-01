from typing import List, Optional, Dict, Any
from pydantic import BaseModel, Field


class HighlightItem(BaseModel):
    id: str = Field(..., description="Mã định danh trích dẫn, ví dụ C1, C2")
    quote: str = Field(..., description="Câu trích dẫn tìm thấy trong văn bản gốc")
    tactic: str = Field(..., description="Mã chiêu thức (T01-T14, X01)")
    tactic_name: str = Field(..., description="Tên chiêu thức tiếng Việt")
    group: str = Field(..., description="Nhóm: impersonation | emotional_pressure | lure | dangerous_action")
    why_trap: str = Field(..., description="Vì sao đây là cái bẫy tâm lý")
    real_behavior: str = Field(..., description="Hành vi thực tế của cơ quan, tổ chức thật")
    strength: str = Field(default="strong", description="Độ mạnh: strong | weak")
    start: Optional[int] = Field(default=None, description="Vị trí bắt đầu trong văn bản gốc")
    end: Optional[int] = Field(default=None, description="Vị trí kết thúc trong văn bản gốc")
    box_2d: Optional[List[int]] = Field(default=None, description="Tọa độ khung [ymin, xmin, ymax, xmax] nếu là ảnh")


class BillSignalItem(BaseModel):
    id: str = Field(..., description="Mã định danh dấu hiệu bill, ví dụ B1, B2")
    code: str = Field(..., description="Mã dấu hiệu (B01-B08)")
    name: str = Field(..., description="Tên dấu hiệu ngắn gọn")
    description: str = Field(..., description="Mô tả chi tiết dấu hiệu phát hiện")
    verified: bool = Field(default=False, description="Đã được máy chủ tự kiểm chứng")
    strength: str = Field(default="strong", description="Độ mạnh: strong | weak")
    box_2d: Optional[List[int]] = Field(default=None, description="Tọa độ khung nếu là ảnh bill")
    amount_number: Optional[str] = None
    amount_words: Optional[str] = None
    transaction_time: Optional[str] = None
    status_bar_time: Optional[str] = None
    status_text: Optional[str] = None
    recipient_account: Optional[str] = None


class EntityItem(BaseModel):
    id: str = Field(..., description="Mã định danh thực thể, ví dụ E1, E2")
    type: str = Field(..., description="Loại thực thể: url | phone | bank_account")
    value: str = Field(..., description="Giá trị thực thể bóc tách")
    risk_score: float = Field(..., description="Điểm rủi ro từ HybridRiskEngine (0-100)")
    risk_level: str = Field(..., description="SAFE | SUSPICIOUS | DANGEROUS")
    indicators: List[str] = Field(default_factory=list, description="Dấu hiệu cảnh báo từ hệ thống")


class ContextAnalyzeResponse(BaseModel):
    scan_id: str
    scenario: str = Field(..., description="Tên kịch bản nhận diện hoặc 'Chưa thấy dấu hiệu thao túng'")
    transcript: Optional[str] = None
    risk_score: float
    risk_level: str  # SAFE, SUSPICIOUS, DANGEROUS
    engine: str = "gemini"  # gemini | heuristic
    highlights: List[HighlightItem] = Field(default_factory=list)
    bill_signals: List[BillSignalItem] = Field(default_factory=list)
    entities: List[EntityItem] = Field(default_factory=list)
    advice: List[str] = Field(default_factory=list)
    limitations: List[str] = Field(default_factory=list)
    original_text: Optional[str] = None


class FeedbackRequest(BaseModel):
    scan_id: str
    id: str = Field(..., description="ID của trích dẫn C1, C2 hoặc dấu hiệu bill B1, B2 cần phản hồi")
    reason: Optional[str] = Field(default=None, description="Lý do hoặc ghi chú của người dùng")
