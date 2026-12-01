import os
from dotenv import load_dotenv

# Nạp .env vào biến môi trường để các dịch vụ đọc bằng os.getenv cũng nhận được cấu hình
load_dotenv()

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware
from fastapi.staticfiles import StaticFiles
from fastapi.responses import FileResponse

from app.core.config import settings
from app.core.auto_migrate import chay_migrate
from app.core.database import engine, Base, SessionLocal
from app.core.security import get_password_hash
from app.api.v1.router import api_router
from app.models.user import User
from app.models.blacklist import WhitelistBrand, Blacklist
from app.models.quiz import QuizQuestion, QuizOption
from app.models.community import CommunityStory
from app.models.report import ScamReport  # noqa: F401  (đăng ký bảng scam_reports)
from sqlalchemy import inspect, text

# Tự động tạo các bảng cơ sở dữ liệu nếu chưa tồn tại
Base.metadata.create_all(bind=engine)


# Bổ sung cột mới cho CSDL cũ và điền nguồn dữ liệu (xem app/core/auto_migrate.py)
chay_migrate(engine)

# Khởi tạo ứng dụng FastAPI với thông tin cấu hình
app = FastAPI(
    title=settings.APP_NAME,
    description="Hệ thống phát hiện và cảnh báo lừa đảo trực tuyến tích hợp trí tuệ nhân tạo và phân tích kỹ thuật mạng",
    version="1.0.0",
    docs_url="/docs",
    redoc_url="/redoc"
)

