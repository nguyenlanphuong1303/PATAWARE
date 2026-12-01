// ==========================================================
// PATAWARE AUTO-RADAR - Radar giám sát tự động ở đầu trang
// - Tia quét xoay liên tục; mục tiêu bị quét trúng sẽ tự được "phân tích"
//   và hiện nhãn kết luận (Nguy hiểm / Đáng ngờ / An toàn)
// - Mục tiêu nguy hiểm lấy từ danh sách đen thật (/api/v1/dashboard/stats)
// - Khi người dùng quét: radar tăng tốc, sau đó hiện kết quả thật ở tâm
// API: window.PatawareRadar.setState('idle' | 'scanning' | 'SAFE' | 'SUSPICIOUS' | 'DANGEROUS', { score, target })
// ==========================================================
(function () {
    const MAX_TARGETS = 5;
    const IDLE_PERIOD = 4200;   // ms cho một vòng quét
    const FAST_PERIOD = 1100;
    const reduceMotion = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;

    const LEVELS = {
        DANGEROUS: { text: 'Nguy hiểm', cls: 'lv-danger', icon: 'fa-skull-crossbones' },
        SUSPICIOUS: { text: 'Đáng ngờ', cls: 'lv-warn', icon: 'fa-triangle-exclamation' },
        SAFE: { text: 'An toàn', cls: 'lv-safe', icon: 'fa-circle-check' }
    };
    const TYPE_ICON = { url: 'fa-globe', domain: 'fa-globe', phone: 'fa-phone', bank_account: 'fa-building-columns', text: 'fa-comment-dots' };

    // Kho mục tiêu: nguy hiểm được nạp thêm từ danh sách đen thật; an toàn là tên miền chính thức (có trong whitelist hệ thống);
    // đáng ngờ là các mẫu câu lừa đảo phổ biến dùng để minh họa
    let pool = [
        { value: 'vietcombank.com.vn', type: 'domain', level: 'SAFE' },
        { value: 'shopee.vn', type: 'domain', level: 'SAFE' },
        { value: 'dichvucong.gov.vn', type: 'domain', level: 'SAFE' },
        { value: 'momo.vn', type: 'domain', level: 'SAFE' },
        { value: '"Nạp 500k nhận hoa hồng 20%"', type: 'text', level: 'SUSPICIOUS' },
        { value: '"Tài khoản sẽ bị khóa sau 2 giờ"', type: 'text', level: 'SUSPICIOUS' },
        { value: 'bit.ly/qua-tang-tri-an', type: 'url', level: 'SUSPICIOUS' },
        { value: 'shopee-trungthuong.top', type: 'domain', level: 'DANGEROUS' },
        { value: 'mbbank-online-support.site', type: 'domain', level: 'DANGEROUS' }
    ];

    let root, sweepEl, layer, coreEl, coreLabel, coreValue, countEl, logEl;
    let targets = [];
    let angle = 0, lastT = null, period = IDLE_PERIOD;
    let state = 'idle', stateTimer = null;
    // Các mục tiêu đã quét: KHÔNG quét lại (nhớ trong phiên trình duyệt, tải lại trang vẫn giữ)
    const SCANNED_KEY = 'pataware_radar_scanned';
    const REFRESH_MS = 30000;   // Chu kỳ kiểm tra danh sách đen có đối tượng mới
    let scanned = new Set();
    try { scanned = new Set(JSON.parse(sessionStorage.getItem(SCANNED_KEY) || '[]')); } catch (e) { /* bỏ qua */ }
    let waitingLogged = false;

    function saveScanned() {
        try { sessionStorage.setItem(SCANNED_KEY, JSON.stringify([...scanned])); } catch (e) { /* bỏ qua */ }
    }

    const rand = (a, b) => a + Math.random() * (b - a);
    const esc = s => (window.escapeHtml ? window.escapeHtml(s) : String(s));

    function pickItem() {
        const used = new Set(targets.map(t => t.item.value));
        const free = pool.filter(p => !used.has(p.value) && !scanned.has(p.value));
        // Ưu tiên xen kẽ: khoảng 45% nguy hiểm để radar luôn "bắt" được đối tượng
        const wantDanger = Math.random() < 0.45;
        const cands = free.filter(p => (p.level === 'DANGEROUS') === wantDanger);
        const list = cands.length ? cands : free;
        return list[Math.floor(Math.random() * list.length)];
    }

    function spawn() {
        if (!layer || targets.length >= MAX_TARGETS) return;
        const item = pickItem();
        if (!item) {
            // Đã quét hết kho: radar tiếp tục xoay, chờ dữ liệu mới từ danh sách đen
            if (!targets.length && !waitingLogged) {
                waitingLogged = true;
                addNotice('Đã quét hết · chờ mục tiêu mới');
            }
            return;
        }
        waitingLogged = false;
        // Chọn góc cách xa các mục tiêu khác để nhãn không chồng nhau
        let a = 0, tries = 0;
        do { a = rand(0, 360); tries++; } while (tries < 20 && targets.some(t => Math.abs(((a - t.angle + 540) % 360) - 180) < 50));
        const r = rand(0.42, 0.82);
        const rad = (a - 90) * Math.PI / 180;
        const x = 50 + Math.cos(rad) * r * 50;
        const y = 50 + Math.sin(rad) * r * 50;
        const el = document.createElement('div');
        el.className = 'radar-target';
        el.style.left = x + '%';
        el.style.top = y + '%';
        el.innerHTML = `
            <span class="rt-dot"><i class="fa-solid ${TYPE_ICON[item.type] || 'fa-question'}"></i></span>
            <span class="rt-label ${x > 55 ? 'to-left' : ''} ${y > 70 ? 'to-up' : ''}">
                <span class="rt-value">${esc(item.value)}</span>
                <span class="rt-verdict"></span>
            </span>`;
        layer.appendChild(el);
        requestAnimationFrame(() => el.classList.add('is-in'));
        targets.push({ el, item, angle: a, scanned: false, born: performance.now() });
    }

    function analyze(t) {
        t.scanned = true;
        const lv = LEVELS[t.item.level];
        t.el.classList.add('is-scanned', lv.cls);
        t.el.querySelector('.rt-verdict').innerHTML = `<i class="fa-solid ${lv.icon}"></i> ${lv.text}`;
        scanned.add(t.item.value);
        saveScanned();
        if (countEl) countEl.textContent = scanned.size.toLocaleString('vi-VN');
        addLog(t.item, lv);
        // Hiển thị nhãn một lúc rồi biến mất, sinh mục tiêu mới
        setTimeout(() => {
            t.el.classList.add('is-out');
            setTimeout(() => {
                t.el.remove();
                targets = targets.filter(x => x !== t);
                setTimeout(spawn, rand(300, 1400));
            }, 500);
        }, rand(2600, 3600));
    }

    function addLog(item, lv) {
        if (!logEl) return;
        const time = new Date().toLocaleTimeString('vi-VN', { hour: '2-digit', minute: '2-digit', second: '2-digit' });
        const li = document.createElement('li');
        li.className = 'radar-log-item ' + lv.cls;
        li.innerHTML = `<span class="text-slate-500 font-mono">${time}</span><span class="truncate flex-1 text-slate-200">${esc(item.value)}</span><span class="rl-badge">${lv.text}</span>`;
        logEl.prepend(li);
        while (logEl.children.length > 3) logEl.lastChild.remove();
    }

    function addNotice(text) {
        if (!logEl) return;
        const li = document.createElement('li');
        li.className = 'radar-log-item';
        li.innerHTML = `<i class="fa-solid fa-circle-check text-cyan-400"></i><span class="flex-1 text-slate-400 italic">${esc(text)}</span>`;
        logEl.prepend(li);
        while (logEl.children.length > 3) logEl.lastChild.remove();
    }

    function frame() {
        // Dùng chung một đồng hồ performance.now() cho cả tia quét và thời điểm sinh mục tiêu
        const t = performance.now();
        if (lastT === null) lastT = t;
        const dt = t - lastT;
        lastT = t;
        const prev = angle;
        angle = (angle + (dt / period) * 360) % 360;
        if (sweepEl) sweepEl.style.transform = `rotate(${angle}deg)`;
        // Tia quét đi qua góc của mục tiêu => phân tích mục tiêu đó
        targets.forEach(tg => {
            if (tg.scanned || t - tg.born < 600) return;
            const crossed = prev <= angle ? (tg.angle > prev && tg.angle <= angle) : (tg.angle > prev || tg.angle <= angle);
            if (crossed) analyze(tg);
        });
        requestAnimationFrame(frame);
    }

    function setCore(label, value, cls) {
        if (!coreEl) return;
        coreEl.className = 'radar-core ' + (cls || '');
        coreLabel.textContent = label;
        coreValue.innerHTML = value;
    }

    function setState(newState, info = {}) {
        if (!root) return;
        clearTimeout(stateTimer);
        state = newState;
        root.dataset.state = newState;
        if (newState === 'scanning') {
            period = FAST_PERIOD;
            setCore('Đang phân tích', '<i class="fa-solid fa-circle-notch fa-spin"></i>', 'core-scan');
            return;
        }
        period = IDLE_PERIOD;
        const lv = LEVELS[newState];
        if (lv) {
            const score = info.score !== undefined ? Math.round(info.score) : '';
            setCore('Kết quả của bạn', `<span class="core-score">${score}</span><span class="core-verdict">${lv.text}</span>`, 'core-' + lv.cls);
            // Sau 10 giây trở về chế độ giám sát
            stateTimer = setTimeout(() => setState('idle'), 10000);
        } else {
            setCore('Đã phân tích', `<span class="core-score" id="radarCount">${scanned.size.toLocaleString('vi-VN')}</span><span class="core-verdict">mục tiêu</span>`, '');
            countEl = document.getElementById('radarCount');
        }
    }

    async function loadBlacklist() {
        try {
            const res = await fetch('/api/v1/dashboard/stats');
            if (!res.ok) return;
            const stats = await res.json();
            const real = (stats.top_reported_scammers || []).map(s => ({ value: s.value, type: s.type, level: 'DANGEROUS' }));
            const known = new Set(pool.map(p => p.value));
            pool = pool.concat(real.filter(r => !known.has(r.value)));
        } catch (e) { /* dùng kho mặc định */ }
    }

    function init() {
        root = document.getElementById('autoRadar');
        if (!root) return;
        sweepEl = root.querySelector('.radar-beam');
        layer = root.querySelector('.radar-targets');
        coreEl = root.querySelector('.radar-core');
        coreLabel = root.querySelector('.core-label');
        coreValue = root.querySelector('.core-value');
        logEl = document.getElementById('radarLog');
        setState('idle');
        loadBlacklist().then(() => {
            for (let i = 0; i < 3; i++) setTimeout(spawn, i * 700);
        });
        // Định kỳ nạp lại danh sách đen: chỉ đối tượng MỚI (chưa quét) mới xuất hiện trên radar
        setInterval(() => {
            loadBlacklist().then(() => {
                for (let i = targets.length; i < 3; i++) setTimeout(spawn, (i - targets.length) * 700);
            });
        }, REFRESH_MS);
        if (reduceMotion) period = IDLE_PERIOD * 2.5;
        requestAnimationFrame(frame);
    }

    window.PatawareRadar = { setState };
    document.addEventListener('DOMContentLoaded', init);
})();
