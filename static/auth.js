// ==========================================================
// PATAWARE - Tiện ích dùng chung, Đăng nhập / Đăng ký,
// Báo cáo lừa đảo và Lịch sử cá nhân
// (Nạp TRƯỚC script.js)
// ==========================================================

// ---------- Tiện ích chung ----------
window.escapeHtml = function (s) {
    return String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
};

window.SCAM_TYPE_LABELS = {
    job_offer: 'Tuyển CTV / Làm nhiệm vụ',
    financial_investment: 'Đầu tư tài chính / Tiền ảo',
    impersonation: 'Mạo danh cơ quan / Ngân hàng',
    phishing_link: 'Link giả mạo / Đánh cắp OTP',
    otp_theft: 'Chiếm đoạt OTP',
    online_shopping: 'Mua bán online',
    other: 'Hình thức khác'
};

window.TARGET_TYPE_LABELS = {
    url: 'Đường link',
    domain: 'Tên miền',
    phone: 'Số điện thoại',
    bank_account: 'Tài khoản ngân hàng',
    text: 'Tin nhắn / Đoạn chat',
    image: 'Ảnh chụp màn hình'
};

window.RISK_LABELS = {
    SAFE: { text: 'An toàn', cls: 'bg-emerald-50 text-emerald-700 border-emerald-200' },
    SUSPICIOUS: { text: 'Đáng ngờ', cls: 'bg-amber-50 text-amber-700 border-amber-200' },
    DANGEROUS: { text: 'Nguy hiểm', cls: 'bg-rose-50 text-rose-700 border-rose-200' }
};

window.showToast = function (message, type = 'success') {
    let host = document.getElementById('toastHost');
    if (!host) {
        host = document.createElement('div');
        host.id = 'toastHost';
        host.className = 'fixed top-20 left-1/2 -translate-x-1/2 z-[10000] flex flex-col items-center gap-2 w-[calc(100%-32px)] max-w-md pointer-events-none';
        document.body.appendChild(host);
    }
    const styles = {
        success: 'bg-emerald-600 text-white',
        error: 'bg-rose-600 text-white',
        warning: 'bg-amber-500 text-white',
        info: 'bg-slate-800 text-white'
    };
    const icons = { success: 'fa-circle-check', error: 'fa-circle-xmark', warning: 'fa-triangle-exclamation', info: 'fa-circle-info' };
    const el = document.createElement('div');
    el.className = `pointer-events-auto w-full px-4 py-3 rounded-xl shadow-lg text-sm font-semibold flex items-start gap-2 transition-all duration-300 ${styles[type] || styles.info}`;
    el.innerHTML = `<i class="fa-solid ${icons[type] || icons.info} mt-0.5"></i><span>${window.escapeHtml(message)}</span>`;
    host.appendChild(el);
    setTimeout(() => { el.style.opacity = '0'; el.style.transform = 'translateY(-8px)'; }, 3500);
    setTimeout(() => el.remove(), 3900);
};

// ---------- Gọi API (tự gắn token, báo lỗi tiếng Việt) ----------
const TOKEN_KEY = 'pataware_token';
const USER_KEY = 'pataware_user';

function safeGet(key) { try { return localStorage.getItem(key); } catch (e) { return null; } }
function safeSet(key, val) { try { val === null ? localStorage.removeItem(key) : localStorage.setItem(key, val); } catch (e) { } }

// Người dùng phổ thông dùng web HOÀN TOÀN ẨN DANH: chỉ trang quản trị (/admin) mới dùng đăng nhập.
// Trên các trang công khai không bao giờ gửi token, để báo cáo / lượt quét không gắn với bất kỳ tài khoản nào.
const IS_ADMIN_PAGE = location.pathname.startsWith('/admin');

window.getAuthToken = () => (IS_ADMIN_PAGE ? safeGet(TOKEN_KEY) : null);
window.getCurrentUser = function () {
    if (!IS_ADMIN_PAGE) return null;
    try { return JSON.parse(safeGet(USER_KEY) || 'null'); } catch (e) { return null; }
};