# Cấu hình chính sách chia sẻ tài nguyên nguồn gốc chéo (CORS)
app.add_middleware(
    CORSMiddleware,
    allow_origins=settings.BACKEND_CORS_ORIGINS,
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

# Hàm nạp dữ liệu mẫu ban đầu vào cơ sở dữ liệu nếu hệ thống chưa có dữ liệu
def seed_data():
    db = SessionLocal()
    try:
        # 1. Khởi tạo tài khoản Quản trị viên và người dùng mẫu nếu chưa có
        # Tài khoản mẫu (mật khẩu công khai) CHỈ tạo ở môi trường phát triển.
        # Production: admin được tạo bởi ensure_admin_account() từ ADMIN_PASSWORD trong .env.
        if settings.is_production:
            if not (settings.ADMIN_PASSWORD or "").strip():
                print("[!] Production: chưa đặt ADMIN_PASSWORD nên không có tài khoản quản trị nào được tạo.")
        elif db.query(User).count() == 0:
            print("[!] Development: tạo tài khoản mẫu admin/admin123 và demo_user/user123 (KHÔNG dùng ở production).")
            admin_user = User(
                username="admin",
                email="admin@pataware.vn",
                hashed_password=get_password_hash("admin123"),
                full_name="Pataware Administrator",
                role="admin",
                is_active=True
            )
            demo_user = User(
                username="demo_user",
                email="user@pataware.vn",
                hashed_password=get_password_hash("user123"),
                full_name="Nguyễn Văn An",
                role="user",
                is_active=True
            )
            db.add_all([admin_user, demo_user])
            db.commit()

        # 2. Nạp danh sách thương hiệu uy tín (ngân hàng, sàn TMĐT, MXH, bưu chính, DVC)
        if db.query(WhitelistBrand).count() == 0:
            sample_brands = [
                WhitelistBrand(name="Vietcombank", domain="vietcombank.com.vn", brand_keyword="vietcombank", category="bank"),
                WhitelistBrand(name="MBBank", domain="mbbank.com.vn", brand_keyword="mbbank", category="bank"),
                WhitelistBrand(name="Techcombank", domain="techcombank.com", brand_keyword="techcombank", category="bank"),
                WhitelistBrand(name="BIDV", domain="bidv.com.vn", brand_keyword="bidv", category="bank"),
                WhitelistBrand(name="Agribank", domain="agribank.com.vn", brand_keyword="agribank", category="bank"),
                WhitelistBrand(name="VietinBank", domain="vietinbank.vn", brand_keyword="vietinbank", category="bank"),
                WhitelistBrand(name="VPBank", domain="vpbank.com.vn", brand_keyword="vpbank", category="bank"),
                WhitelistBrand(name="ACB", domain="acb.com.vn", brand_keyword="acb", category="bank"),
                WhitelistBrand(name="TPBank", domain="tpb.vn", brand_keyword="tpbank", category="bank"),
                WhitelistBrand(name="Sacombank", domain="sacombank.com.vn", brand_keyword="sacombank", category="bank"),
                WhitelistBrand(name="MoMo", domain="momo.vn", brand_keyword="momo", category="e-wallet"),
                WhitelistBrand(name="ZaloPay", domain="zalopay.vn", brand_keyword="zalopay", category="e-wallet"),
                WhitelistBrand(name="VNPay", domain="vnpay.vn", brand_keyword="vnpay", category="e-wallet"),
                WhitelistBrand(name="Shopee VN", domain="shopee.vn", brand_keyword="shopee", category="ecommerce"),
                WhitelistBrand(name="Lazada VN", domain="lazada.vn", brand_keyword="lazada", category="ecommerce"),
                WhitelistBrand(name="Tiki", domain="tiki.vn", brand_keyword="tiki", category="ecommerce"),
                WhitelistBrand(name="TikTok Shop", domain="tiktok.com", brand_keyword="tiktok", category="ecommerce"),
                WhitelistBrand(name="VNeID", domain="vneid.gov.vn", brand_keyword="vneid", category="government"),
                WhitelistBrand(name="Bộ Công An", domain="bocongan.gov.vn", brand_keyword="bocongan", category="government"),
                WhitelistBrand(name="Cổng DVC Quốc gia", domain="dichvucong.gov.vn", brand_keyword="dichvucong", category="government"),
                WhitelistBrand(name="VNPost", domain="vnpost.vn", brand_keyword="vnpost", category="logistics"),
                WhitelistBrand(name="ViettelPost", domain="viettelpost.com.vn", brand_keyword="viettelpost", category="logistics"),
                WhitelistBrand(name="Telegram", domain="telegram.org", brand_keyword="telegram", category="social"),
                WhitelistBrand(name="Facebook", domain="facebook.com", brand_keyword="facebook", category="social")
            ]
            db.add_all(sample_brands)
            db.commit()

        # 3. Nạp dữ liệu danh sách đen (Blacklist) các đối tượng lừa đảo phổ biến
        if db.query(Blacklist).count() == 0:
            sample_blacklists = [
                Blacklist(type="domain", value="vietc0mbank-portal.xyz", reason="Giả mạo ngân hàng Vietcombank đánh cắp mã Smart OTP", report_count=84, severity="critical", nguon="admin"),
                Blacklist(type="domain", value="mbbank-online-support.site", reason="Mạo danh MBBank lừa nâng hạn mức thẻ tín dụng", report_count=63, severity="critical", nguon="admin"),
                Blacklist(type="domain", value="vneid-dinhdanh-gov.top", reason="Giả mạo ứng dụng VNeID phát tán mã độc chiếm quyền điện thoại", report_count=58, severity="critical", nguon="admin"),
                Blacklist(type="domain", value="shopee-trungthuong.top", reason="Bẫy trúng thưởng xe SH mạo danh Shopee yêu cầu nộp thuế phí cọc", report_count=47, severity="critical", nguon="admin"),
                Blacklist(type="bank_account", value="1029384756", bank_name="Techcombank", owner_name="NGUYEN VAN A", reason="Tài khoản nhận tiền lừa đảo tuyển CTV làm nhiệm vụ giật đơn Shopee", report_count=79, severity="critical", nguon="admin"),
                Blacklist(type="bank_account", value="998877665544", bank_name="MBBank", owner_name="TRAN VAN B", reason="Nhận tiền cọc mua xe máy, điện thoại giá rẻ sau đó chặn liên lạc", report_count=54, severity="high", nguon="admin"),
                Blacklist(type="bank_account", value="0381000998877", bank_name="Vietcombank", owner_name="LE THI C", reason="Dụ dỗ nạn nhân nạp tiền tham gia sàn giao dịch tài chính nhị phân", report_count=48, severity="critical", nguon="admin"),
                Blacklist(type="phone", value="0879654321", reason="Mạo danh cán bộ điều tra Bộ Công an đe dọa lệnh bắt giam rửa tiền", report_count=92, severity="critical", nguon="admin"),
                Blacklist(type="phone", value="0912345678", reason="Giả mạo nhân viên nhà mạng dọa khóa SIM sau 2 giờ nếu không cập nhật CCCD", report_count=65, severity="high", nguon="admin"),
                Blacklist(type="phone", value="0865998877", reason="Tự xưng nhân viên ngân hàng hỗ trợ rút tiền mặt thẻ tín dụng phí 0 đồng", report_count=44, severity="high", nguon="admin")
            ]
            db.add_all(sample_blacklists)
            db.commit()

        # 4. Nạp (bổ sung) ngân hàng câu hỏi tình huống trắc nghiệm
        from app.api.v1.endpoints.quiz import seed_missing_questions
        seed_missing_questions(db)

        # 5. Nạp bài viết cảnh báo cộng đồng mẫu
        if db.query(CommunityStory).count() == 0:
            first_user = db.query(User).first()
            user_id = first_user.id if first_user else None
            stories = [
                CommunityStory(
                    user_id=user_id,
                    title="Cảnh báo chiêu trò bẫy việc nhẹ lương cao giật đơn Shopee",
                    raw_content="Bọn chúng dụ mình nạp 500k làm nhiệm vụ đơn đầu có tiền, đến đơn 50 triệu thì giam tiền bắt nạp thêm phí giải cứu.",
                    redacted_content="Bọn chúng dụ mình nạp 500k làm nhiệm vụ đơn đầu có tiền, đến đơn 50 triệu thì giam tiền bắt nạp thêm phí giải cứu.",
                    scam_type="job_offer",
                    reported_scammer_bank="Techcombank: [STK ĐÃ ĐƯỢC CHE MỜ]",
                    loss_amount="50.000.000 VNĐ",
                    status="approved",
                    nguon="admin",
                    upvotes=42
                ),
                CommunityStory(
                    user_id=user_id,
                    title="Mạo danh cán bộ thuế gọi điện bắt cài app DVC giả mạo",
                    raw_content="Một đối tượng gọi báo sai thông tin thuế cá nhân, gửi link apk qua Zalo. May mắn mình kiểm tra qua Pataware phát hiện app chứa mã độc.",
                    redacted_content="Một đối tượng gọi báo sai thông tin thuế cá nhân, gửi link apk qua Zalo. May mắn mình kiểm tra qua Pataware phát hiện app chứa mã độc.",
                    scam_type="impersonation",
                    loss_amount="0 VNĐ (Ngăn chặn kịp)",
                    status="approved",
                    nguon="admin",
                    upvotes=35
                )
            ]
            db.add_all(stories)
            db.commit()

    except Exception as e:
        db.rollback()
        print(f"[!] Lỗi khi nạp dữ liệu mẫu ban đầu: {e}")
    finally:
        db.close()

# Thực hiện nạp dữ liệu mẫu khi khởi động
seed_data()


def ensure_admin_account():
    """
    Nếu .env có ADMIN_PASSWORD: đảm bảo tài khoản ADMIN_USERNAME tồn tại, có quyền admin
    và mật khẩu đúng như .env (để không phải dùng mật khẩu mặc định admin123).
    """
    password = (settings.ADMIN_PASSWORD or "").strip()
    if not password:
        return
    if settings.is_production and len(password) < 8:
        raise RuntimeError("ADMIN_PASSWORD quá ngắn (cần >= 8 ký tự) khi chạy production.")
    from app.core.security import verify_password
    username = (settings.ADMIN_USERNAME or "admin").strip()
    db = SessionLocal()
    try:
        user = db.query(User).filter(User.username == username).first()
        if not user:
            db.add(User(username=username, email=f"{username}@pataware.local", full_name="Quản trị viên",
                        hashed_password=get_password_hash(password), role="admin", is_active=True))
            print(f"[*] Đã tạo tài khoản quản trị '{username}' theo .env")
        else:
            user.role = "admin"
            user.is_active = True
            if not verify_password(password, user.hashed_password):
                user.hashed_password = get_password_hash(password)
                print(f"[*] Đã cập nhật mật khẩu tài khoản quản trị '{username}' theo .env")
        db.commit()
    except Exception as e:
        db.rollback()
        print(f"[!] Không thể đồng bộ tài khoản quản trị: {e}")
    finally:
        db.close()


ensure_admin_account()

# Gắn kết các tuyến đường API (Router) v1
app.include_router(api_router, prefix="/api/v1")

# Cấu hình thư mục chứa tài nguyên tĩnh của giao diện web (HTML, CSS, JS)
static_dir = os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), "static")
if os.path.exists(static_dir):
    app.mount("/static", StaticFiles(directory=static_dir), name="static")


