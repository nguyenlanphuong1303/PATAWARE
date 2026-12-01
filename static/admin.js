// ==========================================================
// PATAWARE - Khu vực quản trị (/admin)
// Đăng nhập riêng, duyệt báo cáo người dùng, xử lý tố cáo & khiếu nại, quản lý danh sách đen.
// Mọi nội dung người dùng gửi đều được escape trước khi chèn vào trang (chống XSS).
// ==========================================================
(function () {
    'use strict';

    const TOKEN_KEY = 'pataware_admin_token';
    const API = '/api/v1';

    // ---------- Hằng số hiển thị ----------
    const NGUON = {
        admin: ['Quản trị viên', 'bg-blue-50 text-blue-700 border-blue-200'],
        chongluadao: ['Chống Lừa Đảo', 'bg-orange-50 text-orange-700 border-orange-200'],
        openphish: ['OpenPhish', 'bg-violet-50 text-violet-700 border-violet-200'],
        tinh_bao: ['Tình báo mạng', 'bg-slate-100 text-slate-600 border-slate-200'],
        nguoi_dung: ['Người dùng', 'bg-emerald-50 text-emerald-700 border-emerald-200'],
        du_lieu_mo: ['Dữ liệu mở', 'bg-cyan-50 text-cyan-700 border-cyan-200']
    };
    const LOAI = { phone: ['Số điện thoại', 'fa-phone'], bank_account: ['Tài khoản NH', 'fa-building-columns'], domain: ['Tên miền', 'fa-globe'], url: ['Đường link', 'fa-link'], text: ['Văn bản', 'fa-align-left'] };
    const MUC_DO = { critical: ['Nghiêm trọng', 'bg-rose-600 text-white'], high: ['Cao', 'bg-orange-100 text-orange-700'], medium: ['Trung bình', 'bg-amber-100 text-amber-700'], low: ['Thấp', 'bg-slate-100 text-slate-600'] };
    const TRANG_THAI = {
        pending: ['Chờ duyệt', 'bg-amber-50 text-amber-700 border-amber-200'],
        approved: ['Đã duyệt', 'bg-emerald-50 text-emerald-700 border-emerald-200'],
        rejected: ['Từ chối', 'bg-rose-50 text-rose-700 border-rose-200']
    };
    const HINH_THUC = {
        job_offer: 'Tuyển CTV / Làm nhiệm vụ', financial_investment: 'Đầu tư tài chính / Tiền ảo',
        impersonation: 'Mạo danh cơ quan / Ngân hàng', phishing_link: 'Link giả mạo / Đánh cắp OTP',
        otp_theft: 'Chiếm đoạt OTP', online_shopping: 'Mua bán online', other: 'Hình thức khác'
    };

    const esc = (s) => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
    const $ = (id) => document.getElementById(id);
    const fmtDate = (iso) => iso ? new Date(iso + (iso.endsWith('Z') || iso.includes('+') ? '' : 'Z')).toLocaleString('vi-VN', { hour: '2-digit', minute: '2-digit', day: '2-digit', month: '2-digit', year: 'numeric' }) : '';
    const badge = (pair) => `<span class="inline-flex items-center whitespace-nowrap px-2 py-0.5 rounded-md border text-[11px] font-bold ${pair[1]}">${esc(pair[0])}</span>`;
    const loading = '<div class="text-sm text-slate-400 py-10 text-center"><i class="fa-solid fa-spinner fa-spin mr-1"></i>Đang tải...</div>';
    const empty = (msg) => `<div class="text-sm text-slate-500 py-12 text-center bg-white border border-dashed border-slate-300 rounded-2xl">${msg}</div>`;

    // ---------- Thông báo nhỏ (toast) ----------
    function toast(message, type = 'success') {
        const colors = { success: 'bg-emerald-600', error: 'bg-rose-600', info: 'bg-slate-800', warning: 'bg-amber-500' };
        const icons = { success: 'fa-circle-check', error: 'fa-circle-xmark', info: 'fa-circle-info', warning: 'fa-triangle-exclamation' };
        const el = document.createElement('div');
        el.className = `pointer-events-auto ${colors[type] || colors.info} text-white px-4 py-3 rounded-xl shadow-lg text-sm font-semibold flex items-start gap-2 transition-all duration-300`;
        el.innerHTML = `<i class="fa-solid ${icons[type] || icons.info} mt-0.5"></i><span>${esc(message)}</span>`;
        $('toastHost').appendChild(el);
        setTimeout(() => { el.style.opacity = '0'; el.style.transform = 'translateX(16px)'; }, 3200);
        setTimeout(() => el.remove(), 3600);
    }

    // ---------- Hộp thoại dùng chung ----------
    function openDialog(html, wide) {
        $('dialogBox').className = `bg-white rounded-2xl w-full ${wide ? 'max-w-3xl' : 'max-w-md'} shadow-2xl max-h-[92vh] overflow-y-auto`;
        $('dialogBox').innerHTML = html;
        $('dialog').classList.remove('hidden');
        const first = $('dialogBox').querySelector('input, select, textarea, button');
        if (first) setTimeout(() => first.focus(), 30);
    }
    function closeDialog() { $('dialog').classList.add('hidden'); $('dialogBox').innerHTML = ''; }
    window.closeDialog = closeDialog;
    $('dialog').addEventListener('click', (e) => { if (e.target.id === 'dialog') closeDialog(); });
    document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && !$('dialog').classList.contains('hidden')) closeDialog(); });

    function dialogFrame(title, bodyHtml, actionsHtml) {
        return `
            <div class="p-6">
                <div class="flex items-start justify-between gap-3 mb-4">
                    <h3 class="text-lg font-extrabold text-slate-900">${title}</h3>
                    <button type="button" onclick="closeDialog()" class="text-slate-400 hover:text-slate-700" aria-label="Đóng"><i class="fa-solid fa-xmark text-lg"></i></button>
                </div>
                ${bodyHtml}
                <div class="mt-6 flex justify-end gap-2">${actionsHtml}</div>
            </div>`;
    }
    const btnCancel = '<button type="button" onclick="closeDialog()" class="px-4 py-2.5 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 text-sm font-semibold">Hủy</button>';

    // Hộp xác nhận tự làm (không dùng confirm() của trình duyệt)
    function confirmBox(title, message, okLabel, onOk) {
        openDialog(dialogFrame(title, `<p class="text-sm text-slate-600 leading-relaxed">${message}</p>`,
            btnCancel + `<button type="button" id="confirmOk" class="px-4 py-2.5 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-sm font-bold">${okLabel}</button>`));
        $('confirmOk').onclick = async () => { $('confirmOk').disabled = true; await onOk(); };
    }

    // ---------- Gọi API ----------
    async function api(path, opts = {}) {
        const headers = { 'Authorization': 'Bearer ' + (localStorage.getItem(TOKEN_KEY) || '') };
        let body;
        if (opts.json !== undefined) { headers['Content-Type'] = 'application/json'; body = JSON.stringify(opts.json); }
        let res;
        try {
            res = await fetch(API + path, { method: opts.method || 'GET', headers, body });
        } catch (e) {
            throw new Error('Không kết nối được máy chủ.');
        }
        let data = null;
        try { data = await res.json(); } catch (e) {}
        if (res.status === 401 || res.status === 403) {
            showLogin(res.status === 403 ? (data && data.detail) || 'Bạn không có quyền vào khu vực quản trị' : 'Phiên đăng nhập đã hết hạn, vui lòng đăng nhập lại.');
            throw new Error('unauthorized');
        }
        if (!res.ok) {
            const msg = data && typeof data.detail === 'string' ? data.detail : `Có lỗi xảy ra (mã ${res.status})`;
            throw new Error(msg);
        }
        return data;
    }

    // ---------- Đăng nhập / Đăng xuất ----------
    function showLogin(message) {
        localStorage.removeItem(TOKEN_KEY);
        $('appView').classList.add('hidden');
        $('loginView').classList.remove('hidden');
        const err = $('loginError');
        if (message) { err.textContent = message; err.classList.remove('hidden'); } else err.classList.add('hidden');
    }

    function showApp(user) {
        $('loginView').classList.add('hidden');
        $('appView').classList.remove('hidden');
        $('userName').textContent = user.full_name || user.username;
        $('userInitial').textContent = (user.full_name || user.username || 'A').trim().charAt(0).toUpperCase();
        $('userRole').textContent = user.role === 'admin' ? 'Quản trị viên' : 'Kiểm duyệt viên';
        const view = (location.hash || '#overview').slice(1);
        switchView(['overview', 'reports', 'complaints', 'blacklist'].includes(view) ? view : 'overview');
    }

    window.dangXuat = function () {
        showLogin();
        toast('Đã đăng xuất', 'info');
    };

    $('loginForm').addEventListener('submit', async (e) => {
        e.preventDefault();
        const err = $('loginError');
        err.classList.add('hidden');
        const username = $('loginUsername').value.trim();
        const password = $('loginPassword').value;
        if (!username || !password) { err.textContent = 'Vui lòng nhập tên đăng nhập và mật khẩu.'; err.classList.remove('hidden'); return; }
        $('loginBtn').disabled = true;
        try {
            const res = await fetch(API + '/auth/login', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ username, password }) });
            const data = await res.json().catch(() => ({}));
            if (!res.ok) throw new Error(typeof data.detail === 'string' ? data.detail : 'Đăng nhập thất bại');
            if (!['admin', 'moderator'].includes(data.user && data.user.role)) throw new Error('Tài khoản này không có quyền quản trị');
            localStorage.setItem(TOKEN_KEY, data.access_token);
            $('loginPassword').value = '';
            showApp(data.user);
        } catch (ex) {
            err.textContent = ex.message;
            err.classList.remove('hidden');
        } finally {
            $('loginBtn').disabled = false;
        }
    });

    // ---------- Chuyển mục ----------
    function switchView(view) {
        document.querySelectorAll('.view').forEach(v => v.classList.toggle('hidden', v.id !== 'view-' + view));
        document.querySelectorAll('.nav-btn[data-view]').forEach(b => b.classList.toggle('active', b.dataset.view === view));
        history.replaceState(null, '', '#' + view);
        if (view === 'overview') loadOverview();
        if (view === 'reports') loadReports();
        if (view === 'complaints') loadComplaints();
        if (view === 'blacklist') loadBlacklist();
        refreshBadges();
    }
    document.querySelectorAll('.nav-btn[data-view]').forEach(b => b.addEventListener('click', () => switchView(b.dataset.view)));

    async function refreshBadges() {
        try {
            const s = await api('/admin/stats');
            setBadge('badgePending', s.pending);
            setBadge('badgeComplaints', s.complaints_pending);
            return s;
        } catch (e) { return null; }
    }
    function setBadge(id, n) {
        const el = $(id);
        el.textContent = n > 99 ? '99+' : n;
        el.classList.toggle('hidden', !n);
    }

    // ================= TỔNG QUAN =================
    let chart7d = null;
    async function loadOverview() {
        $('statCards').innerHTML = loading;
        let s;
        try { s = await api('/admin/stats'); } catch (e) { if (e.message !== 'unauthorized') $('statCards').innerHTML = empty(esc(e.message)); return; }
        const cards = [
            ['Chờ duyệt', s.pending, 'fa-hourglass-half', 'text-amber-600 bg-amber-50', 'reports'],
            ['Đã duyệt', s.approved, 'fa-circle-check', 'text-emerald-600 bg-emerald-50', 'reports'],
            ['Từ chối', s.rejected, 'fa-circle-xmark', 'text-rose-600 bg-rose-50', 'reports'],
            ['Tổng danh sách đen', s.blacklist_total, 'fa-ban', 'text-cyan-700 bg-cyan-50', 'blacklist']
        ];
        $('statCards').innerHTML = cards.map(([label, n, icon, cls, view]) => `
            <button type="button" data-goto="${view}" class="text-left bg-white border border-slate-200 rounded-2xl p-4 sm:p-5 shadow-sm hover:border-cyan-300 transition-colors">
                <div class="flex items-center justify-between">
                    <span class="text-xs sm:text-sm font-semibold text-slate-500">${label}</span>
                    <span class="w-9 h-9 rounded-xl flex items-center justify-center ${cls}"><i class="fa-solid ${icon}"></i></span>
                </div>
                <div class="text-2xl sm:text-3xl font-extrabold text-slate-900 mt-2 tabular-nums">${Number(n || 0).toLocaleString('vi-VN')}</div>
            </button>`).join('');
        $('statCards').querySelectorAll('[data-goto]').forEach(b => b.addEventListener('click', () => switchView(b.dataset.goto)));

        const labels = s.reports_7_days.map(d => d.date), values = s.reports_7_days.map(d => d.count);
        if (window.Chart) {
            if (chart7d) chart7d.destroy();
            chart7d = new Chart($('chart7d'), {
                type: 'bar',
                data: { labels, datasets: [{ label: 'Báo cáo mới', data: values, backgroundColor: '#06b6d4', borderRadius: 6, maxBarThickness: 36 }] },
                options: {
                    responsive: true, maintainAspectRatio: false,
                    plugins: { legend: { display: false } },
                    scales: { y: { beginAtZero: true, ticks: { precision: 0, color: '#64748b' }, grid: { color: '#f1f5f9' } }, x: { ticks: { color: '#64748b' }, grid: { display: false } } }
                }
            });
        }

        const rows = (obj, labelFn) => {
            const entries = Object.entries(obj || {}).sort((a, b) => b[1] - a[1]);
            return entries.length ? `<div class="divide-y divide-slate-100">${entries.map(([k, n]) => `
                <div class="flex items-center justify-between py-2 text-sm">${labelFn(k)}<span class="font-bold tabular-nums text-slate-800">${Number(n).toLocaleString('vi-VN')}</span></div>`).join('')}</div>`
                : '<p class="text-sm text-slate-400">Chưa có dữ liệu</p>';
        };
        $('nguonTable').innerHTML = rows(s.blacklist_by_nguon, k => badge(NGUON[k] || [k, 'bg-slate-100 text-slate-600 border-slate-200']));
        $('typeTable').innerHTML = rows(s.blacklist_by_type, k => `<span class="text-slate-600"><i class="fa-solid ${(LOAI[k] || ['', 'fa-circle'])[1]} w-5 text-slate-400"></i>${esc((LOAI[k] || [k])[0])}</span>`);
        setBadge('badgePending', s.pending);
        setBadge('badgeComplaints', s.complaints_pending);
    }

    // ================= ẢNH BẰNG CHỨNG (chỉ admin) =================
    const anhCache = {};
    async function anhBangChung(ten) {
        if (anhCache[ten]) return anhCache[ten];
        const res = await fetch(API + '/admin/evidence/' + encodeURIComponent(ten), { headers: { 'Authorization': 'Bearer ' + (localStorage.getItem(TOKEN_KEY) || '') } });
        if (!res.ok) throw new Error('Không tải được ảnh');
        anhCache[ten] = URL.createObjectURL(await res.blob());
        return anhCache[ten];
    }
    function anhHtml(list) {
        if (!list || !list.length) return '';
        return `<div class="mt-3 flex flex-wrap gap-2">${list.map(t => `
            <button type="button" data-anh="${esc(t)}" class="ev-img w-20 h-20 rounded-xl border border-slate-200 bg-slate-100 overflow-hidden animate-pulse flex items-center justify-center text-slate-400" aria-label="Xem ảnh bằng chứng"></button>`).join('')}</div>`;
    }
    function napAnh(root) {
        root.querySelectorAll('.ev-img').forEach(async (b) => {
            try {
                const url = await anhBangChung(b.dataset.anh);
                b.classList.remove('animate-pulse');
                b.innerHTML = `<img src="${url}" alt="Ảnh bằng chứng" class="w-full h-full object-cover">`;
                b.addEventListener('click', () => openDialog(`
                    <div class="p-4">
                        <img src="${url}" alt="Ảnh bằng chứng" class="w-full rounded-xl border border-slate-200">
                        <div class="mt-3 flex justify-end"><button type="button" onclick="closeDialog()" class="px-4 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 text-sm font-semibold">Đóng</button></div>
                    </div>`, true));
            } catch (e) {
                b.classList.remove('animate-pulse');
                b.innerHTML = '<i class="fa-solid fa-eye-slash"></i>';
                b.title = 'Không tải được ảnh';
            }
        });
    }

    // ================= DUYỆT BÁO CÁO =================
    const rep = { status: 'pending', q: '', page: 1, pageSize: 20 };
    document.querySelectorAll('#view-reports .rep-tab').forEach(t => t.addEventListener('click', () => { rep.status = t.dataset.status; rep.page = 1; loadReports(); }));
    let repTimer = null;
    $('repSearch').addEventListener('input', (e) => { clearTimeout(repTimer); repTimer = setTimeout(() => { rep.q = e.target.value.trim(); rep.page = 1; loadReports(); }, 350); });

    function pager(total, page, pageSize, onGo) {
        const pages = Math.max(1, Math.ceil(total / pageSize));
        if (pages <= 1) return '';
        const id = 'pg' + Math.random().toString(36).slice(2, 8);
        setTimeout(() => {
            document.querySelectorAll(`[data-pg="${id}"]`).forEach(b => b.addEventListener('click', () => onGo(Number(b.dataset.p))));
        });
        const btn = (p, label, disabled) => `<button type="button" data-pg="${id}" data-p="${p}" ${disabled ? 'disabled' : ''} class="px-3 py-1.5 rounded-lg border border-slate-300 bg-white text-sm font-semibold disabled:opacity-40 hover:border-cyan-500">${label}</button>`;
        return `<div class="flex items-center justify-between gap-3 text-sm text-slate-500">
            <span>Trang ${page} / ${pages} · ${total.toLocaleString('vi-VN')} mục</span>
            <div class="flex gap-2">${btn(page - 1, '<i class="fa-solid fa-chevron-left"></i>', page <= 1)}${btn(page + 1, '<i class="fa-solid fa-chevron-right"></i>', page >= pages)}</div>
        </div>`;
    }

    function reportCard(r) {
        const st = TRANG_THAI[r.status] || ['?', 'bg-slate-100 text-slate-600 border-slate-200'];
        const objs = (r.trung_khop || []).map(t => `
            <div class="flex flex-wrap items-center gap-2 text-sm">
                <i class="fa-solid ${(LOAI[t.type] || ['', 'fa-circle'])[1]} w-4 text-slate-400"></i>
                <span class="font-mono font-semibold text-slate-800 break-all">${esc(t.value)}</span>
                ${t.bank_name ? `<span class="text-xs text-slate-500">(${esc(t.bank_name)})</span>` : ''}
                ${t.in_blacklist
                    ? `<span class="px-2 py-0.5 rounded-md text-[11px] font-bold bg-slate-900 text-white"><i class="fa-solid fa-ban mr-1"></i>Đã có trong danh sách đen · ${t.report_count} lượt</span>`
                    : '<span class="px-2 py-0.5 rounded-md text-[11px] font-bold bg-cyan-50 text-cyan-700 border border-cyan-200">Mới</span>'}
            </div>`).join('');
        const actions = [];
        if (r.status !== 'approved') actions.push(`<button type="button" data-act="approve" class="px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold"><i class="fa-solid fa-check mr-1"></i>Duyệt</button>`);
        if (r.status !== 'rejected') actions.push(`<button type="button" data-act="reject" class="px-3 py-1.5 rounded-lg bg-white border border-slate-300 hover:border-rose-400 text-slate-700 text-xs font-bold"><i class="fa-solid fa-ban mr-1"></i>Từ chối</button>`);
        actions.push(`<button type="button" data-act="delete" class="px-3 py-1.5 rounded-lg text-rose-600 hover:bg-rose-50 text-xs font-bold"><i class="fa-solid fa-trash mr-1"></i>Xóa</button>`);
        const raw = r.raw_content && r.raw_content !== r.redacted_content;
        return `
            <article data-id="${r.id}" class="bg-white border border-slate-200 rounded-2xl p-5 shadow-sm transition-all">
                <div class="flex flex-wrap items-center gap-2 text-xs text-slate-500 mb-2">
                    ${badge(st)}
                    <span class="px-2 py-0.5 rounded-md bg-slate-100 text-slate-700 font-semibold">${esc(HINH_THUC[r.scam_type] || r.scam_type)}</span>
                    ${badge(NGUON[r.nguon] || [r.nguon, 'bg-slate-100 text-slate-600 border-slate-200'])}
                    <span><i class="fa-regular fa-clock mr-1"></i>${fmtDate(r.created_at)}</span>
                    <span>· ${r.user_id ? 'Thành viên #' + Number(r.user_id) : 'Ẩn danh'}</span>
                </div>
                <h3 class="font-bold text-slate-900">${esc(r.title)}</h3>
                <p class="rep-text text-sm text-slate-600 mt-1.5 whitespace-pre-line">${esc(r.redacted_content)}</p>
                ${raw ? `<button type="button" data-act="raw" class="mt-1 text-xs font-semibold text-cyan-700 hover:underline"><i class="fa-solid fa-eye mr-1"></i>Xem bản gốc</button>
                <p class="rep-raw hidden mt-2 text-sm text-slate-700 whitespace-pre-line bg-amber-50 border border-amber-200 rounded-lg p-3"><span class="block text-[11px] font-bold text-amber-700 mb-1">BẢN GỐC (chỉ quản trị viên thấy, chưa che thông tin cá nhân)</span>${esc(r.raw_content)}</p>` : ''}
                ${anhHtml(r.anh)}
                ${r.email_nguoi_bao ? `<p class="mt-3 text-xs text-slate-500"><i class="fa-regular fa-envelope mr-1"></i>Email người báo cáo: <strong class="text-slate-700">${esc(r.email_nguoi_bao)}</strong></p>` : ''}
                ${objs ? `<div class="mt-3 space-y-1.5 p-3 rounded-xl bg-slate-50 border border-slate-100">${objs}</div>` : '<p class="mt-3 text-xs text-slate-400">Báo cáo không kèm SĐT / STK / link.</p>'}
                ${r.loss_amount ? `<p class="mt-2 text-xs text-slate-500"><i class="fa-solid fa-money-bill-wave mr-1 text-amber-600"></i>Thiệt hại: <strong class="text-slate-700">${esc(r.loss_amount)}</strong></p>` : ''}
                ${r.moderation_notes ? `<p class="mt-2 text-xs text-slate-500"><i class="fa-regular fa-note-sticky mr-1"></i>Ghi chú: ${esc(r.moderation_notes)}</p>` : ''}
                <div class="mt-4 flex flex-wrap gap-2 justify-end">${actions.join('')}</div>
            </article>`;
    }

    async function loadReports() {
        document.querySelectorAll('#view-reports .rep-tab').forEach(t => t.classList.toggle('active', t.dataset.status === rep.status));
        $('repList').innerHTML = loading;
        $('repPager').innerHTML = '';
        let res;
        const params = new URLSearchParams({ status: rep.status, page: rep.page, page_size: rep.pageSize });
        if (rep.q) params.set('q', rep.q);
        try { res = await api('/admin/reports?' + params); } catch (e) { if (e.message !== 'unauthorized') $('repList').innerHTML = empty(esc(e.message)); return; }
        const byId = Object.fromEntries(res.items.map(r => [r.id, r]));
        $('repList').innerHTML = res.items.length ? res.items.map(reportCard).join('')
            : empty(rep.status === 'pending' ? '<i class="fa-solid fa-circle-check text-emerald-500 mr-1"></i>Không còn báo cáo nào chờ duyệt.' : 'Không có báo cáo phù hợp.');
        $('repPager').innerHTML = pager(res.total, res.page, res.page_size, (p) => { rep.page = p; loadReports(); });
        napAnh($('repList'));
        $('repList').querySelectorAll('article').forEach(card => {
            const r = byId[card.dataset.id];
            card.querySelectorAll('[data-act]').forEach(b => b.addEventListener('click', () => {
                const act = b.dataset.act;
                if (act === 'raw') {
                    const box = card.querySelector('.rep-raw');
                    box.classList.toggle('hidden');
                    b.innerHTML = box.classList.contains('hidden') ? '<i class="fa-solid fa-eye mr-1"></i>Xem bản gốc' : '<i class="fa-solid fa-eye-slash mr-1"></i>Ẩn bản gốc';
                }
                if (act === 'approve') dialogApprove(r, card);
                if (act === 'reject') dialogReject(r, card);
                if (act === 'delete') confirmBox('Xóa báo cáo?', `Báo cáo "<strong>${esc(r.title)}</strong>" sẽ bị xóa vĩnh viễn. Chỉ nên xóa báo cáo rác (spam).`, 'Xóa vĩnh viễn', async () => {
                    try { await api(`/admin/reports/${r.id}`, { method: 'DELETE' }); closeDialog(); toast('Đã xóa báo cáo'); removeCard(card); }
                    catch (e) { closeDialog(); if (e.message !== 'unauthorized') toast(e.message, 'error'); }
                });
            }));
        });
    }

    // Thẻ biến mất nếu không còn thuộc tab đang xem
    function removeCard(card, newStatus) {
        refreshBadges();
        if (newStatus && (rep.status === 'all' || rep.status === newStatus)) { loadReports(); return; }
        card.classList.add('fade-out');
        setTimeout(() => { card.remove(); if (!$('repList').querySelector('article')) loadReports(); }, 320);
    }

    function dialogApprove(r, card) {
        const hasObjs = (r.trung_khop || []).length > 0;
        const gop = (r.trung_khop || []).filter(t => t.in_blacklist).length;
        openDialog(dialogFrame('Duyệt báo cáo', `
            <p class="text-sm text-slate-600 mb-4">${esc(r.title)}</p>
            <label for="apSeverity" class="text-xs font-semibold text-slate-600 block mb-1">Mức độ nghiêm trọng</label>
            <select id="apSeverity" class="w-full bg-slate-50 border border-slate-300 rounded-xl px-3 py-2.5 text-sm mb-3">
                <option value="critical">Nghiêm trọng</option><option value="high" selected>Cao</option><option value="medium">Trung bình</option><option value="low">Thấp</option>
            </select>
            <label class="flex items-start gap-2 text-sm text-slate-700 mb-3 ${hasObjs ? '' : 'opacity-50'}">
                <input id="apAdd" type="checkbox" ${hasObjs ? 'checked' : 'disabled'} class="mt-1 accent-cyan-600">
                <span>Thêm vào danh sách đen${hasObjs ? (gop ? ` <span class="text-xs text-slate-500">(${gop} đối tượng đã có sẽ được cộng thêm 1 lượt, không tạo dòng mới)</span>` : '') : ' <span class="text-xs text-slate-500">(báo cáo không kèm SĐT / STK / link)</span>'}</span>
            </label>
            <label for="apNote" class="text-xs font-semibold text-slate-600 block mb-1">Ghi chú (không bắt buộc)</label>
            <textarea id="apNote" rows="2" maxlength="1000" class="w-full bg-slate-50 border border-slate-300 rounded-xl px-3 py-2.5 text-sm"></textarea>`,
            btnCancel + '<button type="button" id="apOk" class="px-4 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-sm font-bold"><i class="fa-solid fa-check mr-1"></i>Duyệt</button>'));
        $('apOk').onclick = async () => {
            $('apOk').disabled = true;
            try {
                const res = await api(`/admin/reports/${r.id}/approve`, { method: 'POST', json: {
                    severity: $('apSeverity').value, them_vao_danh_sach_den: $('apAdd').checked, ghi_chu: $('apNote').value.trim() || null
                } });
                closeDialog();
                const extra = (res.them_moi || res.gop) ? ` (thêm mới ${res.them_moi}, cộng lượt ${res.gop})` : '';
                toast('Đã duyệt báo cáo' + extra);
                removeCard(card, 'approved');
            } catch (e) { $('apOk').disabled = false; if (e.message !== 'unauthorized') toast(e.message, 'error'); }
        };
    }

    function dialogReject(r, card) {
        const warn = r.status === 'approved' ? '<p class="text-xs text-amber-700 bg-amber-50 border border-amber-200 rounded-lg p-2.5 mb-3">Báo cáo này đã được duyệt: từ chối sẽ trừ lại 1 lượt của các đối tượng trong danh sách đen (dòng do người dùng báo cáo về 0 lượt sẽ bị xóa).</p>' : '';
        openDialog(dialogFrame('Từ chối báo cáo', `
            ${warn}
            <p class="text-sm text-slate-600 mb-3">${esc(r.title)}</p>
            <label for="rjNote" class="text-xs font-semibold text-slate-600 block mb-1">Lý do từ chối</label>
            <textarea id="rjNote" rows="3" maxlength="1000" placeholder="VD: Nội dung không đủ căn cứ, trùng lặp, quảng cáo..." class="w-full bg-slate-50 border border-slate-300 rounded-xl px-3 py-2.5 text-sm"></textarea>`,
            btnCancel + '<button type="button" id="rjOk" class="px-4 py-2.5 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-sm font-bold"><i class="fa-solid fa-ban mr-1"></i>Từ chối</button>'));
        $('rjOk').onclick = async () => {
            $('rjOk').disabled = true;
            try {
                const res = await api(`/admin/reports/${r.id}/reject`, { method: 'POST', json: { ghi_chu: $('rjNote').value.trim() || null } });
                closeDialog();
                toast('Đã từ chối báo cáo' + (res.tru_luot ? ` (trừ ${res.tru_luot} lượt trong danh sách đen)` : ''));
                removeCard(card, 'rejected');
            } catch (e) { $('rjOk').disabled = false; if (e.message !== 'unauthorized') toast(e.message, 'error'); }
        };
    }

    // ================= KHIẾU NẠI (trang /khieu-nai) =================
    const KN_STATUS = {
        pending: ['Chờ xử lý', 'bg-amber-50 text-amber-700 border-amber-200'],
        accepted: ['Đã chấp nhận', 'bg-emerald-50 text-emerald-700 border-emerald-200'],
        rejected: ['Đã từ chối', 'bg-rose-50 text-rose-700 border-rose-200']
    };
    const KN_KET_QUA = { xoa_khoi_danh_sach_den: 'Đã xóa khỏi danh sách đen', ha_muc_do: 'Đã hạ mức độ', giu_nguyen: 'Giữ nguyên đánh giá' };
    const VAI_TRO = { chu_so_huu: ['Chủ sở hữu', 'fa-id-badge'], nguoi_dung: ['Người dùng', 'fa-user-check'] };
    const cp = { status: 'pending', q: '', page: 1, pageSize: 20 };
    document.querySelectorAll('#view-complaints .cp-tab').forEach(t => t.addEventListener('click', () => { cp.status = t.dataset.status; cp.page = 1; loadComplaints(); }));
    let cpTimer = null;
    $('cpSearch').addEventListener('input', (e) => { clearTimeout(cpTimer); cpTimer = setTimeout(() => { cp.q = e.target.value.trim(); cp.page = 1; loadComplaints(); }, 350); });

    function complaintCard(k) {
        const st = KN_STATUS[k.status] || [k.status, 'bg-slate-100 text-slate-600 border-slate-200'];
        const vt = VAI_TRO[k.vai_tro] || [k.vai_tro, 'fa-user'];
        const b = k.danh_sach_den;
        const sev = b ? (MUC_DO[b.severity] || MUC_DO.high) : null;
        const blPanel = b ? `
            <div class="rounded-xl border border-rose-200 bg-rose-50/60 p-4">
                <div class="text-xs font-extrabold text-rose-700 uppercase tracking-wide mb-2"><i class="fa-solid fa-ban mr-1"></i>Đang có trong danh sách đen</div>
                <div class="flex flex-wrap items-center gap-2 text-xs">
                    ${badge(NGUON[b.nguon] || [b.nguon, 'bg-slate-100 text-slate-600 border-slate-200'])}
                    <span class="whitespace-nowrap px-2 py-0.5 rounded-md font-bold ${sev[1]}">${sev[0]}</span>
                    <span class="font-bold text-slate-700">${Number(b.report_count).toLocaleString('vi-VN')} lượt báo cáo</span>
                </div>
                ${b.reason ? `<p class="text-xs text-slate-600 mt-2">${esc(b.reason)}</p>` : ''}
                <p class="text-[11px] text-slate-500 mt-2">Báo cáo người dùng: ${Number(k.bao_cao_da_duyet)} đã duyệt · ${Number(k.bao_cao_cho_duyet)} chờ duyệt</p>
            </div>` : `
            <div class="rounded-xl border border-slate-200 bg-slate-50 p-4 text-xs text-slate-500">
                <i class="fa-solid fa-circle-info mr-1"></i>Đối tượng hiện không có trong danh sách đen.
                <p class="mt-1">Báo cáo người dùng: ${Number(k.bao_cao_da_duyet)} đã duyệt · ${Number(k.bao_cao_cho_duyet)} chờ duyệt</p>
            </div>`;
        const actions = k.status === 'pending' ? `
            <div class="mt-4 pt-4 border-t border-slate-100 flex flex-wrap gap-2 justify-end">
                <button type="button" data-act="reject" class="px-3 py-1.5 rounded-lg bg-white border border-rose-200 text-rose-600 hover:bg-rose-50 text-xs font-bold"><i class="fa-solid fa-xmark mr-1"></i>Từ chối</button>
                <button type="button" data-act="accept" class="px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold"><i class="fa-solid fa-check mr-1"></i>Chấp nhận</button>
            </div>` : `
            <p class="mt-4 pt-3 border-t border-slate-100 text-xs text-slate-500"><i class="fa-solid fa-gavel mr-1"></i>Kết quả: <strong class="text-slate-700">${esc(KN_KET_QUA[k.ket_qua] || k.ket_qua || '')}</strong>${k.ghi_chu_admin ? ` · Ghi chú: ${esc(k.ghi_chu_admin)}` : ''}</p>`;
        return `
            <article data-id="${k.id}" class="bg-white border border-slate-200 rounded-2xl p-5 shadow-sm">
                <div class="flex items-start justify-between gap-3">
                    <div class="min-w-0">
                        <div class="flex flex-wrap items-center gap-2">
                            <i class="fa-solid ${(LOAI[k.loai === 'url' ? 'domain' : k.loai] || ['', 'fa-circle'])[1]} text-slate-400"></i>
                            <span class="font-mono font-extrabold text-slate-900 break-all">${esc(k.gia_tri)}</span>
                            <span class="text-xs text-slate-400">${esc((LOAI[k.loai] || [k.loai])[0])}</span>
                        </div>
                        <div class="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-slate-500 mt-1.5">
                            <span>#${Number(k.id)}</span>
                            <span><i class="fa-solid ${vt[1]} mr-1"></i>${vt[0]}</span>
                            <span><i class="fa-regular fa-envelope mr-1"></i>${esc(k.email)}</span>
                            <span><i class="fa-regular fa-clock mr-1"></i>${fmtDate(k.created_at)}</span>
                        </div>
                    </div>
                    ${badge(st)}
                </div>
                <div class="mt-4 grid grid-cols-1 lg:grid-cols-5 gap-4">
                    <div class="lg:col-span-3">
                        <p class="text-sm text-slate-700 whitespace-pre-line bg-slate-50 border border-slate-100 rounded-xl p-3">${esc(k.ly_do)}</p>
                        ${anhHtml(k.anh)}
                    </div>
                    <div class="lg:col-span-2">${blPanel}</div>
                </div>
                ${actions}
            </article>`;
    }

    async function loadComplaints() {
        document.querySelectorAll('#view-complaints .cp-tab').forEach(t => t.classList.toggle('active', t.dataset.status === cp.status));
        $('cpList').innerHTML = loading;
        $('cpPager').innerHTML = '';
        const params = new URLSearchParams({ status: cp.status, page: cp.page, page_size: cp.pageSize });
        if (cp.q) params.set('q', cp.q);
        let res;
        try { res = await api('/admin/complaints?' + params); } catch (e) { if (e.message !== 'unauthorized') $('cpList').innerHTML = empty(esc(e.message)); return; }
        const byId = Object.fromEntries(res.items.map(k => [k.id, k]));
        $('cpList').innerHTML = res.items.length ? res.items.map(complaintCard).join('')
            : empty(cp.status === 'pending' ? '<i class="fa-solid fa-circle-check text-emerald-500 mr-1"></i>Không còn khiếu nại nào chờ xử lý.' : 'Không có khiếu nại phù hợp.');
        $('cpPager').innerHTML = pager(res.total, res.page, res.page_size, (p) => { cp.page = p; loadComplaints(); });
        napAnh($('cpList'));
        $('cpList').querySelectorAll('article').forEach(card => {
            const k = byId[card.dataset.id];
            card.querySelectorAll('[data-act]').forEach(btn => btn.addEventListener('click', () => {
                if (btn.dataset.act === 'accept') dialogAcceptComplaint(k);
                else dialogRejectComplaint(k);
            }));
        });
    }

    function dialogAcceptComplaint(k) {
        const coDsd = !!k.danh_sach_den;
        openDialog(dialogFrame('Chấp nhận khiếu nại', `
            <p class="text-sm text-slate-600 mb-4"><span class="font-mono font-bold text-slate-900">${esc(k.gia_tri)}</span></p>
            <fieldset class="space-y-2">
                <legend class="text-xs font-semibold text-slate-600 mb-2">Cách xử lý</legend>
                <label class="flex items-start gap-2 p-3 rounded-xl border border-slate-200 cursor-pointer has-[:checked]:border-emerald-500 has-[:checked]:bg-emerald-50">
                    <input type="radio" name="knCach" value="xoa" checked class="mt-1 accent-emerald-600">
                    <span class="text-sm"><strong>Xóa khỏi danh sách đen</strong><span class="block text-xs text-slate-500">Đồng thời từ chối ${Number(k.bao_cao_cho_duyet)} báo cáo đang chờ duyệt cùng giá trị.</span></span>
                </label>
                <label class="flex items-start gap-2 p-3 rounded-xl border border-slate-200 cursor-pointer has-[:checked]:border-emerald-500 has-[:checked]:bg-emerald-50 ${coDsd ? '' : 'opacity-50'}">
                    <input type="radio" name="knCach" value="ha_muc" ${coDsd ? '' : 'disabled'} class="mt-1 accent-emerald-600">
                    <span class="text-sm flex-1"><strong>Hạ mức độ</strong><span class="block text-xs text-slate-500">Giữ trong danh sách đen, chỉ đổi mức độ cảnh báo.</span>
                        <select id="knMuc" class="mt-2 w-full bg-white border border-slate-300 rounded-lg px-2 py-1.5 text-sm" ${coDsd ? '' : 'disabled'}>
                            <option value="low" selected>Thấp</option><option value="medium">Trung bình</option><option value="high">Cao</option>
                        </select>
                    </span>
                </label>
            </fieldset>
            <label for="knNote" class="text-xs font-semibold text-slate-600 block mt-4 mb-1">Ghi chú (gửi kèm kết quả cho người khiếu nại)</label>
            <textarea id="knNote" rows="2" maxlength="1000" class="w-full bg-slate-50 border border-slate-300 rounded-xl px-3 py-2.5 text-sm"></textarea>`,
            btnCancel + '<button type="button" id="knOk" class="px-4 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-sm font-bold"><i class="fa-solid fa-check mr-1"></i>Chấp nhận</button>'));
        $('knOk').onclick = async () => {
            $('knOk').disabled = true;
            const cach = document.querySelector('input[name="knCach"]:checked').value;
            try {
                const res = await api(`/admin/complaints/${k.id}/accept`, { method: 'POST', json: { cach, muc_do: $('knMuc').value, ghi_chu: $('knNote').value.trim() || null } });
                closeDialog();
                toast(cach === 'xoa' ? `Đã xóa khỏi danh sách đen${res.bao_cao_bi_tu_choi ? ` và từ chối ${res.bao_cao_bi_tu_choi} báo cáo chờ duyệt` : ''}` : 'Đã hạ mức độ cảnh báo');
                loadComplaints(); refreshBadges();
            } catch (e) { $('knOk').disabled = false; if (e.message !== 'unauthorized') toast(e.message, 'error'); }
        };
    }

    function dialogRejectComplaint(k) {
        openDialog(dialogFrame('Từ chối khiếu nại', `
            <p class="text-sm text-slate-600 mb-3">Giữ nguyên đánh giá hiện tại cho <span class="font-mono font-bold text-slate-900">${esc(k.gia_tri)}</span>.</p>
            <label for="knRj" class="text-xs font-semibold text-slate-600 block mb-1">Lý do từ chối</label>
            <textarea id="knRj" rows="3" maxlength="1000" placeholder="VD: Bằng chứng chưa đủ, đối tượng vẫn có nhiều báo cáo đã xác minh..." class="w-full bg-slate-50 border border-slate-300 rounded-xl px-3 py-2.5 text-sm"></textarea>`,
            btnCancel + '<button type="button" id="knRjOk" class="px-4 py-2.5 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-sm font-bold"><i class="fa-solid fa-xmark mr-1"></i>Từ chối</button>'));
        $('knRjOk').onclick = async () => {
            $('knRjOk').disabled = true;
            try {
                await api(`/admin/complaints/${k.id}/reject`, { method: 'POST', json: { ghi_chu: $('knRj').value.trim() || null } });
                closeDialog(); toast('Đã từ chối khiếu nại, giữ nguyên đánh giá'); loadComplaints(); refreshBadges();
            } catch (e) { $('knRjOk').disabled = false; if (e.message !== 'unauthorized') toast(e.message, 'error'); }
        };
    }

    // ================= DANH SÁCH ĐEN =================
    const bl = { nguon: '', type: '', q: '', page: 1, pageSize: 50 };
    $('blNguon').innerHTML += Object.entries(NGUON).map(([k, v]) => `<option value="${k}">${v[0]}</option>`).join('');
    $('blNguon').addEventListener('change', (e) => { bl.nguon = e.target.value; bl.page = 1; loadBlacklist(); });
    $('blType').addEventListener('change', (e) => { bl.type = e.target.value; bl.page = 1; loadBlacklist(); });
    let blTimer = null;
    $('blSearch').addEventListener('input', (e) => { clearTimeout(blTimer); blTimer = setTimeout(() => { bl.q = e.target.value.trim(); bl.page = 1; loadBlacklist(); }, 350); });

    let blItems = {};
    async function loadBlacklist() {
        $('blBody').innerHTML = `<tr><td colspan="7">${loading}</td></tr>`;
        $('blPager').innerHTML = '';
        const params = new URLSearchParams({ page: bl.page, page_size: bl.pageSize });
        if (bl.nguon) params.set('nguon', bl.nguon);
        if (bl.type) params.set('type', bl.type);
        if (bl.q) params.set('q', bl.q);
        let res;
        try { res = await api('/admin/blacklist?' + params); } catch (e) { if (e.message !== 'unauthorized') $('blBody').innerHTML = `<tr><td colspan="7">${empty(esc(e.message))}</td></tr>`; return; }
        $('blTotal').textContent = `${res.total.toLocaleString('vi-VN')} đối tượng`;
        blItems = Object.fromEntries(res.items.map(b => [b.id, b]));
        $('blBody').innerHTML = res.items.length ? res.items.map(b => {
            const sev = MUC_DO[b.severity] || MUC_DO.high;
            return `
            <tr class="hover:bg-slate-50 align-top">
                <td class="px-4 py-3 max-w-xs">
                    <div class="font-mono font-semibold text-slate-900 break-all">${esc(b.value)}</div>
                    ${b.bank_name || b.owner_name ? `<div class="text-xs text-slate-500">${esc([b.bank_name, b.owner_name].filter(Boolean).join(' · '))}</div>` : ''}
                    ${b.reason ? `<div class="text-xs text-slate-400 line-clamp-2" title="${esc(b.reason)}">${esc(b.reason)}</div>` : ''}
                </td>
                <td class="px-4 py-3 text-slate-600 whitespace-nowrap"><i class="fa-solid ${(LOAI[b.type] || ['', 'fa-circle'])[1]} w-4 text-slate-400"></i> ${esc((LOAI[b.type] || [b.type])[0])}</td>
                <td class="px-4 py-3">${badge(NGUON[b.nguon] || [b.nguon, 'bg-slate-100 text-slate-600 border-slate-200'])}</td>
                <td class="px-4 py-3 text-right font-bold tabular-nums text-slate-800">${Number(b.report_count).toLocaleString('vi-VN')}</td>
                <td class="px-4 py-3"><span class="whitespace-nowrap px-2 py-0.5 rounded-md text-[11px] font-bold ${sev[1]}">${sev[0]}</span></td>
                <td class="px-4 py-3 text-xs text-slate-500 whitespace-nowrap">${fmtDate(b.created_at)}</td>
                <td class="px-4 py-3 text-right whitespace-nowrap">
                    <button type="button" data-edit="${b.id}" title="Sửa" aria-label="Sửa" class="w-8 h-8 rounded-lg text-slate-500 hover:text-cyan-700 hover:bg-cyan-50"><i class="fa-solid fa-pen"></i></button>
                    <button type="button" data-del="${b.id}" title="Xóa" aria-label="Xóa" class="w-8 h-8 rounded-lg text-slate-500 hover:text-rose-600 hover:bg-rose-50"><i class="fa-solid fa-trash"></i></button>
                </td>
            </tr>`;
        }).join('') : `<tr><td colspan="7" class="px-4 py-12 text-center text-sm text-slate-500">Không có đối tượng phù hợp.</td></tr>`;
        $('blPager').innerHTML = pager(res.total, res.page, res.page_size, (p) => { bl.page = p; loadBlacklist(); });
        $('blBody').querySelectorAll('[data-edit]').forEach(b => b.addEventListener('click', () => moFormSua(blItems[b.dataset.edit])));
        $('blBody').querySelectorAll('[data-del]').forEach(b => b.addEventListener('click', () => {
            const it = blItems[b.dataset.del];
            confirmBox('Xóa khỏi danh sách đen?', `<span class="font-mono font-bold">${esc(it.value)}</span> sẽ không còn bị cảnh báo khi người dùng kiểm tra. Chỉ xóa khi đã xác minh bị báo nhầm.`, 'Xóa', async () => {
                try { await api(`/admin/blacklist/${it.id}`, { method: 'DELETE' }); closeDialog(); toast('Đã xóa khỏi danh sách đen'); loadBlacklist(); }
                catch (e) { closeDialog(); if (e.message !== 'unauthorized') toast(e.message, 'error'); }
            });
        }));
    }

    const inputCls = 'w-full bg-slate-50 border border-slate-300 rounded-xl px-3 py-2.5 text-sm focus:outline-none focus:border-cyan-500';
    const severitySelect = (id, val) => `<select id="${id}" class="${inputCls}">${Object.entries(MUC_DO).map(([k, v]) => `<option value="${k}" ${k === val ? 'selected' : ''}>${v[0]}</option>`).join('')}</select>`;

    window.moFormThem = function () {
        openDialog(dialogFrame('Thêm vào danh sách đen', `
            <div class="space-y-3">
                <div><label for="fType" class="text-xs font-semibold text-slate-600 block mb-1">Loại</label>
                    <select id="fType" class="${inputCls}"><option value="phone">Số điện thoại</option><option value="bank_account">Tài khoản ngân hàng</option><option value="domain">Tên miền / Đường link</option></select></div>
                <div><label for="fValue" class="text-xs font-semibold text-slate-600 block mb-1">Giá trị *</label><input id="fValue" maxlength="255" class="${inputCls} font-mono" placeholder="VD: 0912345678, 1029384756, abc-xyz.top"></div>
                <div class="grid grid-cols-2 gap-3">
                    <div><label for="fBank" class="text-xs font-semibold text-slate-600 block mb-1">Ngân hàng</label><input id="fBank" maxlength="100" class="${inputCls}"></div>
                    <div><label for="fOwner" class="text-xs font-semibold text-slate-600 block mb-1">Chủ tài khoản</label><input id="fOwner" maxlength="100" class="${inputCls}"></div>
                </div>
                <div><label for="fReason" class="text-xs font-semibold text-slate-600 block mb-1">Lý do / hành vi</label><textarea id="fReason" rows="2" maxlength="2000" class="${inputCls}"></textarea></div>
                <div><label for="fSeverity" class="text-xs font-semibold text-slate-600 block mb-1">Mức độ</label>${severitySelect('fSeverity', 'high')}</div>
                <p class="text-xs text-slate-500">Nếu đối tượng đã có, hệ thống sẽ cộng thêm 1 lượt thay vì tạo dòng mới.</p>
            </div>`,
            btnCancel + '<button type="button" id="fOk" class="px-4 py-2.5 rounded-xl bg-gradient-to-r from-cyan-500 to-blue-600 text-white text-sm font-bold">Thêm</button>'));
        $('fOk').onclick = async () => {
            const value = $('fValue').value.trim();
            if (!value) { toast('Vui lòng nhập giá trị', 'warning'); return; }
            $('fOk').disabled = true;
            try {
                const res = await api('/admin/blacklist', { method: 'POST', json: {
                    type: $('fType').value, value, bank_name: $('fBank').value.trim() || null, owner_name: $('fOwner').value.trim() || null,
                    reason: $('fReason').value.trim() || null, severity: $('fSeverity').value
                } });
                closeDialog(); toast(res.message, res.created ? 'success' : 'info'); loadBlacklist();
            } catch (e) { $('fOk').disabled = false; if (e.message !== 'unauthorized') toast(e.message, 'error'); }
        };
    };

    function moFormSua(it) {
        openDialog(dialogFrame('Sửa đối tượng', `
            <p class="font-mono font-bold text-slate-900 break-all mb-4">${esc(it.value)}</p>
            <div class="space-y-3">
                <div class="grid grid-cols-2 gap-3">
                    <div><label for="eBank" class="text-xs font-semibold text-slate-600 block mb-1">Ngân hàng</label><input id="eBank" maxlength="100" class="${inputCls}" value="${esc(it.bank_name || '')}"></div>
                    <div><label for="eOwner" class="text-xs font-semibold text-slate-600 block mb-1">Chủ tài khoản</label><input id="eOwner" maxlength="100" class="${inputCls}" value="${esc(it.owner_name || '')}"></div>
                </div>
                <div><label for="eReason" class="text-xs font-semibold text-slate-600 block mb-1">Lý do / hành vi</label><textarea id="eReason" rows="3" maxlength="2000" class="${inputCls}">${esc(it.reason || '')}</textarea></div>
                <div><label for="eSeverity" class="text-xs font-semibold text-slate-600 block mb-1">Mức độ</label>${severitySelect('eSeverity', it.severity)}</div>
            </div>`,
            btnCancel + '<button type="button" id="eOk" class="px-4 py-2.5 rounded-xl bg-gradient-to-r from-cyan-500 to-blue-600 text-white text-sm font-bold">Lưu</button>'));
        $('eOk').onclick = async () => {
            $('eOk').disabled = true;
            try {
                await api(`/admin/blacklist/${it.id}`, { method: 'PUT', json: {
                    bank_name: $('eBank').value, owner_name: $('eOwner').value, reason: $('eReason').value, severity: $('eSeverity').value
                } });
                closeDialog(); toast('Đã lưu thay đổi'); loadBlacklist();
            } catch (e) { $('eOk').disabled = false; if (e.message !== 'unauthorized') toast(e.message, 'error'); }
        };
    }

    // ================= KHỞI ĐỘNG =================
    (async function init() {
        if (!localStorage.getItem(TOKEN_KEY)) return showLogin();
        try {
            const res = await fetch(API + '/auth/me', { headers: { 'Authorization': 'Bearer ' + localStorage.getItem(TOKEN_KEY) } });
            if (!res.ok) return showLogin();
            const me = await res.json();
            if (!['admin', 'moderator'].includes(me.role)) return showLogin('Tài khoản này không có quyền quản trị');
            showApp(me);
        } catch (e) {
            showLogin('Không kết nối được máy chủ.');
        }
    })();
})();