window.apiFetch = async function (url, opts = {}) {
    const headers = Object.assign({}, opts.headers || {});
    const token = window.getAuthToken();
    if (token) headers['Authorization'] = 'Bearer ' + token;
    let body = opts.body;
    if (opts.json !== undefined) {
        headers['Content-Type'] = 'application/json';
        body = JSON.stringify(opts.json);
    }
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), opts.timeout || 30000);
    let res;
    try {
        res = await fetch(url, { method: opts.method || 'GET', headers, body, signal: controller.signal });
    } catch (err) {
        throw new Error(err.name === 'AbortError' ? 'Máy chủ phản hồi quá lâu, vui lòng thử lại.' : 'Không kết nối được máy chủ. Hãy chắc chắn đã chạy "python run.py".');
    } finally {
        clearTimeout(timer);
    }
    let data = null;
    try { data = await res.json(); } catch (e) { }
    if (!res.ok) {
        if (res.status === 401 && token) window.logout(true);
        let msg = 'Có lỗi xảy ra (mã ' + res.status + ')';
        if (data && typeof data.detail === 'string') msg = data.detail;
        else if (data && Array.isArray(data.detail)) msg = 'Dữ liệu không hợp lệ: ' + data.detail.map(d => (d.loc || []).slice(-1)[0] + ' - ' + d.msg).join('; ');
        const e = new Error(msg);
        e.status = res.status;
        throw e;
    }
    return data;
};

// ---------- Modal tiện ích ----------
window.openModal = function (id) {
    const m = document.getElementById(id);
    if (m) { m.classList.remove('hidden'); document.body.style.overflow = 'hidden'; }
};
window.closeModal = function (id) {
    const m = document.getElementById(id);
    if (m) { m.classList.add('hidden'); document.body.style.overflow = ''; }
};
document.addEventListener('keydown', e => {
    if (e.key === 'Escape') {
        ['authModal', 'reportModal', 'myHistoryModal', 'storyModal'].forEach(id => {
            const m = document.getElementById(id);
            if (m && !m.classList.contains('hidden')) window.closeModal(id);
        });
    }
});

// ---------- Đăng nhập / Đăng ký ----------
window.renderAuthArea = function () {
    const user = window.getCurrentUser();
    const areas = document.querySelectorAll('[data-auth-area]');
    areas.forEach(area => {
        const isMobile = area.dataset.authArea === 'mobile';
        if (!user) {
            area.innerHTML = `
                <button type="button" onclick="openAuthModal('login')" class="${isMobile ? 'w-full justify-center' : ''} px-4 py-2 rounded-xl bg-gradient-to-r from-cyan-500 to-blue-600 hover:from-cyan-600 hover:to-blue-700 text-white text-sm font-bold shadow-md shadow-cyan-500/20 flex items-center gap-2 transition-all">
                    <i class="fa-solid fa-right-to-bracket"></i><span>Đăng nhập</span>
                </button>`;
            return;
        }
        const name = window.escapeHtml(user.full_name || user.username);
        const initial = window.escapeHtml((user.full_name || user.username || '?').trim().charAt(0).toUpperCase());
        const adminLink = (user.role === 'admin' || user.role === 'moderator')
            ? `<a href="/admin" class="flex items-center gap-2 px-3 py-2 rounded-lg hover:bg-slate-100 text-slate-700"><i class="fa-solid fa-user-gear w-4 text-violet-600"></i>Trang quản trị</a>` : '';
        const menuItems = `
            <button type="button" onclick="openMyHistory()" class="w-full text-left flex items-center gap-2 px-3 py-2 rounded-lg hover:bg-slate-100 text-slate-700"><i class="fa-solid fa-clock-rotate-left w-4 text-cyan-600"></i>Lịch sử của tôi</button>
            ${adminLink}
            <button type="button" onclick="logout()" class="w-full text-left flex items-center gap-2 px-3 py-2 rounded-lg hover:bg-rose-50 text-rose-600"><i class="fa-solid fa-right-from-bracket w-4"></i>Đăng xuất</button>`;
        if (isMobile) {
            area.innerHTML = `
                <div class="flex items-center gap-3 px-3 py-2">
                    <span class="w-9 h-9 rounded-full bg-gradient-to-tr from-cyan-500 to-blue-600 text-white font-bold flex items-center justify-center">${initial}</span>
                    <div><div class="font-bold text-slate-900 text-sm">${name}</div><div class="text-xs text-slate-500">${user.role === 'admin' ? 'Quản trị viên' : 'Thành viên'}</div></div>
                </div>
                <div class="text-sm font-semibold">${menuItems}</div>`;
            return;
        }
        area.innerHTML = `
            <div class="relative" id="userMenuWrap">
                <button type="button" onclick="document.getElementById('userMenu').classList.toggle('hidden')" class="flex items-center gap-2 pl-1 pr-3 py-1 rounded-full border border-slate-200 hover:border-cyan-400 bg-white transition-colors">
                    <span class="w-8 h-8 rounded-full bg-gradient-to-tr from-cyan-500 to-blue-600 text-white font-bold flex items-center justify-center text-sm">${initial}</span>
                    <span class="text-sm font-bold text-slate-700 max-w-[120px] truncate">${name}</span>
                    <i class="fa-solid fa-chevron-down text-[10px] text-slate-400"></i>
                </button>
                <div id="userMenu" class="hidden absolute right-0 mt-2 w-56 bg-white border border-slate-200 rounded-xl shadow-xl p-1.5 text-sm font-semibold z-50">${menuItems}</div>
            </div>`;
    });
};

