from typing import List, Optional
from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy.orm import Session

from app.core.database import get_db
from app.models.quiz import QuizQuestion, QuizOption, UserQuizResult
from app.models.user import User
from app.api.v1.endpoints.auth import get_optional_user, get_current_user
from app.schemas.quiz import (
    QuizQuestionResponse,
    QuizSubmitRequest,
    QuizSubmitResponse,
    QuizResultDetail
)

router = APIRouter()

# Bộ câu hỏi tình huống mô phỏng thực tế rèn luyện kỹ năng phòng ngừa lừa đảo trực tuyến
SEED_QUESTIONS = [
    {
        "category": "banking",
        "scenario_title": "Tin nhắn mạo danh ngân hàng khóa thẻ",
        "scenario_description": "Bạn nhận được tin nhắn SMS Brandname từ ngân hàng với nội dung: 'Tài khoản của quý khách bị khóa do giao dịch bất thường. Nhấp vào http://vietc0mbank-portal.xyz/login để xác thực mã OTP trong vòng 2 giờ.' Bạn nên làm gì?",
        "explanation": "Tên miền 'vietc0mbank-portal.xyz' là tên miền mạo danh (Typosquatting thay chữ 'o' bằng số '0' và đuôi '.xyz'). Ngân hàng không bao giờ gửi link yêu cầu nhập mã OTP.",
        "difficulty": "medium",
        "options": [
            ("Lập tức nhấp vào link để đăng nhập và hủy giao dịch lạ", False),
            ("Nhập mã OTP nhưng không nhập mật khẩu tài khoản", False),
            ("Tuyệt đối không nhấp link, xóa tin nhắn và gọi ngay tổng đài chính thức của ngân hàng để tra cứu", True),
            ("Chuyển toàn bộ tiền sang tài khoản người thân qua link đó", False)
        ]
    },
    {
        "category": "job_scam",
        "scenario_title": "Tuyển dụng cộng tác viên giật đơn Shopee",
        "scenario_description": "Một tài khoản Zalo lạ nhắn tin mời bạn làm cộng tác viên xử lý đơn hàng trên sàn thương mại điện tử với mức hoa hồng 15-20%/đơn, yêu cầu bạn nạp trước 500.000 VNĐ tiền cọc vào tài khoản cá nhân. Đây là hình thức gì?",
        "explanation": "Đây là chiêu trò bẫy cộng tác viên nhiệm vụ điển hình. Sau các đơn nhỏ được hoàn tiền thật, kẻ gian sẽ yêu cầu nạp số tiền lớn hàng chục triệu rồi khóa liên lạc chiếm đoạt.",
        "difficulty": "easy",
        "options": [
            ("Lừa đảo chiếm đoạt tài sản bằng thủ đoạn làm nhiệm vụ hoa hồng ảo", True),
            ("Công việc bán thời gian kiếm thêm thu nhập uy tín", False),
            ("Chương trình kích cầu người dùng chính thức của sàn thương mại điện tử", False),
            ("Cơ hội đầu tư rủi ro thấp", False)
        ]
    },
    {
        "category": "impersonation",
        "scenario_title": "Cuộc gọi video Deepfake mượn tiền",
        "scenario_description": "Bạn thân của bạn gọi video qua Facebook Messenger mượn gấp 10 triệu đồng để cấp cứu. Hình ảnh khuôn mặt giật cục, âm thanh hơi méo và tắt máy sau 5 giây vì 'mạng yếu', sau đó gửi số tài khoản tên người khác. Bạn nên làm gì?",
        "explanation": "Kẻ gian thường chiếm quyền điều khiển tài khoản và sử dụng AI Deepfake tạo video ngắn giả mạo người thân rồi đưa STK người lạ. Luôn gọi điện trực tiếp bằng số di động thông thường để xác minh trước khi chuyển tiền.",
        "difficulty": "hard",
        "options": [
            ("Chuyển khoản ngay vì đã thấy mặt bạn thân trên màn hình", False),
            ("Gọi điện thoại trực tiếp qua số di động cá nhân của bạn để kiểm tra danh tính", True),
            ("Chuyển trước 5 triệu để đỡ áp lực", False),
            ("Gửi thông tin thẻ tín dụng của mình cho bạn tự rút", False)
        ]
    },
    {
        "category": "impersonation",
        "scenario_title": "Cuộc gọi tự xưng công an điều tra rửa tiền",
        "scenario_description": "Một người gọi đến tự xưng cán bộ công an, nói tài khoản của bạn liên quan đường dây rửa tiền, yêu cầu giữ bí mật, cài ứng dụng 'Bộ Công An' qua link gửi trên Zalo và chuyển tiền vào 'tài khoản tạm giữ' để chứng minh trong sạch. Bạn nên làm gì?",
        "explanation": "Cơ quan công an không bao giờ làm việc qua điện thoại, Zalo, không yêu cầu cài ứng dụng qua link lạ và không có 'tài khoản tạm giữ'. Ứng dụng giả mạo thường là mã độc chiếm quyền điện thoại và đọc OTP. Hãy cúp máy, không cài app, và trình báo trực tiếp tại công an phường/xã.",
        "difficulty": "easy",
        "options": [
            ("Cài ứng dụng theo hướng dẫn để hợp tác điều tra", False),
            ("Chuyển tiền vào tài khoản tạm giữ rồi chờ được hoàn trả", False),
            ("Cúp máy, không cài ứng dụng, đến công an phường/xã gần nhất để xác minh", True),
            ("Giữ bí mật như yêu cầu và gọi lại cho số đó để hỏi thêm", False)
        ]
    },
    {
        "category": "crypto",
        "scenario_title": "Nhóm đầu tư cam kết lợi nhuận 5%/ngày",
        "scenario_description": "Bạn được mời vào nhóm Telegram 'chuyên gia tài chính' hướng dẫn đầu tư sàn quốc tế, cam kết lãi 5%/ngày, bao lỗ. Ban đầu nạp 2 triệu rút được 2,3 triệu. Sau đó được khuyên nạp 100 triệu để lên 'gói VIP'. Đây là dấu hiệu gì?",
        "explanation": "Không có kênh đầu tư hợp pháp nào cam kết lãi cố định cao và 'bao lỗ'. Cho rút lãi nhỏ ban đầu là chiêu tạo niềm tin để dụ nạp số tiền lớn, sau đó khóa tài khoản và đòi 'phí rút tiền', 'phí thuế'.",
        "difficulty": "medium",
        "options": [
            ("Cơ hội đầu tư tốt vì đã rút được tiền lần đầu", False),
            ("Lừa đảo đầu tư tài chính: lãi ảo ban đầu để dụ nạp tiền lớn", True),
            ("Nạp thêm một ít để thử trước khi lên gói VIP", False)
        ]
    },
    {
        "category": "phishing",
        "scenario_title": "Tin nhắn trúng thưởng yêu cầu đóng phí nhận quà",
        "scenario_description": "Bạn nhận tin nhắn 'Chúc mừng quý khách trúng thưởng xe SH tri ân khách hàng Shopee. Truy cập shopee-trungthuong.top và chuyển 2.000.000đ phí trước bạ để nhận xe'. Bạn nên làm gì?",
        "explanation": "Chương trình khuyến mại thật không bắt người trúng thưởng chuyển tiền trước. Tên miền đuôi lạ (.top, .xyz, .site...) chứa tên thương hiệu là dấu hiệu giả mạo. Hãy kiểm tra link trên Pataware và tra cứu trên kênh chính thức của Shopee.",
        "difficulty": "easy",
        "options": [
            ("Chuyển phí trước bạ để nhận xe nhanh", False),
            ("Bấm vào link xem thử thông tin chương trình", False),
            ("Không bấm link, không chuyển tiền, kiểm tra trên kênh chính thức của Shopee", True)
        ]
    },
    {
        "category": "banking",
        "scenario_title": "Nhân viên ngân hàng gọi hỗ trợ nâng hạn mức thẻ",
        "scenario_description": "Người gọi xưng nhân viên ngân hàng, đọc đúng họ tên và 4 số cuối thẻ của bạn, đề nghị nâng hạn mức thẻ tín dụng miễn phí. Họ nói sẽ gửi một mã OTP và bạn chỉ cần đọc lại để xác nhận. Bạn nên làm gì?",
        "explanation": "Thông tin cá nhân có thể bị lộ nên việc kẻ gian biết tên, số thẻ không chứng minh họ là ngân hàng. OTP là 'chìa khóa' giao dịch: ngân hàng không bao giờ yêu cầu khách đọc OTP. Hãy từ chối và gọi lại tổng đài in trên mặt sau thẻ.",
        "difficulty": "medium",
        "options": [
            ("Đọc mã OTP vì họ đã biết đúng thông tin của mình", False),
            ("Từ chối cung cấp OTP, cúp máy và gọi tổng đài in trên thẻ để xác minh", True),
            ("Chỉ đọc 3 số đầu của OTP cho an toàn", False)
        ]
    },
    {
        "category": "impersonation",
        "scenario_title": "Tin nhắn mạo danh nhà mạng chuẩn hóa thuê bao",
        "scenario_description": "Bạn nhận tin nhắn 'Thuê bao của quý khách sẽ bị khóa 2 chiều sau 24h do chưa chuẩn hóa thông tin. Vui lòng cài ứng dụng tại link sau và chụp CCCD 2 mặt kèm ảnh chân dung'. Cách xử lý đúng là gì?",
        "explanation": "Nhà mạng chỉ hướng dẫn chuẩn hóa qua ứng dụng chính thức (My Viettel, My VNPT, My MobiFone) hoặc cửa hàng giao dịch. Gửi ảnh CCCD + chân dung cho kẻ gian có thể bị dùng để mở tài khoản ngân hàng, vay tiền mạo danh bạn.",
        "difficulty": "easy",
        "options": [
            ("Cài ứng dụng qua link và gửi ảnh CCCD để tránh bị khóa", False),
            ("Bỏ qua tin nhắn, tự kiểm tra trên ứng dụng chính thức của nhà mạng hoặc cửa hàng giao dịch", True),
            ("Trả lời tin nhắn hỏi thêm thông tin", False)
        ]
    }
]


