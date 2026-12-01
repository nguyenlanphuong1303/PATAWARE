from fastapi import APIRouter
from app.api.v1.endpoints import admin, khieu_nai, site_report, auth, scan, community, dashboard, quiz, chat, reports, context

api_router = APIRouter()

api_router.include_router(auth.router, prefix="/auth", tags=["Authentication"])
api_router.include_router(scan.router, prefix="/scan", tags=["Hybrid Risk Scanner & OCR"])
api_router.include_router(context.router, prefix="/context", tags=["Context & Manipulation Analysis"])
api_router.include_router(community.router, prefix="/community", tags=["Community & ScamGuard"])
api_router.include_router(dashboard.router, prefix="/dashboard", tags=["Real-time Stats & Heatmap"])
api_router.include_router(quiz.router, prefix="/quiz", tags=["Gamification & Education"])
api_router.include_router(chat.router, prefix="/chat", tags=["AI Chatbot"])
api_router.include_router(reports.router, prefix="/reports", tags=["Reports & Admin"])
api_router.include_router(site_report.router, prefix="/scan", tags=["Link Report"])
api_router.include_router(admin.router, prefix="/admin", tags=["Admin"])
api_router.include_router(khieu_nai.router, prefix="/khieu-nai", tags=["Khiếu nại"])