document.addEventListener('click', e => {
    const wrap = document.getElementById('userMenuWrap');
    const menu = document.getElementById('userMenu');
    if (wrap && menu && !wrap.contains(e.target)) menu.classList.add('hidden');
});

window.openAuthModal = function (tab = 'login') {
    window.switchAuthTab(tab);
    window.openModal('authModal');
    const mm = document.getElementById('mobileMenu');
    if (mm) mm.classList.add('hidden');
};

window.switchAuthTab = function (tab) {
    const isLogin = tab === 'login';
    document.getElementById('loginForm').classList.toggle('hidden', !isLogin);
    document.getElementById('registerForm').classList.toggle('hidden', isLogin);
    document.getElementById('tabLogin').className = 'flex-1 py-2 rounded-lg text-sm font-bold transition-all ' + (isLogin ? 'bg-white text-slate-900 shadow' : 'text-slate-500');
    document.getElementById('tabRegister').className = 'flex-1 py-2 rounded-lg text-sm font-bold transition-all ' + (!isLogin ? 'bg-white text-slate-900 shadow' : 'text-slate-500');
    document.getElementById('authError').classList.add('hidden');
};

function showAuthError(msg) {
    const el = document.getElementById('authError');
    el.textContent = msg;
    el.classList.remove('hidden');
}

window.submitLogin = async function (e) {
    e.preventDefault();
    const btn = e.submitter || e.target.querySelector('button[type=submit]');
    const username = document.getElementById('loginUsername').value.trim();
    const password = document.getElementById('loginPassword').value;
    if (!username || !password) return showAuthError('Vui lòng nhập tên đăng nhập và mật khẩu');
    btn.disabled = true;
    try {
        const data = await window.apiFetch('/api/v1/auth/login', { method: 'POST', json: { username, password } });
        safeSet(TOKEN_KEY, data.access_token);
        safeSet(USER_KEY, JSON.stringify(data.user));
        window.closeModal('authModal');
        e.target.reset();
        window.renderAuthArea();
        window.showToast('Xin chào ' + (data.user.full_name || data.user.username) + '!', 'success');
    } catch (err) {
        showAuthError(err.message);
    } finally {
        btn.disabled = false;
    }
};

