// ==========================================================
// PATAWARE - Tiện ích dùng chung cho form Báo cáo lừa đảo (/bao-cao) và Khiếu nại (/khieu-nai)
// Kéo thả ảnh (xem trước, xóa), chọn loại đối tượng, đếm ký tự, gửi form, thông báo nhỏ (toast).
// Không dùng alert(); mọi chuỗi người dùng nhập đều được escape trước khi chèn vào HTML.
// ==========================================================
window.PW = (function () {
    'use strict';

    const esc = (s) => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
    const LOAI = {
        url: { label: 'Đường link', icon: 'fa-link', placeholder: 'https://trang-nghi-ngo.xyz' },
        phone: { label: 'Số điện thoại', icon: 'fa-phone', placeholder: 'VD: 0912 345 678' },
        bank_account: { label: 'Số tài khoản', icon: 'fa-building-columns', placeholder: 'VD: 1903 4567 8901' }
    };

    // ---------- Thông báo nhỏ góc màn hình ----------
    function toast(message, type = 'success') {
        let host = document.getElementById('pwToastHost');
        if (!host) {
            host = document.createElement('div');
            host.id = 'pwToastHost';
            host.setAttribute('aria-live', 'polite');
            host.className = 'fixed top-20 right-4 z-[80] flex flex-col gap-2 w-[calc(100%-32px)] max-w-sm pointer-events-none';
            document.body.appendChild(host);
        }
        const colors = { success: 'bg-emerald-600', error: 'bg-rose-600', warning: 'bg-amber-500', info: 'bg-slate-800' };
        const icons = { success: 'fa-circle-check', error: 'fa-circle-xmark', warning: 'fa-triangle-exclamation', info: 'fa-circle-info' };
        const el = document.createElement('div');
        el.className = `pointer-events-auto ${colors[type] || colors.info} text-white px-4 py-3 rounded-xl shadow-lg text-sm font-semibold flex items-start gap-2 transition-all duration-300`;
        el.innerHTML = `<i class="fa-solid ${icons[type] || icons.info} mt-0.5"></i><span>${esc(message)}</span>`;
        host.appendChild(el);
        setTimeout(() => { el.style.opacity = '0'; el.style.transform = 'translateX(16px)'; }, 3800);
        setTimeout(() => el.remove(), 4200);
    }
    if (!window.showToast) window.showToast = toast;

    // ---------- Chọn loại đối tượng (Link / SĐT / STK) ----------
    function initSegment(containerId, inputId, onChange) {
        const box = document.getElementById(containerId);
        const input = document.getElementById(inputId);
        let current = 'url';
        const set = (loai) => {
            if (!LOAI[loai]) loai = 'url';
            current = loai;
            box.querySelectorAll('[data-loai]').forEach(b => {
                const on = b.dataset.loai === loai;
                b.setAttribute('aria-checked', on ? 'true' : 'false');
                b.className = 'seg-btn flex-1 flex items-center justify-center gap-2 py-2.5 rounded-lg text-sm font-bold transition-all '
                    + (on ? 'bg-white text-slate-900 shadow' : 'text-slate-500 hover:text-slate-800');
            });
            if (input) input.placeholder = LOAI[loai].placeholder;
            if (onChange) onChange(loai);
        };
        box.innerHTML = Object.entries(LOAI).map(([k, v]) =>
            `<button type="button" role="radio" data-loai="${k}"><i class="fa-solid ${v.icon} hidden sm:inline"></i><span class="text-xs sm:text-sm whitespace-nowrap">${v.label}</span></button>`).join('');
        box.setAttribute('role', 'radiogroup');
        box.querySelectorAll('[data-loai]').forEach(b => b.addEventListener('click', () => set(b.dataset.loai)));
        set('url');
        return { get: () => current, set };
    }

    // ---------- Đếm ký tự ----------
    function initCounter(textareaId, counterId, max) {
        const ta = document.getElementById(textareaId), c = document.getElementById(counterId);
        const upd = () => { c.textContent = `${ta.value.length}/${max}`; };
        ta.addEventListener('input', upd);
        upd();
    }

    // ---------- Kéo thả ảnh ----------
    function initDropzone({ zoneId, inputId, previewId, max, maxBytes = 5 * 1024 * 1024 }) {
        const zone = document.getElementById(zoneId), input = document.getElementById(inputId), preview = document.getElementById(previewId);
        let files = [];
        const okType = (f) => /^image\/(png|jpe?g|gif|webp)$/i.test(f.type);
        const render = () => {
            preview.innerHTML = files.map((f, i) => `
                <div class="relative group w-24 h-24 rounded-xl overflow-hidden border border-slate-200 bg-slate-50">
                    <img src="${f.url}" alt="${esc(f.file.name)}" class="w-full h-full object-cover">
                    <button type="button" data-rm="${i}" aria-label="Xóa ảnh ${esc(f.file.name)}" title="Xóa ảnh"
                            class="absolute top-1 right-1 w-6 h-6 rounded-full bg-slate-900/70 hover:bg-rose-600 text-white text-xs flex items-center justify-center"><i class="fa-solid fa-xmark"></i></button>
                    <span class="absolute bottom-0 inset-x-0 bg-slate-900/60 text-white text-[10px] px-1 truncate">${(f.file.size / 1024 / 1024).toFixed(1)} MB</span>
                </div>`).join('');
            preview.classList.toggle('hidden', !files.length);
            preview.querySelectorAll('[data-rm]').forEach(b => b.addEventListener('click', () => {
                const [rm] = files.splice(Number(b.dataset.rm), 1);
                URL.revokeObjectURL(rm.url);
                render();
            }));
        };
        const add = (list) => {
            for (const f of Array.from(list || [])) {
                if (files.length >= max) { toast(`Chỉ được gửi tối đa ${max} ảnh`, 'warning'); break; }
                if (!okType(f)) { toast(`"${f.name}" không phải ảnh PNG, JPG, GIF hoặc WEBP`, 'warning'); continue; }
                if (f.size > maxBytes) { toast(`"${f.name}" vượt quá 5 MB`, 'warning'); continue; }
                files.push({ file: f, url: URL.createObjectURL(f) });
            }
            render();
        };
        zone.addEventListener('click', (e) => { if (!e.target.closest('[data-rm]')) input.click(); });
        zone.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); input.click(); } });
        input.addEventListener('change', () => { add(input.files); input.value = ''; });
        ['dragenter', 'dragover'].forEach(ev => zone.addEventListener(ev, (e) => { e.preventDefault(); zone.classList.add('border-cyan-500', 'bg-cyan-50/60'); }));
        ['dragleave', 'drop'].forEach(ev => zone.addEventListener(ev, (e) => { e.preventDefault(); zone.classList.remove('border-cyan-500', 'bg-cyan-50/60'); }));
        zone.addEventListener('drop', (e) => add(e.dataTransfer.files));
        return {
            files: () => files.map(f => f.file),
            clear: () => { files.forEach(f => URL.revokeObjectURL(f.url)); files = []; render(); }
        };
    }

    // ---------- Gửi form (multipart) ----------
    async function post(url, formData) {
        let res;
        try {
            res = await fetch(url, { method: 'POST', body: formData });
        } catch (e) {
            throw new Error('Không kết nối được máy chủ. Vui lòng thử lại.');
        }
        let data = null;
        try { data = await res.json(); } catch (e) {}
        if (!res.ok) {
            let msg = `Có lỗi xảy ra (mã ${res.status})`;
            if (data && typeof data.detail === 'string') msg = data.detail;
            else if (data && Array.isArray(data.detail)) msg = 'Vui lòng điền đủ các trường bắt buộc.';
            throw new Error(msg);
        }
        return data;
    }

    // Đọc ?gia_tri=...&loai=... để điền sẵn (vd. từ nút trên trang kết quả kiểm tra)
    function prefill(segment, inputId) {
        const q = new URLSearchParams(location.search);
        let loai = q.get('loai') || '';
        if (loai === 'domain') loai = 'url';
        if (LOAI[loai]) segment.set(loai);
        const v = q.get('gia_tri');
        if (v) {
            const input = document.getElementById(inputId);
            input.value = v.slice(0, 500);
            input.dispatchEvent(new Event('input'));
            input.dispatchEvent(new Event('change'));
        }
    }

    function showError(boxId, msg) {
        const el = document.getElementById(boxId);
        el.textContent = msg;
        el.classList.toggle('hidden', !msg);
        if (msg) el.scrollIntoView({ behavior: 'smooth', block: 'center' });
    }

    return { esc, toast, initSegment, initCounter, initDropzone, post, prefill, showError, LOAI };
})();