def seed_missing_questions(db: Session) -> int:
    """Nạp bổ sung các câu hỏi mẫu chưa có trong CSDL (so khớp theo tiêu đề). Trả về số câu đã thêm."""
    existing = {t for (t,) in db.query(QuizQuestion.scenario_title).all()}
    added = 0
    for item in SEED_QUESTIONS:
        if item["scenario_title"] in existing:
            continue
        q = QuizQuestion(
            category=item.get("category", "general"),
            scenario_title=item["scenario_title"],
            scenario_description=item["scenario_description"],
            explanation=item["explanation"],
            difficulty=item.get("difficulty", "medium"),
        )
        db.add(q)
        db.flush()
        for opt_text, is_corr in item["options"]:
            db.add(QuizOption(question_id=q.id, option_text=opt_text, is_correct=is_corr))
        added += 1
    if added:
        db.commit()
    return added


@router.get("/questions", response_model=List[QuizQuestionResponse])
def get_quiz_questions(db: Session = Depends(get_db)):
    """Lấy danh sách các câu hỏi tình huống trắc nghiệm nhận diện lừa đảo."""
    questions = db.query(QuizQuestion).all()

    # Nếu cơ sở dữ liệu chưa có câu hỏi nào, tự động nạp các tình huống mẫu
    if not questions:
        for item in SEED_QUESTIONS:
            q = QuizQuestion(
                category=item["category"],
                scenario_title=item["scenario_title"],
                scenario_description=item["scenario_description"],
                explanation=item["explanation"],
                difficulty=item["difficulty"]
            )
            db.add(q)
            db.flush()
            for opt_text, is_corr in item["options"]:
                opt = QuizOption(
                    question_id=q.id,
                    option_text=opt_text,
                    is_correct=is_corr
                )
                db.add(opt)
        db.commit()
        questions = db.query(QuizQuestion).all()

    return questions