window.submitRegister = async function (e) {
    e.preventDefault();
    const btn = e.submitter || e.target.querySelector('button[type=submit]');
    const payload = {
        full_name: document.getElementById('regFullName').value.trim() || null,
        username: document.getElementById('regUsername').value.trim(),
        email: document.getElementById('regEmail').value.trim(),
        password: document.getElementById('regPassword').value
    };
    const confirm = document.getElementById('regPassword2').value;
    if (payload.username.length < 3) return showAuthError('Tên đăng nhập phải có ít nhất 3 ký tự');
    if (payload.password.length < 6) return showAuthError('Mật khẩu phải có ít nhất 6 ký tự');
    if (payload.password !== confirm) return showAuthError('Mật khẩu nhập lại không khớp');
    btn.disabled = true;
    try {
        await window.apiFetch('/api/v1/auth/register', { method: 'POST', json: payload });
        const data = await window.apiFetch('/api/v1/auth/login', { method: 'POST', json: { username: payload.username, password: payload.password } });
        safeSet(TOKEN_KEY, data.access_token);
        safeSet(USER_KEY, JSON.stringify(data.user));
        window.closeModal('authModal');
        e.target.reset();
        window.renderAuthArea();
        window.showToast('Đăng ký thành công! Chào mừng bạn đến với Pataware.', 'success');
    } catch (err) {
        showAuthError(err.message);
    } finally {
        btn.disabled = false;
    }
};

window.logout = function (expired = false) {
    safeSet(TOKEN_KEY, null);
    safeSet(USER_KEY, null);
    window.renderAuthArea();
    window.showToast(expired ? 'Phiên đăng nhập đã hết hạn, vui lòng đăng nhập lại.' : 'Đã đăng xuất.', expired ? 'warning' : 'info');
};

async function verifySession() {
    if (!window.getAuthToken()) return;
    try {
        const me = await window.apiFetch('/api/v1/auth/me');
        safeSet(USER_KEY, JSON.stringify(me));
        window.renderAuthArea();
    } catch (e) { /* apiFetch tự đăng xuất nếu token hết hạn */ }
}

// ---------- Lịch sử cá nhân ----------
window.openMyHistory = async function () {
    const menu = document.getElementById('userMenu');
    if (menu) menu.classList.add('hidden');
    const mm = document.getElementById('mobileMenu');
    if (mm) mm.classList.add('hidden');
    window.openModal('myHistoryModal');
    const esc = window.escapeHtml;
    const scanEl = document.getElementById('myScanList');
    const quizEl = document.getElementById('myQuizList');
    const repEl = document.getElementById('myReportList');
    scanEl.innerHTML = quizEl.innerHTML = repEl.innerHTML = '<div class="text-sm text-slate-400 py-4 text-center"><i class="fa-solid fa-spinner fa-spin mr-1"></i>Đang tải...</div>';
    try {
        const [scans, quizzes, reports] = await Promise.all([
            window.apiFetch('/api/v1/scan/history/me?limit=50'),
            window.apiFetch('/api/v1/quiz/my-results'),
            window.apiFetch('/api/v1/reports/me')
        ]);
        scanEl.innerHTML = scans.length ? scans.map(s => {
            const r = window.RISK_LABELS[s.risk_level] || window.RISK_LABELS.SAFE;
            return `
                <div class="flex items-start justify-between gap-3 p-3 rounded-xl border border-slate-200 bg-white">
                    <div class="min-w-0">
                        <div class="text-[11px] text-slate-500 font-semibold">${esc(window.TARGET_TYPE_LABELS[s.input_type] || s.input_type)} · ${esc(s.created_at || '')}</div>
                        <div class="text-sm font-semibold text-slate-800 truncate">${esc(s.raw_input)}</div>
                    </div>
                    <span class="shrink-0 px-2 py-0.5 rounded-md border text-[11px] font-bold ${r.cls}">${r.text} · ${Math.round(s.risk_score)}</span>
                </div>`;
        }).join('') : '<div class="text-sm text-slate-500 py-6 text-center">Bạn chưa thực hiện lượt kiểm tra nào khi đăng nhập.</div>';
        quizEl.innerHTML = quizzes.length ? quizzes.map(q => `
            <div class="flex items-center justify-between p-3 rounded-xl border border-slate-200 bg-white text-sm">
                <span class="text-slate-600">${esc(q.completed_at || '')}</span>
                <span class="font-bold ${q.score_percentage >= 80 ? 'text-emerald-600' : q.score_percentage >= 50 ? 'text-amber-600' : 'text-rose-600'}">${q.correct_answers}/${q.total_questions} câu (${q.score_percentage}%)</span>
            </div>`).join('') : '<div class="text-sm text-slate-500 py-6 text-center">Chưa có kết quả trắc nghiệm.</div>';
        const STATUS = {
            pending: ['Chờ duyệt', 'bg-amber-50 text-amber-700 border-amber-200', 'fa-hourglass-half'],
            approved: ['Đã chấp nhận', 'bg-emerald-50 text-emerald-700 border-emerald-200', 'fa-circle-check'],
            rejected: ['Bị bác bỏ', 'bg-slate-100 text-slate-600 border-slate-200', 'fa-circle-xmark']
        };
        repEl.innerHTML = reports.length ? reports.map(r => {
            const st = STATUS[r.status] || STATUS.pending;
            const kind = r.report_type === 'scam' ? 'Tố cáo lừa đảo' : (window.COMPLAINT_LABELS[r.complaint_kind] || 'Khiếu nại');
            return `
                <div class="flex items-start justify-between gap-3 p-3 rounded-xl border border-slate-200 bg-white">
                    <div class="min-w-0">
                        <div class="text-[11px] text-slate-500 font-semibold">${esc(kind)} · ${esc(window.TARGET_TYPE_LABELS[r.target_type] || r.target_type)} · ${new Date(r.created_at).toLocaleDateString('vi-VN')}</div>
                        <div class="text-sm font-semibold text-slate-800 truncate font-mono">${esc(r.value)}</div>
                    </div>
                    <span class="shrink-0 px-2 py-0.5 rounded-md border text-[11px] font-bold ${st[1]}"><i class="fa-solid ${st[2]} mr-1"></i>${st[0]}</span>
                </div>`;
        }).join('') : '<div class="text-sm text-slate-500 py-6 text-center">Bạn chưa gửi báo cáo hoặc khiếu nại nào khi đăng nhập.</div>';
    } catch (err) {
        scanEl.innerHTML = `<div class="text-sm text-rose-600 py-4 text-center">${esc(err.message)}</div>`;
        quizEl.innerHTML = repEl.innerHTML = '';
    }
};

