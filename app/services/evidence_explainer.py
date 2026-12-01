from typing import List, Dict, Any, Optional


class EvidenceExplainer:
    """
    Bộ diễn giải bằng chứng và trích dẫn an ninh (Evidence Explainer):
    Hỗ trợ AI Security Assistant và Giao diện trích dẫn:
    - [E1], [E2]... cho các thực thể URL / Số điện thoại / STK (Entity checks)
    - [C1], [C2]... cho các thủ đoạn ngữ cảnh & tâm lý (Context highlights)
    - [B1], [B2]... cho các dấu hiệu hóa đơn/biên lai giả mạo (Bill signals)
    """

    @staticmethod
    def build_context_citations(highlights: List[Dict[str, Any]]) -> str:
        """Tạo chuỗi trích dẫn [C1], [C2] từ danh sách highlights ngữ cảnh."""
        if not highlights:
            return ""

        lines = ["BẰNG CHỨNG THAO TÚNG TÂM LÝ ĐÃ PHÁT HIỆN:"]
        for idx, h in enumerate(highlights, 1):
            tactic = h.get("tactic", "T??")
            tname = h.get("tactic_name", "Dấu hiệu nghi ngờ")
            quote = h.get("quote", "").strip()
            why = h.get("why_trap", "").strip()
            strength = "Rõ ràng" if h.get("strength") == "strong" else "Đáng ngờ"

            lines.append(f"[{f'C{idx}'}] Chiêu {tactic} ({tname} - {strength}): \"{quote}\"")
            if why:
                lines.append(f"     => Lý giải bẫy: {why}")

        return "\n".join(lines)

    @staticmethod
    def build_bill_citations(bill_signals: List[Dict[str, Any]]) -> str:
        """Tạo chuỗi trích dẫn [B1], [B2] từ các dấu hiệu bill ngân hàng."""
        if not bill_signals:
            return ""

        lines = ["DẤU HIỆU BẤT THƯỜNG TRÊN BIÊN LAI / HÓA ĐƠN:"]
        for idx, b in enumerate(bill_signals, 1):
            code = b.get("code", "B??")
            name = b.get("name", "Bất thường")
            desc = b.get("description", "").strip()
            lines.append(f"[{f'B{idx}'}] Dấu hiệu {code} ({name}): {desc}")

        return "\n".join(lines)

    @staticmethod
    def build_entity_citations(entity_checks: List[Dict[str, Any]]) -> str:
        """Tạo chuỗi trích dẫn [E1], [E2] từ kiểm tra thực thể liên kết, SĐT, STK."""
        if not entity_checks:
            return ""

        lines = ["KIỂM TRA CÁC ĐỐI TƯỢNG (LINK / SĐT / STK) TRONG NỘI DUNG:"]
        for idx, e in enumerate(entity_checks, 1):
            val = e.get("target") or e.get("value", "")
            etype = e.get("input_type") or e.get("type", "")
            risk = e.get("risk_level", "SAFE")
            score = e.get("risk_score", 0)
            verdict = e.get("verdict_summary", "")

            lines.append(f"[{f'E{idx}'}] {etype.upper()}: {val} | Mức độ: {risk} ({score}/100đ)")
            if verdict:
                lines.append(f"     => Kết luận: {verdict}")

        return "\n".join(lines)

    @staticmethod
    def build_source_citations(source_results: List[Dict[str, Any]]) -> str:
        """Tạo chuỗi trích dẫn [S1], [S2] từ kết quả các nguồn đối soát đường link."""
        if not source_results:
            return ""
        labels = {"flagged": "CẢNH BÁO", "suspicious": "Nghi ngờ", "clean": "Không có cảnh báo"}
        lines = ["KẾT QUẢ ĐỐI SOÁT CÁC NGUỒN TÌNH BÁO:"]
        for idx, s in enumerate(source_results, 1):
            detail = (s.get("detail") or "").strip()
            lines.append(f"[S{idx}] {s.get('name', '')}: {labels.get(s.get('status'), s.get('status'))}" + (f" ({detail})" if detail else ""))
        return "\n".join(lines)

    @staticmethod
    def build_chat_prompt_context(ctx: Dict[str, Any]) -> str:
        """
        Ghép ngữ cảnh một lượt kiểm tra (tin nhắn/ảnh hoặc đường link) thành đoạn văn bản cho AI Security Assistant.
        AI chỉ được kết luận dựa trên các bằng chứng có mã [C], [B], [E], [S] trong đoạn này.
        """
        if not ctx:
            return ""
        parts = ["NGỮ CẢNH KẾT QUẢ KIỂM TRA MÀ NGƯỜI DÙNG ĐANG HỎI:"]
        if ctx.get("target"):
            parts.append(f"Đối tượng kiểm tra ({ctx.get('input_type', '')}): {ctx['target']}")
        if ctx.get("scenario"):
            parts.append(f"Kịch bản nhận diện: {ctx['scenario']}")
        if ctx.get("risk_level") is not None:
            parts.append(f"Mức độ rủi ro: {ctx.get('risk_level')} ({ctx.get('risk_score', 0)}/100)")
        if ctx.get("verdict_summary"):
            parts.append(f"Kết luận của hệ thống: {ctx['verdict_summary']}")
        for block in (
            EvidenceExplainer.build_source_citations(ctx.get("source_results") or []),
            EvidenceExplainer.build_context_citations(ctx.get("highlights") or []),
            EvidenceExplainer.build_bill_citations(ctx.get("bill_signals") or []),
            EvidenceExplainer.build_entity_citations(ctx.get("entities") or ctx.get("entity_checks") or []),
        ):
            if block:
                parts.append(block)
        indicators = ctx.get("indicators") or []
        if indicators:
            parts.append("DẤU HIỆU KỸ THUẬT:\n" + "\n".join(f"- {i}" for i in indicators[:12]))
        advice = ctx.get("advice") or []
        if advice:
            parts.append("KHUYẾN CÁO ĐÃ ĐƯA RA:\n" + "\n".join(f"- {a}" for a in advice[:8]))
        parts.append("Chỉ giải thích dựa trên các bằng chứng trên, trích dẫn mã [S1], [C1]... khi nhắc tới. "
                     "Không suy đoán thêm. Nguồn không có trong danh sách nghĩa là chưa tra được, không phải dấu hiệu nguy hiểm.")
        return "\n".join(parts)