@app.get("/")
def read_root():
    """Trả về giao diện web trang chủ hoặc thông tin API nếu chưa có giao diện."""
    index_file = os.path.join(static_dir, "index.html")
    if os.path.exists(index_file):
        return FileResponse(index_file)
    return {
        "app": settings.APP_NAME,
        "status": "online",
        "docs": "/docs",
        "api_v1": "/api/v1"
    }


@app.get("/trac-nghiem")
def quiz_page():
    """Trang riêng: Trắc nghiệm nhận diện thủ đoạn lừa đảo."""
    return FileResponse(os.path.join(static_dir, "quiz.html"))


@app.get("/ket-qua")
def result_page():
    """Trang riêng hiển thị kết quả kiểm tra (dữ liệu do trang chủ lưu trong sessionStorage của trình duyệt)."""
    return FileResponse(os.path.join(static_dir, "ket-qua.html"))


@app.get("/khieu-nai")
def complaint_page():
    """Trang Khiếu nại đánh giá (dành cho người bị cảnh báo nhầm)."""
    return FileResponse(os.path.join(static_dir, "khieu-nai.html"))


@app.get("/bao-cao")
def report_page():
    """Trang riêng: Tố cáo lừa đảo & Khiếu nại đánh giá sai (do Quản trị viên duyệt)."""
    return FileResponse(os.path.join(static_dir, "report.html"))


@app.get("/admin")
def admin_page():
    """Trang quản trị: kiểm duyệt bài viết, xử lý báo cáo, quản lý danh sách đen."""
    return FileResponse(os.path.join(static_dir, "admin.html"))


@app.get("/favicon.ico", include_in_schema=False)
def favicon():
    return FileResponse(os.path.join(static_dir, "favicon.svg"), media_type="image/svg+xml")


@app.get("/script.js")
def get_script_js():
    return FileResponse(os.path.join(static_dir, "script.js"))


@app.get("/style.css")
def get_style_css():
    return FileResponse(os.path.join(static_dir, "style.css"))


@app.get("/health")
def health_check():
    """Kiểm tra trạng thái hoạt động của hệ thống."""
    return {"status": "ok", "app": settings.APP_NAME}