window.switchHistoryTab = function (tab) {
    const map = { scans: ['myScanList', 'histTabScans'], quiz: ['myQuizList', 'histTabQuiz'], reports: ['myReportList', 'histTabReports'] };
    Object.entries(map).forEach(([key, [listId, tabId]]) => {
        const active = key === tab;
        document.getElementById(listId).classList.toggle('hidden', !active);
        const t = document.getElementById(tabId);
        if (t) t.className = 'flex-1 py-2 rounded-lg text-sm font-bold ' + (active ? 'bg-white text-slate-900 shadow' : 'text-slate-500');
    });
};

// ---------- Tố cáo lừa đảo / Khiếu nại đánh giá sai ----------
window.COMPLAINT_LABELS = {
    false_positive: 'Khiếu nại: bị đánh giá nhầm',
    false_negative: 'Khiếu nại: hệ thống bỏ sót'
};

// Nút "Tố cáo" / "Khiếu nại" ở mọi trang kết quả: mở trang Báo cáo lừa đảo (/bao-cao) hoặc Khiếu nại (/khieu-nai)
// và điền sẵn đối tượng vừa kiểm tra (?loai=...&gia_tri=...).
window.openReportModal = function (preset = {}) {
    const loaiMap = { url: 'url', domain: 'url', phone: 'phone', bank_account: 'bank_account' };
    const loai = loaiMap[preset.target_type];
    const params = new URLSearchParams();
    if (loai) {
        params.set('loai', loai);
        if (preset.value) params.set('gia_tri', String(preset.value).slice(0, 500));
    }
    // Kết quả "An toàn" mà người dùng thấy sai = hệ thống bỏ sót lừa đảo => trang Báo cáo lừa đảo
    const boSot = preset.system_risk_level === 'SAFE' || preset.complaint_kind === 'false_negative';
    const trang = preset.report_type === 'wrong_result' && !boSot ? '/khieu-nai' : '/bao-cao';
    window.location.href = trang + (params.toString() ? '?' + params.toString() : '');
};