@router.post("/submit", response_model=QuizSubmitResponse)
def submit_quiz_attempt(
    submission: QuizSubmitRequest,
    db: Session = Depends(get_db),
    current_user: Optional[User] = Depends(get_optional_user),
):
    """
    Chấm điểm bài thi trắc nghiệm tình huống, cung cấp lời giải thích giáo dục chi tiết và lưu nhật ký cảm xúc.
    """
    total = len(submission.answers)
    if total == 0:
        raise HTTPException(status_code=400, detail="Không có câu trả lời nào được gửi lên")

    correct_count = 0
    details = []

    for item in submission.answers:
        q = db.query(QuizQuestion).filter(QuizQuestion.id == item.question_id).first()
        if not q:
            continue

        selected_opt = db.query(QuizOption).filter(QuizOption.id == item.selected_option_id).first()
        is_corr = selected_opt.is_correct if selected_opt else False

        if is_corr:
            correct_count += 1

        correct_opt = db.query(QuizOption).filter(
            QuizOption.question_id == q.id,
            QuizOption.is_correct == True
        ).first()

        details.append(QuizResultDetail(
            question_id=q.id,
            scenario_title=q.scenario_title,
            is_correct=is_corr,
            correct_option_id=correct_opt.id if correct_opt else 0,
            explanation=q.explanation
        ))

    score_pct = int((correct_count / total) * 100) if total > 0 else 0

    # Lưu kết quả nếu người dùng đã đăng nhập (phục vụ thống kê tiến bộ cá nhân)
    if current_user:
        db.add(UserQuizResult(
            user_id=current_user.id,
            total_questions=total,
            correct_answers=correct_count,
            score_percentage=score_pct,
            emotion_feedback=submission.emotion_feedback,
        ))
        db.commit()

    return QuizSubmitResponse(
        total_questions=total,
        correct_answers=correct_count,
        score_percentage=score_pct,
        emotion_feedback=submission.emotion_feedback,
        details=details
    )



@router.get("/my-results")
def get_my_quiz_results(current_user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    """Lịch sử làm bài trắc nghiệm của người dùng đang đăng nhập."""
    rows = (
        db.query(UserQuizResult)
        .filter(UserQuizResult.user_id == current_user.id)
        .order_by(UserQuizResult.completed_at.desc())
        .limit(20)
        .all()
    )
    return [
        {
            "total_questions": r.total_questions,
            "correct_answers": r.correct_answers,
            "score_percentage": r.score_percentage,
            "completed_at": r.completed_at.strftime("%H:%M %d/%m/%Y") if r.completed_at else None,
        }
        for r in rows
    ]