window.onComplaintKindChange = function () {
    const isComplaint = document.getElementById('reportType').value === 'wrong_result';
    const kind = (document.querySelector('input[name=complaintKind]:checked') || {}).value;
    const desc = document.getElementById('reportDescription');
    document.getElementById('reportDescLabel').textContent = isComplaint ? 'Lý do khiếu nại *' : 'Mô tả thủ đoạn';
    desc.placeholder = !isComplaint
        ? 'Mô tả ngắn gọn thủ đoạn: gọi điện mạo danh, yêu cầu chuyển tiền cọc...'
        : kind === 'false_negative'
            ? 'VD: Trang này giả mạo ngân hàng, yêu cầu nhập OTP nhưng hệ thống báo an toàn...'
            : 'VD: Đây là website chính thức của công ty tôi (giấy phép số...), không phải lừa đảo...';
};

window.onReportTargetChange = function () {
    const t = document.getElementById('reportTargetType').value;
    document.getElementById('reportBankWrap').classList.toggle('hidden', t !== 'bank_account');
    const ph = { phone: 'VD: 0879654321', bank_account: 'VD: 1029384756', url: 'VD: vietc0mbank-portal.xyz', text: 'Dán nội dung tin nhắn đã kiểm tra' };
    document.getElementById('reportValue').placeholder = ph[t] || '';
};

window.submitReport = async function (e) {
    e.preventDefault();
    const btn = document.getElementById('reportSubmitBtn');
    const errEl = document.getElementById('reportError');
    const showErr = msg => { errEl.textContent = msg; errEl.classList.remove('hidden'); };
    errEl.classList.add('hidden');
    const isComplaint = document.getElementById('reportType').value === 'wrong_result';
    const kind = (document.querySelector('input[name=complaintKind]:checked') || {}).value || null;
    const payload = {
        report_type: isComplaint ? 'wrong_result' : 'scam',
        target_type: document.getElementById('reportTargetType').value,
        value: document.getElementById('reportValue').value.trim(),
        bank_name: document.getElementById('reportBankName').value.trim() || null,
        description: document.getElementById('reportDescription').value.trim() || null,
        system_risk_level: document.getElementById('reportSystemLevel').value || null,
        complaint_kind: isComplaint ? kind : null,
        contact_email: document.getElementById('reportEmail').value.trim() || null
    };
    if (isComplaint && !kind) return showErr('Vui lòng chọn nội dung khiếu nại');
    if (!payload.value) return showErr('Vui lòng nhập đối tượng cần báo cáo');
    if (isComplaint && (payload.description || '').length < 10) return showErr('Vui lòng mô tả lý do khiếu nại (tối thiểu 10 ký tự)');
    btn.disabled = true;
    try {
        await window.apiFetch('/api/v1/reports', { method: 'POST', json: payload });
        window.closeModal('reportModal');
        const tail = window.getCurrentUser() ? ' Theo dõi trạng thái tại "Lịch sử của tôi".' : '';
        window.showToast((isComplaint
            ? 'Đã gửi khiếu nại! Quản trị viên sẽ xem xét lại kết quả.'
            : 'Cảm ơn bạn! Tố cáo đang chờ Quản trị viên xác minh.') + tail, 'success');
    } catch (err) {
        showErr(err.message);
    } finally {
        btn.disabled = false;
    }
};

// ---------- Menu di động ----------
window.toggleMobileMenu = function () {
    const m = document.getElementById('mobileMenu');
    if (m) m.classList.toggle('hidden');
};

document.addEventListener('DOMContentLoaded', () => {
    if (IS_ADMIN_PAGE) {
        window.renderAuthArea();
        verifySession();
    }
    document.querySelectorAll('#mobileMenu a').forEach(a => a.addEventListener('click', () => {
        document.getElementById('mobileMenu').classList.add('hidden');
    }));
});
