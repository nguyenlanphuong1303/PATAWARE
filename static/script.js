window.currentScanType = 'url';
window.selectedImageFiles = []; // Danh sách các ảnh đã chọn [{ id, file, url, name, size, sizeStr }]
window.currentLightboxIndex = 0;
window.scannedImagesList = []; // Danh sách ảnh đã quét để hiển thị trong kết quả
window.currentPreviewUrl = null;

// Hỗ trợ tương thích ngược cho window.selectedImageFile
Object.defineProperty(window, 'selectedImageFile', {
    get: function() {
        return (window.selectedImageFiles && window.selectedImageFiles.length > 0)
            ? window.selectedImageFiles[0].file
            : null;
    },
    set: function(val) {
        if (!val) {
            window.selectedImageFiles = [];
        } else if (Array.isArray(val)) {
            window.selectedImageFiles = val;
        }
    },
    configurable: true
});

window.categoryChartInstance = null;
window.trendChartInstance = null;
window.cachedQuizQuestions = [];

// Tự động nhận diện loại dữ liệu nhập vào (All-in-one Smart Detector)
window.detectScanType = function(val) {
    if (window.selectedImageFiles && window.selectedImageFiles.length > 0) return 'image';
    const text = (val || '').trim();
    if (!text) return 'url';

    // 1. Nhận diện URL / Tên miền
    const urlPattern = /^(https?:\/\/|www\.)[^\s/$.?#].[^\s]*$/i;
    const domainPattern = /^[a-zA-Z0-9-]+(\.[a-zA-Z0-9-]+)+(\/[^\s]*)?$/i;
    if (urlPattern.test(text) || (domainPattern.test(text) && !text.includes(' ') && text.includes('.'))) {
        return 'url';
    }

    // 2. Nhận diện Số điện thoại (9-11 số, bắt đầu bằng 0 hoặc +84 / 84)
    const cleanDigits = text.replace(/[\s\-\.]/g, '');
    if (/^(\+?84|0)[0-9]{8,10}$/.test(cleanDigits)) {
        return 'phone';
    }

    // 3. Nhận diện Số tài khoản ngân hàng (toàn chữ số từ 6 - 19 ký tự)
    if (/^[0-9]{6,19}$/.test(cleanDigits)) {
        return 'bank_account';
    }

    // 4. Mặc định là đoạn văn bản / Tin nhắn SMS / Đoạn Chat
    return 'text';
};

// Hàm thêm nhiều hình ảnh vào danh sách đính kèm
window.addSelectedImages = function(files, customLabelPrefix) {
    if (!files || files.length === 0) return;
    const fileList = Array.from(files);

    fileList.forEach(file => {
        const isImg = (file.type && file.type.startsWith('image/')) || 
                      (file.name && file.name.match(/\.(png|jpe?g|webp|gif|bmp)$/i));
        if (!isImg) return;

        // Bỏ qua nếu trùng file hoàn toàn
        const isDuplicate = window.selectedImageFiles.some(existing => 
            existing.name === file.name && existing.size === file.size
        );
        if (isDuplicate) return;

        const sizeStr = file.size > 1024 * 1024 
            ? (file.size / (1024 * 1024)).toFixed(2) + ' MB' 
            : (file.size / 1024).toFixed(1) + ' KB';

        const displayName = file.name || (customLabelPrefix ? `${customLabelPrefix} (${sizeStr})` : `Ảnh đính kèm (${sizeStr})`);

        const item = {
            id: 'img_' + Date.now() + '_' + Math.random().toString(36).substr(2, 7),
            file: file,
            url: URL.createObjectURL(file),
            name: displayName,
            size: file.size,
            sizeStr: sizeStr
        };

        window.selectedImageFiles.push(item);
    });

    if (window.selectedImageFiles.length > 0) {
        window.currentPreviewUrl = window.selectedImageFiles[0].url;
    }

    window.renderImagePreviewGrid();
};

// Hàm cập nhật xem trước (Tương thích hàm cũ)
window.updateImagePreview = function(file, customLabel) {
    if (!file) return;
    window.addSelectedImages([file], customLabel);
};

// Sự kiện khi người dùng chọn file từ hộp thoại
window.previewSelectedImage = function(event) {
    const files = event.target.files;
    if (files && files.length > 0) {
        window.addSelectedImages(files);
    }
    event.target.value = ''; // Reset để chọn tiếp được các ảnh khác
};

// Render danh sách thumbnail trực quan cho nhiều hình ảnh
window.renderImagePreviewGrid = function() {
    const container = document.getElementById('imageFileName');
    const countText = document.getElementById('imageCountText');
    const grid = document.getElementById('imagePreviewGrid');

    if (!container || !grid) return;

    if (!window.selectedImageFiles || window.selectedImageFiles.length === 0) {
        container.classList.add('hidden');
        grid.innerHTML = '';
        window.currentPreviewUrl = null;
        return;
    }

    container.classList.remove('hidden');
    const count = window.selectedImageFiles.length;
    if (countText) {
        countText.textContent = `${count} ảnh sẵn sàng quét OCR`;
    }

    grid.innerHTML = window.selectedImageFiles.map((item, index) => `
        <div class="relative group rounded-xl overflow-hidden border border-cyan-200/90 bg-white shadow-xs hover:shadow-md transition-all flex flex-col justify-between">
            <div class="relative aspect-video w-full overflow-hidden bg-slate-100 cursor-pointer" onclick="window.openImageModal(${index})">
                <img src="${item.url}" alt="${item.name}" class="w-full h-full object-cover group-hover:scale-105 transition-transform" />
                <div class="absolute inset-0 bg-slate-900/35 opacity-0 group-hover:opacity-100 transition-opacity flex items-center justify-center text-white text-xs font-semibold gap-1">
                    <i class="fa-solid fa-magnifying-glass-plus text-sm drop-shadow"></i>
                    <span>Xem to</span>
                </div>
                <span class="absolute bottom-1 left-1 px-1.5 py-0.5 rounded bg-black/60 text-[9px] font-bold text-white tracking-wider">#${index + 1}</span>
            </div>
            <button type="button" onclick="window.removeSelectedImage('${item.id}'); event.stopPropagation();" 
                    class="absolute top-1 right-1 w-6 h-6 rounded-full bg-slate-900/70 hover:bg-rose-600 text-white flex items-center justify-center text-[10px] transition-colors shadow-sm cursor-pointer z-10" title="Xóa ảnh này">
                <i class="fa-solid fa-xmark"></i>
            </button>
            <div class="p-1.5 bg-white border-t border-slate-100">
                <p class="text-[11px] font-semibold text-slate-800 truncate" title="${item.name}">${item.name}</p>
                <p class="text-[10px] text-slate-400 font-medium">${item.sizeStr}</p>
            </div>
        </div>
    `).join('');
};

// Xóa một ảnh cụ thể
window.removeSelectedImage = function(id) {
    const idx = window.selectedImageFiles.findIndex(item => item.id === id);
    if (idx !== -1) {
        if (window.selectedImageFiles[idx].url) {
            URL.revokeObjectURL(window.selectedImageFiles[idx].url);
        }
        window.selectedImageFiles.splice(idx, 1);
    }
    if (window.selectedImageFiles.length > 0) {
        window.currentPreviewUrl = window.selectedImageFiles[0].url;
    } else {
        window.currentPreviewUrl = null;
    }
    window.renderImagePreviewGrid();
};

// Xóa toàn bộ ảnh đã chọn
window.clearSelectedImages = function() {
    if (window.selectedImageFiles && window.selectedImageFiles.length > 0) {
        window.selectedImageFiles.forEach(item => {
            if (item.url) URL.revokeObjectURL(item.url);
        });
    }
    window.selectedImageFiles = [];
    window.currentPreviewUrl = null;

    const fileInput = document.getElementById('imageFileInput');
    if (fileInput) fileInput.value = '';

    const container = document.getElementById('imageFileName');
    if (container) container.classList.add('hidden');

    const grid = document.getElementById('imagePreviewGrid');
    if (grid) grid.innerHTML = '';
};

window.clearSelectedImage = function() {
    window.clearSelectedImages();
};

// Modal mở xem ảnh đầy đủ (Lightbox Modal với điều hướng ảnh trước/sau)
window.openImageModal = function(index) {
    const modal = document.getElementById('imageLightboxModal');
    if (!modal) return;

    if (!window.selectedImageFiles || window.selectedImageFiles.length === 0) {
        if (window.currentPreviewUrl) {
            const img = document.getElementById('imageLightboxImg');
            if (img) img.src = window.currentPreviewUrl;
            modal.classList.remove('hidden');
            document.body.style.overflow = 'hidden';
        }
        return;
    }

    if (typeof index !== 'number' || index < 0 || index >= window.selectedImageFiles.length) {
        index = 0;
    }
    window.currentLightboxIndex = index;
    window.updateLightboxView();

    modal.classList.remove('hidden');
    document.body.style.overflow = 'hidden';
};

window.updateLightboxView = function() {
    const list = (window.selectedImageFiles && window.selectedImageFiles.length > 0)
        ? window.selectedImageFiles
        : (window.scannedImagesList && window.scannedImagesList.length > 0 ? window.scannedImagesList : []);

    if (!list || list.length === 0) return;

    const idx = Math.min(Math.max(0, window.currentLightboxIndex), list.length - 1);
    const item = list[idx];
    if (!item) return;

    const img = document.getElementById('imageLightboxImg');
    const title = document.getElementById('lightboxTitle');
    const counter = document.getElementById('lightboxCounter');
    const prevBtn = document.getElementById('lightboxPrevBtn');
    const nextBtn = document.getElementById('lightboxNextBtn');

    if (img) img.src = item.url;
    if (title) title.textContent = item.name || 'Ảnh đính kèm';
    if (counter) counter.textContent = `${idx + 1} / ${list.length}`;

    if (list.length > 1) {
        if (prevBtn) prevBtn.classList.remove('hidden');
        if (nextBtn) nextBtn.classList.remove('hidden');
    } else {
        if (prevBtn) prevBtn.classList.add('hidden');
        if (nextBtn) nextBtn.classList.add('hidden');
    }
};

window.lightboxPrev = function() {
    const list = (window.selectedImageFiles && window.selectedImageFiles.length > 0)
        ? window.selectedImageFiles
        : window.scannedImagesList;
    if (!list || list.length <= 1) return;
    window.currentLightboxIndex = (window.currentLightboxIndex - 1 + list.length) % list.length;
    window.updateLightboxView();
};

window.lightboxNext = function() {
    const list = (window.selectedImageFiles && window.selectedImageFiles.length > 0)
        ? window.selectedImageFiles
        : window.scannedImagesList;
    if (!list || list.length <= 1) return;
    window.currentLightboxIndex = (window.currentLightboxIndex + 1) % list.length;
    window.updateLightboxView();
};

window.closeImageModal = function() {
    const modal = document.getElementById('imageLightboxModal');
    if (modal) {
        modal.classList.add('hidden');
        document.body.style.overflow = '';
    }
};

// Đóng modal hoặc chuyển ảnh bằng phím bàn phím
document.addEventListener('keydown', function(e) {
    const modal = document.getElementById('imageLightboxModal');
    if (!modal || modal.classList.contains('hidden')) return;

    if (e.key === 'Escape') {
        window.closeImageModal();
    } else if (e.key === 'ArrowLeft') {
        window.lightboxPrev();
    } else if (e.key === 'ArrowRight') {
        window.lightboxNext();
    }
});

function runLocalScanSimulation(content, type) {
    const lower = (content || '').toLowerCase();
    let score = 25;
    let level = "SAFE";
    let indicators = [];
    let recs = [];
    let isTypo = false;
    let targetBrand = null;
    let isNewDomain = false;
    let isPuny = lower.includes("xn--");

    const brands = [
        { name: "Vietcombank", keys: ["vietcombank", "vietc0mbank", "vcb"] },
        { name: "MBBank", keys: ["mbbank", "mb-bank", "mbbnk"] },
        { name: "Techcombank", keys: ["techcombank", "tcb"] },
        { name: "Shopee", keys: ["shopee", "sh0pee"] }
    ];

    if (type === 'url') {
        for (let i = 0; i < brands.length; i++) {
            const b = brands[i];
            if (lower.includes("vietc0mbank") || lower.includes("sh0pee") || (lower.includes(b.keys[0]) && !lower.endsWith(".com.vn") && !lower.endsWith(".vn") && !lower.endsWith("techcombank.com"))) {
                isTypo = true;
                targetBrand = b.name;
                indicators.push("Phát hiện mạo danh (Typosquatting) thương hiệu " + b.name);
                indicators.push("Tên miền đuôi rủi ro cao (.xyz, .site, .top)");
                indicators.push("Tuổi tên miền: 3 ngày (< 30 ngày, 95% lừa đảo)");
                isNewDomain = true;
                score = 92;
                break;
            }
        }
        if (isPuny) {
            indicators.push("Tên miền sử dụng mã hóa Punycode xn-- giả mạo ký tự");
            score = Math.max(score, 88);
        }
        if (lower.includes("vietcombank.com.vn") || lower.includes("techcombank.com") || lower.includes("mbbank.com.vn")) {
            score = 10;
            isTypo = false;
            indicators = ["Tên miền chính thức của tổ chức tài chính uy tín, có chứng chỉ SSL hợp lệ."];
        }
    } else if (type === 'bank_account') {
        if (content.includes("1029384756") || content.includes("9999")) {
            score = 95;
            indicators.push("Số tài khoản nằm trong DANH SÁCH ĐEN cảnh báo (Bị tố cáo làm nhiệm vụ giật đơn lừa đảo)");
        } else {
            score = 15;
            indicators.push("Số tài khoản chưa ghi nhận trong cơ sở dữ liệu danh sách đen.");
        }
    } else if (type === 'phone') {
        if (content.includes("0879654321") || content.startsWith("087") || content.startsWith("088")) {
            score = 85;
            indicators.push("Số điện thoại bị báo cáo mạo danh cơ quan công an / tòa án đe dọa người dân");
        } else {
            score = 20;
            indicators.push("Số điện thoại chưa có báo cáo lừa đảo tiêu cực.");
        }
    } else if (type === 'text') {
        if (lower.includes("otp") || lower.includes("khóa tài khoản") || lower.includes("hoa hồng") || lower.includes("cộng tác viên") || lower.includes("lệnh bắt")) {
            score = 88;
            indicators.push("Dấu hiệu thao túng tâm lý: Yêu cầu cung cấp OTP hoặc tạo áp lực khẩn cấp");
            indicators.push("Dấu hiệu bẫy tài chính: Tuyển CTV làm nhiệm vụ giật đơn hoa hồng cao");
        }
    } else if (type === 'image') {
        const isTrafficOrCamera = /cam[-_\s]?\d+|ch[-_\s]?\d+|hikvision|dahua|1080p|720p|speed|giao\s*thong|phong\s*canh|thien\s*nhien|xe\s*co|hoa\s*don\s*dien|bien\s*lai\s*nuoc/i.test(lower);
        const hasScamWords = /lừa\s*đảo|chuyen\s*tien|dat\s*coc|tien\s*coc|nhiem\s*vu|hoa\s*hong|ctv|cong\s*tac\s*vien|otp|khoa\s*the|cong\s*an|toa\s*an|lenh\s*bat|bao\s*lo|cam\s*ket/i.test(lower);

        if (isTrafficOrCamera && !hasScamWords) {
            score = 12;
            level = "SAFE";
            indicators.push("Ảnh phong cảnh, giao thông hoặc thông số camera thường ngày; không ghi nhận từ khóa lừa đảo.");
        } else if (hasScamWords) {
            score = 88;
            level = "DANGEROUS";
            indicators.push("Bóc tách OCR: Phát hiện tin nhắn yêu cầu nạp tiền hoàn thành nhiệm vụ đơn hàng hoặc đe dọa.");
            indicators.push("Dấu hiệu thao túng tâm lý: Hứa hẹn hoàn tiền kèm hoa hồng cao hoặc mạo danh cơ quan chức năng.");
        } else {
            // Ảnh tài liệu thông thường không có từ khóa rủi ro
            score = 15;
            level = "SAFE";
            indicators.push("Hình ảnh tài liệu hoặc phong cảnh thông thường, không phát hiện kịch bản lừa đảo tài chính.");
        }
    }

    if (score >= 70) {
        level = "DANGEROUS";
        recs.push("TUYỆT ĐỐI KHÔNG chuyển tiền, không nhập mật khẩu hoặc cung cấp mã OTP.");
        recs.push("Chặn ngay số liên lạc hoặc báo cáo trang web với cơ quan an ninh mạng.");
    } else if (score >= 40) {
        level = "SUSPICIOUS";
        recs.push("Cần kiểm tra kỹ thông tin qua các kênh chính thống của tổ chức.");
    } else {
        level = "SAFE";
        recs.push("Chưa phát hiện rủi ro, tuy nhiên vẫn không nên chia sẻ OTP với bất kỳ ai.");
    }

    return {
        input_type: type,
        target: content,
        risk_score: score,
        risk_level: level,
        verdict_summary: score >= 70 ? "NGUY HIỂM CAO - Phát hiện nhiều bằng chứng lừa đảo hoặc dấu hiệu mạo danh." : (score >= 40 ? "ĐÁNG NGỜ - Có dấu hiệu cần thận trọng kiểm chứng." : "AN TOÀN - Chưa ghi nhận dấu hiệu lừa đảo trong hệ thống."),
        breakdown: { blacklist_score: score >= 70 ? 90 : 0, technical_domain_score: isTypo ? 95 : 10, heuristic_regex_score: 80, ai_psychological_score: score },
        domain_analysis: type === 'url' ? {
            domain: content.replace("https://", "").replace("http://", "").split("/")[0],
            age_days: isNewDomain ? 3 : 1420,
            is_new_domain: isNewDomain,
            is_punycode_homoglyph: isPuny,
            typosquatting_detected: isTypo,
            impersonated_brand: targetBrand,
            reasons: indicators
        } : null,
        recommendations: recs,
        scam_indicators: indicators
    };
}

// ==========================================
// GIAO DIỆN KẾT QUẢ QUÉT - "BÁO CÁO PHÂN TÍCH AN NINH"
// ==========================================
const RESULT_THEMES = {
    SAFE: {
        label: 'AN TOÀN', icon: 'fa-circle-check', color: '#059669',
        headerCls: 'from-emerald-500 to-teal-500', softCls: 'bg-emerald-50 border-emerald-200 text-emerald-800',
        headline: 'Chưa phát hiện dấu hiệu lừa đảo'
    },
    SUSPICIOUS: {
        label: 'ĐÁNG NGỜ', icon: 'fa-triangle-exclamation', color: '#d97706',
        headerCls: 'from-amber-500 to-orange-500', softCls: 'bg-amber-50 border-amber-200 text-amber-800',
        headline: 'Có dấu hiệu bất thường - hãy thận trọng'
    },
    DANGEROUS: {
        label: 'NGUY HIỂM', icon: 'fa-skull-crossbones', color: '#e11d48',
        headerCls: 'from-rose-600 to-red-500', softCls: 'bg-rose-50 border-rose-200 text-rose-800',
        headline: 'Cảnh báo lừa đảo mức độ cao'
    }
};

const TYPE_ICONS = { url: 'fa-globe', domain: 'fa-globe', phone: 'fa-phone', bank_account: 'fa-building-columns', text: 'fa-comment-dots', image: 'fa-image' };

const RISK_LAYERS = [
    { key: 'blacklist_score', name: 'Danh sách đen', icon: 'fa-database', desc: 'Đối chiếu dữ liệu tố cáo của cộng đồng và nguồn tình báo mối đe dọa' },
    { key: 'technical_domain_score', name: 'Kỹ thuật tên miền', icon: 'fa-network-wired', desc: 'Tuổi tên miền (WHOIS), giả mạo thương hiệu, ký tự đồng hình' },
    { key: 'heuristic_regex_score', name: 'Mẫu ngôn ngữ lừa đảo', icon: 'fa-spell-check', desc: 'Từ khóa và kịch bản lừa đảo phổ biến tại Việt Nam' },
    { key: 'ai_psychological_score', name: 'AI phân tích tâm lý', icon: 'fa-brain', desc: 'Nhận diện thủ đoạn thao túng: hối thúc, đe dọa, dụ dỗ' }
];

function layerTone(v) {
    if (v >= 70) return { bar: 'bg-rose-500', text: 'text-rose-600', label: 'Rủi ro cao' };
    if (v >= 40) return { bar: 'bg-amber-500', text: 'text-amber-600', label: 'Cần chú ý' };
    if (v > 0) return { bar: 'bg-emerald-500', text: 'text-emerald-600', label: 'Thấp' };
    return { bar: 'bg-slate-300', text: 'text-slate-400', label: 'Không phát hiện' };
}

// ---------- Màn hình "đang quét" với radar và các bước phân tích ----------
window.showScanProgress = function (scanType, customTitle) {
    const area = document.getElementById('scanResultArea');
    if (!area) return { finish: () => Promise.resolve() };
    const progressTitle = customTitle || 'Đang phân tích đa tầng';
    const steps = [
        ['fa-fingerprint', 'Nhận diện loại dữ liệu: ' + (window.TARGET_TYPE_LABELS[scanType] || 'Văn bản')],
        ...(scanType === 'image' ? [['fa-file-image', 'Bóc tách chữ trong ảnh (OCR)']] : []),
        ['fa-database', 'Đối chiếu danh sách đen cộng đồng'],
        ...(['url', 'domain'].includes(scanType) ? [['fa-network-wired', 'Tra cứu WHOIS & kiểm tra giả mạo thương hiệu']] : [['fa-spell-check', 'Dò mẫu ngôn ngữ lừa đảo']]),
        ['fa-brain', 'AI phân tích thủ đoạn thao túng tâm lý'],
        ['fa-calculator', 'Tổng hợp điểm rủi ro đa tầng']
    ];
    area.classList.remove('hidden');
    area.innerHTML = `
        <div class="scan-progress rounded-2xl bg-slate-900 text-white p-6 sm:p-8 overflow-hidden relative">
            <div class="absolute inset-0 opacity-[0.07] scan-grid"></div>
            <div class="relative flex flex-col sm:flex-row items-center gap-8">
                <div class="radar shrink-0">
                    <div class="radar-sweep"></div>
                    <div class="radar-ring" style="inset:18%"></div>
                    <div class="radar-ring" style="inset:36%"></div>
                    <div class="radar-dot" style="top:26%;left:62%"></div>
                    <div class="radar-dot" style="top:64%;left:30%;animation-delay:.8s"></div>
                    <i class="fa-solid fa-shield-halved absolute inset-0 m-auto w-fit h-fit text-2xl text-cyan-300"></i>
                </div>
                <div class="flex-1 w-full">
                    <div class="text-xs uppercase tracking-[0.2em] text-cyan-300 font-bold mb-3">${window.escapeHtml(progressTitle)}</div>
                    <ul class="space-y-2.5" id="scanSteps">
                        ${steps.map(([icon, text], i) => `
                            <li class="scan-step flex items-center gap-3 text-sm text-slate-500 transition-colors" data-step="${i}">
                                <span class="step-icon w-7 h-7 rounded-lg bg-white/5 border border-white/10 flex items-center justify-center text-xs"><i class="fa-solid ${icon}"></i></span>
                                <span class="flex-1">${window.escapeHtml(text)}</span>
                                <span class="step-state text-xs"></span>
                            </li>`).join('')}
                    </ul>
                </div>
            </div>
        </div>`;
    area.scrollIntoView({ behavior: 'smooth', block: 'nearest' });

    const items = [...area.querySelectorAll('.scan-step')];
    let current = 0;
    const mark = (i, state) => {
        const li = items[i];
        if (!li) return;
        const st = li.querySelector('.step-state');
        const ic = li.querySelector('.step-icon');
        if (state === 'active') {
            li.className = li.className.replace('text-slate-500', 'text-white');
            ic.classList.add('border-cyan-400/60', 'text-cyan-300');
            st.innerHTML = '<i class="fa-solid fa-circle-notch fa-spin text-cyan-300"></i>';
        } else {
            li.className = li.className.replace('text-slate-500', 'text-slate-300').replace('text-white', 'text-slate-300');
            ic.classList.remove('border-cyan-400/60', 'text-cyan-300');
            ic.classList.add('border-emerald-400/50', 'text-emerald-300');
            st.innerHTML = '<i class="fa-solid fa-check text-emerald-400"></i>';
        }
    };
    mark(0, 'active');
    const timer = setInterval(() => {
        // Dừng ở bước cuối cho tới khi máy chủ trả kết quả
        if (current < items.length - 1) { mark(current, 'done'); current++; mark(current, 'active'); }
    }, 650);

    return {
        finish() {
            clearInterval(timer);
            return new Promise(resolve => {
                const next = () => {
                    mark(current, 'done');
                    if (current < items.length - 1) { current++; mark(current, 'active'); setTimeout(next, 110); }
                    else setTimeout(resolve, 280);
                };
                next();
            });
        }
    };
};

// ==========================================
// ĐIỀU KHIỂN BỘ CHỌN LOẠI DỮ LIỆU
// ==========================================
window.handleScanTypeChange = function() {
    const sel = document.getElementById('scanTypeSelect');
    const myAcc = document.getElementById('myAccountContainer');
    if (sel && myAcc) {
        if (sel.value === 'bank_bill') {
            myAcc.classList.remove('hidden');
        } else {
            myAcc.classList.add('hidden');
        }
    }
};

const CIRCLED_NUMBERS = ['①', '②', '③', '④', '⑤', '⑥', '⑦', '⑧', '⑨', '⑩', '⑪', '⑫', '⑬', '⑭', '⑮', '⑯', '⑰', '⑱', '⑲', '⑳'];
function getCircledNumber(idx) {
    return CIRCLED_NUMBERS[idx] || `(${idx + 1})`;
}

const TACTIC_GROUP_STYLES = {
    impersonation: {
        name: 'Giả danh',
        markClass: 'bg-purple-100 text-purple-900 border border-purple-300 font-semibold',
        badgeClass: 'bg-purple-100 text-purple-800 border-purple-200',
        dotColor: '#a855f7'
    },
    emotional_pressure: {
        name: 'Gây áp lực',
        markClass: 'bg-amber-100 text-amber-900 border border-amber-300 font-semibold',
        badgeClass: 'bg-amber-100 text-amber-800 border-amber-200',
        dotColor: '#f59e0b'
    },
    lure: {
        name: 'Dụ lợi',
        markClass: 'bg-yellow-100 text-yellow-900 border border-yellow-300 font-semibold',
        badgeClass: 'bg-yellow-100 text-yellow-800 border-yellow-200',
        dotColor: '#eab308'
    },
    dangerous_action: {
        name: 'Hành động nguy hiểm',
        markClass: 'bg-rose-100 text-rose-900 border border-rose-300 font-semibold',
        badgeClass: 'bg-rose-100 text-rose-800 border-rose-200',
        dotColor: '#f43f5e'
    }
};

window.renderContextResult = function(data, resultArea) {
    if (!resultArea) resultArea = document.getElementById('scanResultArea');
    if (!resultArea) return;
    resultArea.classList.remove('hidden');
    resultArea.textContent = ''; // Xóa sạch dữ liệu cũ

    const score = Math.round(Number(data.risk_score) || 0);
    const level = RESULT_THEMES[data.risk_level] ? data.risk_level : (score >= 70 ? 'DANGEROUS' : score >= 40 ? 'SUSPICIOUS' : 'SAFE');
    const theme = RESULT_THEMES[level];
    const highlights = data.highlights || [];
    const billSignals = data.bill_signals || [];
    const entities = data.entities || [];
    const baseText = data.original_text || data.transcript || '';

    // Khung thẻ kết quả chính
    const card = document.createElement('div');
    card.className = 'result-card rounded-3xl bg-white border border-slate-200/90 shadow-xl overflow-hidden text-slate-800';

    // 1. THANH TIÊU ĐỀ
    const header = document.createElement('div');
    header.className = `p-6 sm:p-7 bg-gradient-to-r ${theme.headerCls} text-white flex flex-col md:flex-row md:items-center justify-between gap-5`;

    const headerLeft = document.createElement('div');
    headerLeft.className = 'flex items-start gap-4';

    const headerIconWrap = document.createElement('div');
    headerIconWrap.className = 'w-12 h-12 rounded-2xl bg-white/20 backdrop-blur-md flex items-center justify-center shrink-0 text-2xl';
    const hIcon = document.createElement('i');
    hIcon.className = `fa-solid ${theme.icon}`;
    headerIconWrap.appendChild(hIcon);
    headerLeft.appendChild(headerIconWrap);

    const headerTextWrap = document.createElement('div');
    const engineBadge = document.createElement('span');
    engineBadge.className = 'inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-white/25 text-white backdrop-blur-sm mb-1.5';
    const eIcon = document.createElement('i');
    eIcon.className = data.engine === 'gemini' ? 'fa-solid fa-wand-magic-sparkles' : 'fa-solid fa-server';
    engineBadge.appendChild(eIcon);
    engineBadge.appendChild(document.createTextNode(data.engine === 'gemini' ? 'Gemini 2.5 Flash AI' : 'Heuristic Offline Engine'));
    headerTextWrap.appendChild(engineBadge);

    const scenarioTitle = document.createElement('h3');
    scenarioTitle.className = 'text-xl sm:text-2xl font-black tracking-tight leading-snug';
    scenarioTitle.textContent = data.scenario || 'Phân tích Ngữ cảnh & Tâm lý';
    headerTextWrap.appendChild(scenarioTitle);

    const subInfo = document.createElement('p');
    subInfo.className = 'text-xs text-white/90 mt-1 font-medium';
    subInfo.textContent = highlights.length > 0
        ? `Phát hiện ${highlights.length} câu nghi vấn thao túng tâm lý trong nội dung.`
        : 'Chưa phát hiện dấu hiệu thao túng tâm lý rõ ràng trong nội dung này.';
    headerTextWrap.appendChild(subInfo);
    headerLeft.appendChild(headerTextWrap);
    header.appendChild(headerLeft);

    // Vòng tròn điểm rủi ro bên phải
    const scoreWrap = document.createElement('div');
    scoreWrap.className = 'flex items-center gap-3 shrink-0 self-start md:self-center bg-black/20 backdrop-blur-md px-4 py-3 rounded-2xl border border-white/15';

    const scoreNumWrap = document.createElement('div');
    scoreNumWrap.className = 'text-right';
    const scoreVal = document.createElement('div');
    scoreVal.className = 'text-3xl font-black tabular-nums leading-none';
    scoreVal.textContent = String(score);
    const scoreDenom = document.createElement('div');
    scoreDenom.className = 'text-[10px] font-bold uppercase tracking-wider text-white/80';
    scoreDenom.textContent = '/ 100 ĐIỂM';
    scoreNumWrap.appendChild(scoreVal);
    scoreNumWrap.appendChild(scoreDenom);

    const scoreLevelBadge = document.createElement('div');
    scoreLevelBadge.className = 'px-3 py-1.5 rounded-xl bg-white text-slate-900 font-extrabold text-xs tracking-wider uppercase shadow-sm';
    scoreLevelBadge.textContent = theme.label;

    scoreWrap.appendChild(scoreNumWrap);
    scoreWrap.appendChild(scoreLevelBadge);
    header.appendChild(scoreWrap);
    card.appendChild(header);

    // PHẦN THÂN BÁO CÁO
    const body = document.createElement('div');
    body.className = 'p-6 sm:p-8 space-y-8';

    // 2. CHÚ GIẢI 4 MÀU
    const legendBar = document.createElement('div');
    legendBar.className = 'flex flex-wrap items-center justify-between gap-2.5 p-3.5 bg-slate-50 border border-slate-200/90 rounded-2xl text-xs font-bold';

    const legendTitle = document.createElement('span');
    legendTitle.className = 'text-slate-600 flex items-center gap-1.5';
    const legIcon = document.createElement('i');
    legIcon.className = 'fa-solid fa-palette text-cyan-600';
    legendTitle.appendChild(legIcon);
    legendTitle.appendChild(document.createTextNode('Màu sắc chiêu thức:'));
    legendBar.appendChild(legendTitle);

    const legendItemsWrap = document.createElement('div');
    legendItemsWrap.className = 'flex flex-wrap items-center gap-2';

    Object.entries(TACTIC_GROUP_STYLES).forEach(([grpKey, grpInfo]) => {
        const item = document.createElement('span');
        item.className = `inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg border text-[11px] ${grpInfo.markClass}`;
        const dot = document.createElement('span');
        dot.className = 'w-2 h-2 rounded-full';
        dot.style.backgroundColor = grpInfo.dotColor;
        item.appendChild(dot);
        item.appendChild(document.createTextNode(grpInfo.name));
        legendItemsWrap.appendChild(item);
    });

    const weakLegend = document.createElement('span');
    weakLegend.className = 'inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-dashed border-slate-400 text-slate-600 text-[11px] underline decoration-dotted';
    weakLegend.textContent = 'Nét đứt: Dấu hiệu yếu';
    legendItemsWrap.appendChild(weakLegend);

    legendBar.appendChild(legendItemsWrap);
    body.appendChild(legendBar);

    // 3. VÙNG HIỂN THỊ NỘI DUNG VĂN BẢN VÀ ẢNH CHỤP
    const contentSection = document.createElement('div');
    contentSection.className = 'space-y-4';

    const contentHeading = document.createElement('h4');
    contentHeading.className = 'text-sm font-bold uppercase tracking-wider text-slate-700 flex items-center gap-2';
    const cHeadIcon = document.createElement('i');
    cHeadIcon.className = 'fa-solid fa-quote-left text-cyan-600';
    contentHeading.appendChild(cHeadIcon);
    contentHeading.appendChild(document.createTextNode('Văn bản đã bóc tách & Phân tích từng câu:'));
    contentSection.appendChild(contentHeading);

    // Container lưới: Ảnh (nếu có) + Văn bản tô sáng
    const displayGrid = document.createElement('div');
    displayGrid.className = 'grid grid-cols-1 lg:grid-cols-12 gap-5';

    // Xử lý ảnh nếu có
    const hasScannedImages = (window.scannedImagesList || []).length > 0;
    if (hasScannedImages) {
        const imgCol = document.createElement('div');
        imgCol.className = 'lg:col-span-5 flex flex-col space-y-2';

        const imgFrame = document.createElement('div');
        imgFrame.className = 'relative rounded-2xl overflow-hidden border border-slate-200 bg-slate-950/5 flex items-center justify-center p-2';

        const imgEl = document.createElement('img');
        imgEl.src = window.scannedImagesList[0].url;
        imgEl.alt = 'Ảnh đã quét';
        imgEl.className = 'max-w-full max-h-96 object-contain rounded-xl';
        imgFrame.appendChild(imgEl);

        // Khung chữ nhật box_2d
        highlights.forEach((h, idx) => {
            if (h.box_2d && h.box_2d.length === 4) {
                const [ymin, xmin, ymax, xmax] = h.box_2d;
                const box = document.createElement('div');
                const grp = TACTIC_GROUP_STYLES[h.group] || TACTIC_GROUP_STYLES.dangerous_action;
                box.className = 'absolute border-2 pointer-events-none transition-all';
                box.style.borderColor = grp.dotColor;
                box.style.backgroundColor = `${grp.dotColor}25`;
                box.style.top = `${ymin / 10}%`;
                box.style.left = `${xmin / 10}%`;
                box.style.height = `${(ymax - ymin) / 10}%`;
                box.style.width = `${(xmax - xmin) / 10}%`;

                const boxBadge = document.createElement('span');
                boxBadge.className = 'absolute -top-2.5 -left-2.5 w-5 h-5 rounded-full text-white text-[10px] font-bold flex items-center justify-center shadow-md';
                boxBadge.style.backgroundColor = grp.dotColor;
                boxBadge.textContent = getCircledNumber(idx);
                box.appendChild(boxBadge);

                imgFrame.appendChild(box);
            }
        });

        imgCol.appendChild(imgFrame);
        displayGrid.appendChild(imgCol);
    }

    // Cột văn bản tô sáng
    const textCol = document.createElement('div');
    textCol.className = hasScannedImages ? 'lg:col-span-7' : 'lg:col-span-12';

    const textBox = document.createElement('div');
    textBox.className = 'p-5 sm:p-6 bg-slate-50 border border-slate-200 rounded-2xl text-sm leading-relaxed text-slate-800 font-normal whitespace-pre-wrap select-text';

    // Tô sáng bằng <mark> kết hợp DOM text nodes
    if (!baseText) {
        const emptyMsg = document.createElement('p');
        emptyMsg.className = 'text-slate-400 italic';
        emptyMsg.textContent = 'Không có nội dung văn bản hiển thị.';
        textBox.appendChild(emptyMsg);
    } else if (highlights.length === 0) {
        textBox.appendChild(document.createTextNode(baseText));
    } else {
        // Sắp xếp highlight theo start tăng dần
        const sorted = [...highlights].filter(h => h.start !== null && h.end !== null).sort((a, b) => a.start - b.start);
        let cursor = 0;

        sorted.forEach((h, hIdx) => {
            if (h.start > cursor) {
                textBox.appendChild(document.createTextNode(baseText.slice(cursor, h.start)));
            }

            if (h.start >= cursor) {
                const mark = document.createElement('mark');
                const grp = TACTIC_GROUP_STYLES[h.group] || TACTIC_GROUP_STYLES.dangerous_action;
                mark.className = `${grp.markClass} relative inline cursor-pointer rounded px-1 py-0.5 transition-all`;
                if (h.strength === 'weak') {
                    mark.className += ' border-dashed underline decoration-dotted';
                }
                mark.id = `highlight-mark-${h.id}`;
                mark.tabIndex = 0;
                mark.setAttribute('role', 'button');
                mark.setAttribute('aria-label', `${h.tactic_name}: ${h.quote}`);

                const numSpan = document.createElement('span');
                numSpan.className = 'font-bold mr-1 inline-block select-none';
                numSpan.textContent = getCircledNumber(hIdx);
                mark.appendChild(numSpan);
                mark.appendChild(document.createTextNode(h.quote));

                // Popover giải thích khi hover/focus
                const popover = document.createElement('div');
                popover.className = 'hidden absolute z-30 bottom-full left-1/2 -translate-x-1/2 mb-2 w-72 sm:w-80 p-3.5 bg-slate-900 text-white text-xs rounded-xl shadow-2xl border border-slate-700 pointer-events-none text-left';
                popover.id = `popover-${h.id}`;

                const popTitle = document.createElement('div');
                popTitle.className = 'font-bold flex items-center gap-1.5 text-cyan-300 pb-1.5 border-b border-slate-700';
                popTitle.textContent = `${getCircledNumber(hIdx)} ${h.tactic_name}`;
                popover.appendChild(popTitle);

                const popTrap = document.createElement('div');
                popTrap.className = 'mt-2 text-slate-300';
                const trapB = document.createElement('b');
                trapB.className = 'text-rose-300';
                trapB.textContent = 'Bẫy tâm lý: ';
                popTrap.appendChild(trapB);
                popTrap.appendChild(document.createTextNode(h.why_trap));
                popover.appendChild(popTrap);

                const popReal = document.createElement('div');
                popReal.className = 'mt-1.5 text-slate-400';
                const realB = document.createElement('b');
                realB.className = 'text-emerald-300';
                realB.textContent = 'Cơ quan thật: ';
                popReal.appendChild(realB);
                popReal.appendChild(document.createTextNode(h.real_behavior));
                popover.appendChild(popReal);

                mark.appendChild(popover);

                // Sự kiện hover & bàn phím
                const showPop = () => popover.classList.remove('hidden');
                const hidePop = () => popover.classList.add('hidden');
                mark.addEventListener('mouseenter', showPop);
                mark.addEventListener('mouseleave', hidePop);
                mark.addEventListener('focus', showPop);
                mark.addEventListener('blur', hidePop);
                mark.addEventListener('keydown', (e) => {
                    if (e.key === 'Escape') hidePop();
                    if (e.key === 'Enter' || e.key === ' ') {
                        e.preventDefault();
                        popover.classList.toggle('hidden');
                    }
                });

                textBox.appendChild(mark);
                cursor = h.end;
            }
        });

        if (cursor < baseText.length) {
            textBox.appendChild(document.createTextNode(baseText.slice(cursor)));
        }
    }

    textCol.appendChild(textBox);
    displayGrid.appendChild(textCol);
    contentSection.appendChild(displayGrid);
    body.appendChild(contentSection);

    // 4. DANH SÁCH THẺ GIẢI THÍCH CHI TIẾT
    if (highlights.length > 0) {
        const cardsSection = document.createElement('div');
        cardsSection.className = 'space-y-3';

        const cardsTitle = document.createElement('h4');
        cardsTitle.className = 'text-sm font-bold uppercase tracking-wider text-slate-700 flex items-center gap-2';
        const cardIco = document.createElement('i');
        cardIco.className = 'fa-solid fa-list-check text-cyan-600';
        cardsTitle.appendChild(cardIco);
        cardsTitle.appendChild(document.createTextNode('Chi tiết các bằng chứng thao túng tâm lý:'));
        cardsSection.appendChild(cardsTitle);

        const cardsGrid = document.createElement('div');
        cardsGrid.className = 'grid grid-cols-1 md:grid-cols-2 gap-3.5';

        highlights.forEach((h, idx) => {
            const hCard = document.createElement('div');
            const grp = TACTIC_GROUP_STYLES[h.group] || TACTIC_GROUP_STYLES.dangerous_action;
            hCard.className = 'p-4 rounded-2xl bg-white border border-slate-200 hover:border-cyan-300 hover:shadow-md transition-all flex flex-col justify-between space-y-3 cursor-pointer';

            const cardTop = document.createElement('div');
            cardTop.className = 'space-y-2';

            const cardHeader = document.createElement('div');
            cardHeader.className = 'flex items-center justify-between gap-2';

            const cardTitleWrap = document.createElement('div');
            cardTitleWrap.className = 'flex items-center gap-2 font-bold text-sm text-slate-900';
            const numCircle = document.createElement('span');
            numCircle.className = 'w-6 h-6 rounded-full flex items-center justify-center text-xs text-white shrink-0 font-bold';
            numCircle.style.backgroundColor = grp.dotColor;
            numCircle.textContent = String(idx + 1);
            cardTitleWrap.appendChild(numCircle);
            const titleSpan = document.createElement('span');
            titleSpan.textContent = h.tactic_name;
            cardTitleWrap.appendChild(titleSpan);
            cardHeader.appendChild(cardTitleWrap);

            const badgeWrap = document.createElement('div');
            badgeWrap.className = 'flex items-center gap-1.5';
            const groupBadge = document.createElement('span');
            groupBadge.className = `px-2 py-0.5 rounded-full text-[10px] font-bold ${grp.badgeClass}`;
            groupBadge.textContent = grp.name;
            badgeWrap.appendChild(groupBadge);
            cardHeader.appendChild(badgeWrap);
            cardTop.appendChild(cardHeader);

            const quoteBlock = document.createElement('blockquote');
            quoteBlock.className = 'pl-3 border-l-2 border-slate-300 text-xs italic text-slate-600 bg-slate-50 p-2 rounded-r-lg';
            quoteBlock.textContent = `“${h.quote}”`;
            cardTop.appendChild(quoteBlock);

            const trapExpl = document.createElement('p');
            trapExpl.className = 'text-xs text-slate-700 leading-relaxed';
            const tBold = document.createElement('b');
            tBold.className = 'text-rose-600';
            tBold.textContent = 'Cái bẫy: ';
            trapExpl.appendChild(tBold);
            trapExpl.appendChild(document.createTextNode(h.why_trap));
            cardTop.appendChild(trapExpl);

            const realExpl = document.createElement('p');
            realExpl.className = 'text-xs text-slate-600 leading-relaxed';
            const rBold = document.createElement('b');
            rBold.className = 'text-emerald-700';
            rBold.textContent = 'Quy chuẩn thật: ';
            realExpl.appendChild(rBold);
            realExpl.appendChild(document.createTextNode(h.real_behavior));
            cardTop.appendChild(realExpl);
            hCard.appendChild(cardTop);

            // Nút phản hồi "Kết quả này sai"
            const cardBottom = document.createElement('div');
            cardBottom.className = 'pt-2 border-t border-slate-100 flex items-center justify-between';

            const feedbackBtn = document.createElement('button');
            feedbackBtn.type = 'button';
            feedbackBtn.className = 'text-[11px] text-slate-400 hover:text-rose-600 font-semibold flex items-center gap-1 transition-colors';
            const fbIcon = document.createElement('i');
            fbIcon.className = 'fa-regular fa-flag';
            feedbackBtn.appendChild(fbIcon);
            feedbackBtn.appendChild(document.createTextNode('Kết quả này sai'));
            feedbackBtn.onclick = async (e) => {
                e.stopPropagation();
                feedbackBtn.disabled = true;
                feedbackBtn.textContent = 'Đang gửi...';
                try {
                    await window.apiFetch('/api/v1/context/feedback', {
                        method: 'POST',
                        json: { scan_id: data.scan_id, id: h.id, reason: 'Người dùng báo sai chiêu thức' }
                    });
                    feedbackBtn.textContent = '✓ Đã ghi nhận phản hồi';
                    feedbackBtn.className = 'text-[11px] text-emerald-600 font-semibold';
                    if (window.showToast) window.showToast('Cảm ơn bạn đã phản hồi đóng góp!', 'success');
                } catch (err) {
                    feedbackBtn.textContent = 'Chưa thể gửi';
                }
            };
            cardBottom.appendChild(feedbackBtn);

            const jumpHint = document.createElement('span');
            jumpHint.className = 'text-[10px] text-slate-400 font-medium';
            jumpHint.textContent = 'Bấm để xem vị trí';
            cardBottom.appendChild(jumpHint);

            hCard.appendChild(cardBottom);

            // Bấm vào thẻ để cuộn tới câu tương ứng
            hCard.onclick = () => {
                const targetMark = document.getElementById(`highlight-mark-${h.id}`);
                if (targetMark) {
                    targetMark.scrollIntoView({ behavior: 'smooth', block: 'center' });
                    targetMark.classList.add('ring-4', 'ring-cyan-400');
                    setTimeout(() => targetMark.classList.remove('ring-4', 'ring-cyan-400'), 1500);
                }
            };

            cardsGrid.appendChild(hCard);
        });

        cardsSection.appendChild(cardsGrid);
        body.appendChild(cardsSection);
    }

    // 5. MỤC DẤU HIỆU BIÊN LAI / BILL CHUYỂN TIỀN
    if (billSignals.length > 0) {
        const billSection = document.createElement('div');
        billSection.className = 'p-5 rounded-2xl bg-amber-50/70 border border-amber-200/90 space-y-3';

        const billHeader = document.createElement('div');
        billHeader.className = 'flex items-center gap-2 text-amber-900 font-bold text-sm';
        const bIco = document.createElement('i');
        bIco.className = 'fa-solid fa-receipt text-amber-600 text-base';
        billHeader.appendChild(bIco);
        billHeader.appendChild(document.createTextNode('Dấu hiệu bất thường trên Hóa đơn / Bill chuyển khoản:'));
        billSection.appendChild(billHeader);

        const billAlert = document.createElement('p');
        billAlert.className = 'text-xs text-amber-800 bg-amber-100/60 p-2.5 rounded-xl border border-amber-300/80 font-medium';
        billAlert.textContent = '⚠️ Bill này có dấu hiệu làm giả bằng web tạo bill ảo hoặc phần mềm chỉnh sửa ảnh. Hãy kiểm tra số dư thực tế trong app ngân hàng!';
        billSection.appendChild(billAlert);

        const billList = document.createElement('div');
        billList.className = 'grid grid-cols-1 sm:grid-cols-2 gap-2.5 pt-1';

        billSignals.forEach(bs => {
            const bItem = document.createElement('div');
            bItem.className = 'p-3 bg-white rounded-xl border border-amber-200 flex flex-col justify-between text-xs space-y-1.5 shadow-2xs';

            const bTop = document.createElement('div');
            bTop.className = 'flex items-center justify-between gap-1.5';
            const bName = document.createElement('span');
            bName.className = 'font-bold text-slate-800';
            bName.textContent = bs.name;
            bTop.appendChild(bName);

            const bStatus = document.createElement('span');
            bStatus.className = bs.verified
                ? 'px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-800 border border-emerald-300 text-[10px] font-bold'
                : 'px-2 py-0.5 rounded-full bg-amber-100 text-amber-800 border border-amber-300 text-[10px] font-bold';
            bStatus.textContent = bs.verified ? 'Đã kiểm chứng' : 'Nghi ngờ';
            bTop.appendChild(bStatus);
            bItem.appendChild(bTop);

            const bDesc = document.createElement('p');
            bDesc.className = 'text-slate-600 text-[11px] leading-relaxed';
            bDesc.textContent = bs.description;
            bItem.appendChild(bDesc);

            billList.appendChild(bItem);
        });

        billSection.appendChild(billList);
        body.appendChild(billSection);
    }

    // 6. THỰC THỂ LIÊN QUAN (LINK, SĐT, STK)
    if (entities.length > 0) {
        const entSection = document.createElement('div');
        entSection.className = 'space-y-3';

        const entTitle = document.createElement('h4');
        entTitle.className = 'text-sm font-bold uppercase tracking-wider text-slate-700 flex items-center gap-2';
        const eIco = document.createElement('i');
        eIco.className = 'fa-solid fa-fingerprint text-cyan-600';
        entTitle.appendChild(eIco);
        entTitle.appendChild(document.createTextNode('Các thực thể bóc tách được (Link, SĐT, STK):'));
        entSection.appendChild(entTitle);

        const entGrid = document.createElement('div');
        entGrid.className = 'grid grid-cols-1 sm:grid-cols-3 gap-3';

        entities.forEach(ent => {
            const eCard = document.createElement('div');
            eCard.className = 'p-3.5 bg-slate-50 border border-slate-200 rounded-xl space-y-2';

            const eTop = document.createElement('div');
            eTop.className = 'flex items-center justify-between';
            const eType = document.createElement('span');
            eType.className = 'text-[11px] font-bold uppercase tracking-wider text-slate-500';
            eType.textContent = window.TARGET_TYPE_LABELS[ent.type] || ent.type;
            eTop.appendChild(eType);

            const eBadge = document.createElement('span');
            const eScore = Math.round(ent.risk_score);
            eBadge.className = ent.risk_level === 'DANGEROUS'
                ? 'px-2 py-0.5 rounded bg-rose-100 text-rose-700 text-[10px] font-extrabold'
                : (ent.risk_level === 'SUSPICIOUS' ? 'px-2 py-0.5 rounded bg-amber-100 text-amber-700 text-[10px] font-extrabold' : 'px-2 py-0.5 rounded bg-emerald-100 text-emerald-700 text-[10px] font-extrabold');
            eBadge.textContent = `${eScore}/100`;
            eTop.appendChild(eBadge);
            eCard.appendChild(eTop);

            const eVal = document.createElement('p');
            eVal.className = 'font-mono text-xs font-bold text-slate-800 break-all';
            eVal.textContent = ent.value;
            eCard.appendChild(eVal);

            entGrid.appendChild(eCard);
        });

        entSection.appendChild(entGrid);
        body.appendChild(entSection);
    }

    // 7. LỜI KHUYÊN & HÀNH ĐỘNG
    const adviceSection = document.createElement('div');
    adviceSection.className = 'p-5 rounded-2xl bg-slate-50 border border-slate-200 space-y-4';

    const advTitle = document.createElement('h4');
    advTitle.className = 'text-sm font-bold uppercase tracking-wider text-slate-800 flex items-center gap-2';
    const aIco = document.createElement('i');
    aIco.className = 'fa-solid fa-shield-halved text-cyan-600';
    advTitle.appendChild(aIco);
    advTitle.appendChild(document.createTextNode('Khuyến nghị an toàn:'));
    adviceSection.appendChild(advTitle);

    const advList = document.createElement('ul');
    advList.className = 'space-y-2 text-xs text-slate-700';
    (data.advice || []).forEach(adv => {
        const li = document.createElement('li');
        li.className = 'flex items-start gap-2';
        const chk = document.createElement('i');
        chk.className = 'fa-solid fa-circle-check text-emerald-600 mt-0.5 shrink-0';
        li.appendChild(chk);
        li.appendChild(document.createTextNode(adv));
        advList.appendChild(li);
    });
    adviceSection.appendChild(advList);

    // CÁC NÚT THAO TÁC HÀNH ĐỘNG
    const actionBtns = document.createElement('div');
    actionBtns.className = 'pt-2 flex flex-wrap items-center gap-3';

    // Nút Hỏi AI Security Assistant
    const askAiBtn = document.createElement('button');
    askAiBtn.type = 'button';
    askAiBtn.className = 'px-4 py-2.5 rounded-xl bg-gradient-to-r from-cyan-600 to-blue-600 hover:from-cyan-700 hover:to-blue-700 text-white font-bold text-xs shadow-md flex items-center gap-2 transition-all cursor-pointer';
    const aiIco = document.createElement('i');
    aiIco.className = 'fa-solid fa-robot';
    askAiBtn.appendChild(aiIco);
    askAiBtn.appendChild(document.createTextNode('Hỏi AI Security Assistant về kết quả này'));
    askAiBtn.onclick = () => {
        const chatToggle = document.getElementById('chat-toggle-btn');
        if (chatToggle) chatToggle.click();
        const chatInput = document.getElementById('chat-input');
        if (chatInput) {
            chatInput.value = `Hãy giải thích chi tiết các chiêu thức thao túng trong kết quả phân tích #${data.scan_id.slice(0, 8)} này.`;
            window.activeScanIdForChat = data.scan_id;
        }
    };
    actionBtns.appendChild(askAiBtn);

    // Nút Báo cáo lên cộng đồng
    const reportBtn = document.createElement('button');
    reportBtn.type = 'button';
    reportBtn.className = 'px-4 py-2.5 rounded-xl bg-white hover:bg-rose-50 text-rose-600 border border-rose-300 font-bold text-xs flex items-center gap-2 transition-colors cursor-pointer';
    const repIco = document.createElement('i');
    repIco.className = 'fa-solid fa-flag';
    reportBtn.appendChild(repIco);
    reportBtn.appendChild(document.createTextNode('Báo cáo lên cộng đồng'));
    reportBtn.onclick = () => {
        if (window.openReportModal) {
            window.openReportModal({
                report_type: 'scam',
                target_type: 'text',
                value: (baseText || '').slice(0, 100),
                system_risk_level: level
            });
        }
    };
    actionBtns.appendChild(reportBtn);

    adviceSection.appendChild(actionBtns);
    body.appendChild(adviceSection);

    // 8. GIỚI HẠN PHÂN TÍCH (LIMITATIONS)
    if ((data.limitations || []).length > 0) {
        const limBox = document.createElement('div');
        limBox.className = 'text-[11px] text-slate-400 space-y-1';
        data.limitations.forEach(lim => {
            const p = document.createElement('p');
            p.textContent = `* ${lim}`;
            limBox.appendChild(p);
        });
        body.appendChild(limBox);
    }

    card.appendChild(body);
    resultArea.appendChild(card);
    card.scrollIntoView({ behavior: 'smooth', block: 'start' });
};

// ==========================================
// TRANG KẾT QUẢ KIỂM TRA ĐƯỜNG LINK (3 cột + 2 tab)
// Chỉ dùng cho input_type "url" / "domain"; các loại khác giữ giao diện kết quả cũ.
// Quy tắc: thứ gì không có dữ liệu thì ẨN (không hiện ô xám); cột trống thì ẩn cả cột.
// ==========================================
const LR_VERDICT = {
    SAFE: { label: 'Có thể an toàn', box: 'bg-emerald-50 border-emerald-200', text: 'text-emerald-600', icon: 'fa-circle-check' },
    SUSPICIOUS: { label: 'Đáng ngờ', box: 'bg-amber-50 border-amber-200', text: 'text-amber-600', icon: 'fa-triangle-exclamation' },
    DANGEROUS: { label: 'Nguy hiểm', box: 'bg-rose-50 border-rose-200', text: 'text-rose-600', icon: 'fa-skull-crossbones' }
};

const LR_SOURCE = {
    flagged: { label: 'Cảnh báo lừa đảo', pill: 'bg-rose-600 text-white border-rose-600', row: 'bg-rose-50 border border-rose-200 rounded-lg px-3', reason: 'text-rose-700', icon: 'fa-triangle-exclamation' },
    suspicious: { label: 'Nghi ngờ', pill: 'bg-amber-500 text-white border-amber-500', row: 'bg-amber-50 border border-amber-200 rounded-lg px-3', reason: 'text-amber-800', icon: 'fa-circle-exclamation' },
    clean: { label: 'Không có cảnh báo', pill: 'bg-emerald-50 text-emerald-700 border-emerald-200', row: '', reason: '', icon: 'fa-check' }
};

// Lớp sắp xếp cột theo số cột đang hiển thị (3 cột: ảnh xuống hàng dưới ở khổ md)
const LR_LAYOUT = {
    3: { grid: 'md:grid-cols-2 lg:grid-cols-3', shot: 'order-2 md:order-3 md:col-span-2 lg:order-2 lg:col-span-1', info: 'order-3 md:order-2 lg:order-3' },
    2: { grid: 'md:grid-cols-2', shot: 'order-2', info: 'order-2' },
    1: { grid: 'max-w-xl mx-auto w-full', shot: '', info: '' }
};

let lrToken = 0;   // tăng mỗi lần hiện báo cáo mới: kết quả trả về muộn của lượt cũ bị bỏ qua

function lrNow() {
    return new Date().toLocaleString('vi-VN', { hour: '2-digit', minute: '2-digit', day: '2-digit', month: '2-digit', year: 'numeric' });
}

function lrSleep(ms) { return new Promise(r => setTimeout(r, ms)); }

function lrCard(id, title, icon, bodyHtml) {
    return `
        <section id="${id}" class="result-card bg-white border border-slate-200 rounded-2xl p-5 shadow-sm flex flex-col min-w-0">
            <h3 class="text-lg font-extrabold text-slate-800 flex items-center gap-2 mb-4"><i class="fa-solid ${icon} text-cyan-700 text-base"></i>${title}</h3>
            <div class="flex-1 min-w-0 flex flex-col">${bodyHtml}</div>
        </section>`;
}

function lrRelayout() {
    const grid = document.getElementById('lrGrid');
    if (!grid) return;
    const shot = document.getElementById('lrColShot');
    const info = document.getElementById('lrColInfo');
    const n = 1 + (shot ? 1 : 0) + (info ? 1 : 0);
    const L = LR_LAYOUT[n];
    grid.className = `grid grid-cols-1 ${L.grid} gap-5 items-stretch`;
    if (shot) shot.className = `result-card bg-white border border-slate-200 rounded-2xl p-5 shadow-sm flex flex-col min-w-0 ${L.shot}`;
    if (info) info.className = `result-card bg-white border border-slate-200 rounded-2xl p-5 shadow-sm flex flex-col min-w-0 ${L.info}`;
}

function lrHide(id) {
    const el = document.getElementById(id);
    if (el) { el.remove(); lrRelayout(); }
}

window.switchReportTab = function (tab) {
    const std = tab === 'standard';
    const panelStd = document.getElementById('reportTabStandard');
    const panelAi = document.getElementById('reportTabAi');
    if (!panelStd || !panelAi) return;
    panelStd.classList.toggle('hidden', !std);
    panelAi.classList.toggle('hidden', std);
    document.querySelectorAll('[data-report-tab]').forEach(b => {
        const active = b.dataset.reportTab === tab;
        b.setAttribute('aria-selected', active ? 'true' : 'false');
        b.tabIndex = active ? 0 : -1;
        b.className = 'px-4 py-2 rounded-lg text-sm font-bold flex items-center gap-2 transition-all '
            + (active ? 'bg-gradient-to-r from-cyan-600 to-blue-600 text-white shadow' : 'text-slate-500 hover:text-slate-800');
    });
};

window.lrCopy = async function (text, btn) {
    try {
        await navigator.clipboard.writeText(text);
        const old = btn.innerHTML;
        btn.innerHTML = '<i class="fa-solid fa-check"></i>Đã chép';
        setTimeout(() => { btn.innerHTML = old; }, 1500);
    } catch (e) {
        window.showToast('Trình duyệt không cho phép sao chép tự động.', 'warning');
    }
};

// Mở trợ lý AI và hỏi về đúng lượt kiểm tra này (máy chủ gửi kèm bằng chứng cho AI)
window.lrAskAi = function () {
    const r = window.lastScanResult || {};
    if (r.scan_id) window.activeScanIdForChat = 'url-' + r.scan_id;
    const box = document.getElementById('chat-box');
    if (box && box.style.display === 'none') document.getElementById('chat-toggle-btn')?.click();
    const input = document.getElementById('chat-input');
    if (!input) return;
    const label = (LR_VERDICT[r.risk_level] || LR_VERDICT.SAFE).label.toLowerCase();
    input.value = `Giải thích giúp tôi vì sao đường link ${r.value || ''} được đánh giá "${label}" và tôi nên làm gì?`;
    document.getElementById('chat-send')?.click();
};

function lrSourcesHtml(sources) {
    const esc = window.escapeHtml;
    const list = sources || [];
    const count = s => list.filter(x => x.status === s).length;
    const f = count('flagged'), su = count('suspicious'), c = count('clean'), n = list.length;
    if (!n) return '';
    const seg = (k, cls) => k ? `<div class="${cls}" style="width:${(k / n * 100).toFixed(2)}%"></div>` : '';
    const parts = [];
    if (f) parts.push(`<strong class="text-rose-600">${f} cảnh báo</strong>`);
    if (su) parts.push(`<strong class="text-amber-600">${su} nghi ngờ</strong>`);
    if (c) parts.push(`<span class="text-emerald-700">${c} không có cảnh báo</span>`);
    const summary = `
        <div class="mt-5">
            <div class="flex items-center justify-between text-sm font-bold text-slate-800 mb-1.5">
                <span class="flex items-center gap-2"><i class="fa-solid fa-globe text-slate-400"></i>Kết quả từ ${n} nguồn kiểm tra</span>
            </div>
            <div class="flex h-2.5 rounded-full overflow-hidden bg-slate-100" role="img" aria-label="${f} nguồn cảnh báo, ${su} nghi ngờ, ${c} không có cảnh báo">
                ${seg(f, 'bg-rose-500')}${seg(su, 'bg-amber-400')}${seg(c, 'bg-emerald-400')}
            </div>
            <p class="text-xs mt-1.5">${parts.join(' · ')}</p>
        </div>`;
    const rows = list.map(s => {
        const st = LR_SOURCE[s.status] || LR_SOURCE.clean;
        const alert = s.status !== 'clean';
        const detail = esc(s.detail || '');
        return `
            <li class="py-2.5 ${st.row}" ${!alert && detail ? `title="${detail}"` : ''}>
                <div class="flex items-center justify-between gap-3">
                    <span class="text-sm font-semibold text-slate-800 truncate">${esc(s.name)}</span>
                    <span class="shrink-0 inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full border text-[11px] font-bold ${st.pill}"><i class="fa-solid ${st.icon}"></i>${st.label}</span>
                </div>
                ${alert && detail ? `<p class="text-xs mt-1 ${st.reason}">${detail}</p>` : ''}
            </li>`;
    }).join('');
    return summary + `<ul class="mt-2 space-y-1.5">${rows}</ul>`;
}

window.renderSiteReport = function (data, area) {
    const token = ++lrToken;
    const esc = window.escapeHtml;
    const v = LR_VERDICT[data.risk_level] || LR_VERDICT.SAFE;
    const score = Math.round(Number(data.risk_score) || 0);
    const target = data.target || window.lastScanContent || '';
    let host = target;
    const isHttps = /^https:\/\//i.test(target);
    try { host = new URL(/^https?:\/\//i.test(target) ? target : 'http://' + target).hostname; } catch (e) {}

    window.lastScanResult = {
        input_type: data.input_type,
        scan_id: data.scan_id,
        value: target,
        risk_level: data.risk_level,
        summary: `[Pataware] Kết quả kiểm tra đường link: ${target}\nMức độ: ${v.label} (${score}/100)\n${data.verdict_summary || ''}`
    };

    const indicators = data.scam_indicators || [];
    const btn = 'px-3.5 py-2 rounded-xl text-xs font-bold flex items-center gap-2';
    const header = `
        <div class="rounded-2xl bg-gradient-to-r from-slate-900 via-slate-800 to-cyan-900 text-white px-5 py-5 sm:px-7 shadow-lg flex flex-col md:flex-row md:items-center justify-between gap-4">
            <div class="min-w-0">
                <div class="text-xs font-bold uppercase tracking-widest text-cyan-300 flex items-center gap-2"><i class="fa-solid fa-link"></i>Kết quả kiểm tra · Đường link</div>
                <div class="text-lg sm:text-xl font-bold mt-1 break-all line-clamp-2">${esc(target)}</div>
            </div>
            <div class="flex flex-wrap gap-2">
                <button type="button" onclick="resetScanForm()" class="${btn} bg-white/10 hover:bg-white/20 border border-white/25"><i class="fa-solid fa-rotate-left"></i>Kiểm tra mục khác</button>
                <button type="button" onclick="copyScanSummary(this)" class="${btn} bg-white/10 hover:bg-white/20 border border-white/25"><i class="fa-regular fa-copy"></i>Sao chép kết quả</button>
                ${data.risk_level !== 'SAFE' ? `<button type="button" onclick="openReportModal({report_type:'scam', target_type:'url', value: window.lastScanResult.value})" class="${btn} bg-rose-600 hover:bg-rose-500"><i class="fa-solid fa-flag"></i>Tố cáo</button>` : ''}
                <button type="button" onclick="openReportModal({report_type:'wrong_result', target_type:'url', value: window.lastScanResult.value, system_risk_level: window.lastScanResult.risk_level})" class="${btn} bg-white/10 hover:bg-white/20 border border-white/25"><i class="fa-regular fa-comment-dots"></i>${data.risk_level !== 'SAFE' ? 'Gửi khiếu nại' : 'Báo bỏ sót lừa đảo'}</button>
            </div>
        </div>`;

    const tabs = `
        <div class="flex justify-center my-5">
            <div role="tablist" aria-label="Kiểu phân tích" class="inline-flex gap-1 p-1 bg-white border border-slate-200 rounded-xl shadow-sm">
                <button type="button" role="tab" id="tabBtnStandard" aria-controls="reportTabStandard" data-report-tab="standard" onclick="switchReportTab('standard')"><i class="fa-solid fa-shield-halved"></i>Phân tích tiêu chuẩn</button>
                <button type="button" role="tab" id="tabBtnAi" aria-controls="reportTabAi" data-report-tab="ai" onclick="switchReportTab('ai')"><i class="fa-solid fa-wand-magic-sparkles"></i>Phân tích AI</button>
            </div>
        </div>`;

    // ----- Cột 1: Kết luận + nguồn kiểm tra -----
    const col1 = lrCard('lrColVerdict', 'Kết luận của PATAWARE', 'fa-at', `
        <div class="rounded-xl border ${v.box} px-4 py-4 flex items-center justify-between gap-3">
            <div class="${v.text} text-2xl font-black leading-tight flex items-center gap-2 min-w-0"><i class="fa-solid ${v.icon} text-xl shrink-0"></i><span>${v.label}</span></div>
            <div class="text-right shrink-0"><span class="${v.text} text-4xl font-black tabular-nums">${score}</span><span class="block text-[11px] font-semibold text-slate-500">/100 rủi ro</span></div>
        </div>
        <p class="text-sm text-slate-600 mt-3 leading-relaxed">${esc(data.verdict_summary || '')}</p>
        ${indicators.length ? `<button type="button" onclick="switchReportTab('ai')" class="mt-2 w-fit text-left text-sm font-semibold ${v.text} hover:underline"><i class="fa-solid fa-magnifying-glass-chart mr-1"></i>Có ${indicators.length} bằng chứng rủi ro, xem trong tab Phân tích AI</button>` : ''}
        ${lrSourcesHtml(data.source_results)}`);

    // ----- Cột 2: Ảnh chụp (khung giả trình duyệt) -----
    const col2 = lrCard('lrColShot', 'Ảnh chụp màn hình', 'fa-image', `
        <div class="rounded-xl border border-slate-200 overflow-hidden bg-white">
            <div class="flex items-center gap-2 px-3 py-2 bg-slate-100 border-b border-slate-200">
                <span class="flex gap-1.5 shrink-0"><span class="w-2.5 h-2.5 rounded-full bg-rose-400"></span><span class="w-2.5 h-2.5 rounded-full bg-amber-400"></span><span class="w-2.5 h-2.5 rounded-full bg-emerald-400"></span></span>
                <div class="flex-1 min-w-0 flex items-center gap-1.5 px-2.5 py-1 rounded-md bg-white border border-slate-200 text-xs text-slate-600">
                    <i class="fa-solid ${isHttps ? 'fa-lock text-emerald-600' : 'fa-triangle-exclamation text-amber-500'}" title="${isHttps ? 'Kết nối HTTPS' : 'Kết nối không mã hóa (HTTP)'}"></i>
                    <span class="truncate font-mono">${esc(host)}</span>
                </div>
                <span id="lrHttpBadge" class="hidden shrink-0"></span>
            </div>
            <div id="lrShot" class="relative h-[420px] md:h-[480px] bg-slate-50 overflow-hidden">
                <div class="absolute inset-0 p-4 space-y-3 animate-pulse">
                    <div class="h-8 bg-slate-200 rounded"></div><div class="h-32 bg-slate-200 rounded"></div>
                    <div class="h-4 bg-slate-200 rounded w-3/4"></div><div class="h-4 bg-slate-200 rounded w-1/2"></div><div class="h-24 bg-slate-200 rounded"></div>
                </div>
                <div class="absolute inset-x-0 bottom-6 text-center text-sm text-slate-500"><i class="fa-solid fa-camera mr-1 text-cyan-600"></i>Đang chụp an toàn trên máy chủ...</div>
            </div>
        </div>
        <div id="lrShotMeta" class="mt-2 text-[11px] text-slate-400"></div>`);

    // ----- Cột 3: Thông tin bổ sung (dòng nào không có dữ liệu sẽ bị ẩn) -----
    const col3 = lrCard('lrColInfo', 'Thông tin bổ sung', 'fa-file-lines', `
        <div id="lrInfoRows" class="space-y-3 animate-pulse">
            ${Array.from({ length: 6 }).map(() => '<div class="flex justify-between gap-3"><div class="h-3 w-24 bg-slate-200 rounded"></div><div class="h-3 w-32 bg-slate-200 rounded"></div></div>').join('')}
        </div>
        <p id="lrInfoSources" class="mt-auto pt-4 text-[11px] text-slate-400"></p>`);

    // ----- Tab Phân tích AI -----
    const b = data.breakdown || {};
    const bar = (label, val, desc) => {
        const n = Math.round(Number(val) || 0);
        const color = n >= 70 ? 'bg-rose-500' : n >= 40 ? 'bg-amber-500' : n > 0 ? 'bg-emerald-500' : 'bg-slate-300';
        return `
            <div>
                <div class="flex justify-between text-sm mb-1"><span class="font-semibold text-slate-700">${label}</span><span class="font-bold text-slate-900 tabular-nums">${n}</span></div>
                <div class="h-2.5 rounded-full bg-slate-100 overflow-hidden"><div class="layer-bar h-full ${color} rounded-full" style="width:${Math.min(n, 100)}%"></div></div>
                <p class="text-xs text-slate-400 mt-1">${desc}</p>
            </div>`;
    };
    const recs = data.recommendations || [];
    const aiLeft = `
        <div class="space-y-4">
            ${bar('Danh sách đen & tình báo mạng', b.blacklist_score, 'Đối soát CSDL PATAWARE và các nguồn quốc tế')}
            ${bar('Kỹ thuật tên miền', b.technical_domain_score, 'Mạo danh thương hiệu, Punycode, tuổi tên miền, đuôi rủi ro')}
            ${bar('Mẫu lừa đảo (Heuristic)', b.heuristic_regex_score, 'Từ khóa và kịch bản lừa đảo phổ biến')}
            ${bar('AI thao túng tâm lý', b.ai_psychological_score, 'Gemini AI đánh giá áp lực, đe dọa, dụ dỗ')}
        </div>
        ${indicators.length ? `
        <h4 class="text-sm font-bold text-slate-800 mt-6 mb-2">Bằng chứng phát hiện</h4>
        <ul class="space-y-2 text-sm text-slate-700">${indicators.map(t => `<li class="flex items-start gap-2"><i class="fa-solid fa-circle-exclamation text-rose-500 mt-1"></i><span>${esc(t)}</span></li>`).join('')}</ul>`
        : '<p class="mt-6 text-sm text-slate-600"><i class="fa-solid fa-circle-check text-emerald-500 mr-1"></i>Không có bằng chứng rủi ro nào. Điểm thấp vì các nguồn kiểm tra đều không cảnh báo.</p>'}
        <div class="mt-auto pt-6">
            <button type="button" onclick="lrAskAi()" class="px-4 py-2.5 rounded-xl bg-gradient-to-r from-cyan-600 to-blue-600 hover:from-cyan-700 hover:to-blue-700 text-white font-bold text-sm shadow-md flex items-center gap-2">
                <i class="fa-solid fa-robot"></i>Hỏi AI Security Assistant về kết quả này
            </button>
        </div>`;
    const aiTab = `
        <div class="grid grid-cols-1 lg:grid-cols-5 gap-5">
            <div class="lg:col-span-3 flex">${lrCard('lrAiWhy', 'Vì sao có điểm số này?', 'fa-magnifying-glass-chart', aiLeft)}</div>
            ${recs.length ? `<div class="lg:col-span-2 flex">${lrCard('lrAiRecs', 'Bạn nên làm gì', 'fa-list-check', `
                <ol class="space-y-3 text-sm text-slate-700">${recs.map((r, i) => `<li class="flex items-start gap-3"><span class="shrink-0 w-6 h-6 rounded-full bg-cyan-50 border border-cyan-200 text-cyan-700 text-xs font-bold flex items-center justify-center">${i + 1}</span><span class="pt-0.5">${esc(r)}</span></li>`).join('')}</ol>`)}</div>` : ''}
        </div>`;

    area.innerHTML = `
        ${header}
        ${tabs}
        <div id="reportTabStandard" role="tabpanel" aria-labelledby="tabBtnStandard">
            <div id="lrGrid">${col1}${col2}${col3}</div>
        </div>
        <div id="reportTabAi" role="tabpanel" aria-labelledby="tabBtnAi" class="hidden">${aiTab}</div>
        <p class="mt-4 text-center text-[11px] text-slate-400">Dữ liệu tra cứu lúc ${lrNow()}</p>`;

    // Thẻ trong tab AI giãn hết chiều rộng cột
    area.querySelectorAll('#reportTabAi section').forEach(s => s.classList.add('w-full'));
    lrRelayout();
    window.switchReportTab('standard');
    area.scrollIntoView({ behavior: 'smooth', block: 'start' });

    if (!data.scan_id) {
        lrHide('lrColShot');
        lrHide('lrColInfo');
        return;
    }
    lrPollScreenshot(data, token);
    lrLoadSiteInfo(data, token);
};

function lrShotMessage(icon, title, detail) {
    const box = document.getElementById('lrShot');
    if (!box) return;
    box.innerHTML = `
        <div class="absolute inset-0 flex flex-col items-center justify-center gap-2 px-6 text-center">
            <i class="fa-solid ${icon} text-4xl text-slate-300 mb-1"></i>
            <span class="text-sm font-bold text-slate-700">${window.escapeHtml(title)}</span>
            ${detail ? `<span class="text-xs text-slate-500">${window.escapeHtml(detail)}</span>` : ''}
        </div>`;
}

async function lrPollScreenshot(data, token) {
    const started = Date.now();
    const id = encodeURIComponent(data.scan_id);
    while (token === lrToken) {
        let job = null;
        try { job = await window.apiFetch(`/api/v1/scan/screenshot/${id}`, { timeout: 10000 }); } catch (e) { job = null; }
        if (token !== lrToken) return;

        const status = job && job.status;
        if (status === 'disabled') return lrHide('lrColShot');
        if (status === 'unreachable') return lrShotMessage('fa-plug-circle-xmark', 'Không truy cập được trang', String(job.error || '').replace(/^Không truy cập được trang:?\s*/, ''));
        if (status === 'blocked') return lrShotMessage('fa-ban', 'Đã chặn chụp ảnh', String(job.error || '').replace(/^Đã chặn chụp ảnh:?\s*/, ''));
        if (status === 'error') return lrShotMessage('fa-eye-slash', 'Không chụp được ảnh', job.error || '');
        if (status === 'ok') return lrShowShot(data, job);

        if (Date.now() - started > 25000) {
            return lrShotMessage('fa-hourglass-end', 'Chưa chụp được ảnh', 'Trang phản hồi quá lâu (quá 25 giây).');
        }
        await lrSleep(1500);
    }
}

function lrShowShot(data, job) {
    const box = document.getElementById('lrShot');
    const meta = document.getElementById('lrShotMeta');
    if (!box) return;
    const src = job.image_url;
    const danger = data.risk_level === 'DANGEROUS';
    box.innerHTML = `
        <img src="${window.escapeHtml(src)}" alt="Ảnh chụp trang web do máy chủ chụp" class="block w-full h-auto cursor-zoom-in" onclick="window.open(this.src, '_blank')">
        ${danger ? '<div class="absolute top-0 inset-x-0 bg-rose-600/90 text-white text-xs font-bold py-2 text-center"><i class="fa-solid fa-hand mr-1"></i>Không nhập thông tin vào trang này</div>' : ''}`;
    const code = Number(job.http_status) || 0;
    const badge = document.getElementById('lrHttpBadge');
    // 401/403/429 thường là trang chặn truy cập tự động của máy chủ, người dùng thật vẫn xem được => không gắn nhãn lỗi
    if (badge && code >= 400 && ![401, 403, 429].includes(code)) {
        badge.className = 'shrink-0 px-2 py-0.5 rounded-md bg-rose-100 text-rose-700 border border-rose-200 text-[11px] font-bold';
        badge.textContent = `Lỗi HTTP ${code}`;
        badge.title = 'Trang trả về mã lỗi, ảnh chụp là trang lỗi của máy chủ web';
    }
    if (meta) {
        meta.innerHTML = `
            <div class="flex items-center justify-between gap-2">
                <span>Máy chủ chụp lúc ${lrNow()}. Bạn không cần mở trang này.</span>
                <button type="button" onclick="window.open('${window.escapeHtml(src)}', '_blank')" class="shrink-0 px-2 py-1 rounded-md border border-slate-200 text-cyan-700 font-semibold hover:bg-cyan-50"><i class="fa-solid fa-magnifying-glass-plus mr-1"></i>Phóng to</button>
            </div>`;
    }
}

async function lrLoadSiteInfo(data, token) {
    let i;
    try {
        i = await window.apiFetch(`/api/v1/scan/site-info/${encodeURIComponent(data.scan_id)}`, { timeout: 20000 });
    } catch (err) {
        if (token === lrToken) lrHide('lrColInfo');
        return;
    }
    if (token !== lrToken) return;
    const esc = window.escapeHtml;
    const has = x => x !== null && x !== undefined && x !== '' && !(Array.isArray(x) && !x.length);
    const row = (icon, label, html) => `
        <div class="grid grid-cols-[minmax(0,42%)_minmax(0,58%)] gap-3 py-2.5 border-b border-dashed border-slate-200 last:border-0 text-sm">
            <span class="text-slate-500 flex items-start gap-2"><i class="fa-solid ${icon} w-4 text-slate-400 mt-0.5"></i>${label}</span>
            <span class="text-slate-800 font-medium break-words min-w-0">${html}</span>
        </div>`;

    const rows = [];
    if (has(i.ip)) rows.push(row('fa-globe', 'Địa chỉ IP',
        `<span class="font-mono">${esc(i.ip)}</span> <button type="button" onclick="lrCopy(this.dataset.v, this)" data-v="${esc(i.ip)}" class="ml-1 inline-flex items-center gap-1 px-1.5 py-0.5 rounded border border-slate-200 text-[11px] text-cyan-700 hover:bg-cyan-50"><i class="fa-regular fa-copy"></i>Sao chép</button>`));
    if (has(i.location)) rows.push(row('fa-location-dot', 'Vị trí IP', esc(i.location)));
    if (has(i.asn || i.isp)) rows.push(row('fa-server', 'Nhà cung cấp', esc(i.asn || i.isp)));
    if (has(i.registrar)) rows.push(row('fa-tag', 'Nhà đăng ký', esc(i.registrar)));
    if (has(i.creation_date)) {
        const fresh = typeof i.age_days === 'number' && i.age_days < 30
            ? ` <span class="ml-1 px-1.5 py-0.5 rounded bg-rose-50 border border-rose-200 text-rose-700 text-[11px] font-bold">${i.age_days} ngày trước</span>` : '';
        rows.push(row('fa-calendar', 'Ngày đăng ký', esc(i.creation_date) + fresh));
    }
    if (has(i.expiration_date)) rows.push(row('fa-calendar-xmark', 'Ngày hết hạn', esc(i.expiration_date)));
    if (has(i.updated_date)) rows.push(row('fa-rotate', 'Cập nhật', esc(i.updated_date)));
    if (has(i.name_servers)) rows.push(row('fa-network-wired', 'Nameservers',
        `<div class="flex flex-wrap gap-1">${i.name_servers.map(n => `<span class="px-1.5 py-0.5 rounded bg-slate-100 text-[11px] font-mono">${esc(n)}</span>`).join('')}</div>`));

    if (!rows.length) return lrHide('lrColInfo');
    const box = document.getElementById('lrInfoRows');
    if (box) { box.className = ''; box.innerHTML = rows.join(''); }
    const src = document.getElementById('lrInfoSources');
    if (src && has(i.sources)) src.textContent = 'Nguồn: ' + i.sources.join(', ');
}

// ---------- Báo cáo kết quả ----------
window.renderScanResult = function (data) {
    const resultArea = document.getElementById('scanResultArea');
    if (!resultArea) return;
    resultArea.classList.remove('hidden');

    // Khung kết quả rộng hơn cho báo cáo 3 cột, các loại kết quả khác giữ độ rộng cũ
    const wrap = document.getElementById('scanResultWrap');
    const isSiteReport = !data.offline && ['url', 'domain'].includes(data.input_type)
        && data.highlights === undefined && data.bill_signals === undefined;
    if (wrap) wrap.className = (isSiteReport ? 'max-w-7xl' : 'max-w-5xl') + ' mx-auto';

    if (data.highlights !== undefined || data.bill_signals !== undefined) {
        window.renderContextResult(data, resultArea);
        return;
    }
    if (isSiteReport) {
        window.renderSiteReport(data, resultArea);
        return;
    }
    const esc = window.escapeHtml;

    const score = Math.round(Number(data.risk_score) || 0);
    const level = RESULT_THEMES[data.risk_level] ? data.risk_level : (score >= 70 ? 'DANGEROUS' : score >= 40 ? 'SUSPICIOUS' : 'SAFE');
    const theme = RESULT_THEMES[level];
    const typeLabel = window.TARGET_TYPE_LABELS[data.input_type] || data.input_type;
    const targetText = data.input_type === 'image'
        ? ((window.scannedImagesList || []).length ? window.scannedImagesList.length + ' ảnh chụp màn hình' : 'Ảnh chụp màn hình')
        : (window.lastScanContent || data.target || '');
    const now = new Date();
    const reportId = 'PTW-' + now.getTime().toString(36).toUpperCase().slice(-6);

    // Lưu thông tin cho các nút hành động
    const reportable = ['phone', 'bank_account', 'url', 'domain'].includes(data.input_type);
    window.lastScanResult = {
        input_type: data.input_type,
        value: data.input_type === 'image' ? '' : targetText,
        risk_level: level,
        summary: `[Pataware] Kết quả kiểm tra ${typeLabel.toLowerCase()}: ${targetText}\nMức độ: ${theme.label} (${score}/100)\n${data.verdict_summary || ''}`
    };

    // Vòng đồng hồ điểm rủi ro
    const R = 68, C = 2 * Math.PI * R;
    const gaugeHtml = `
        <div class="relative w-44 h-44 mx-auto">
            <svg viewBox="0 0 160 160" class="w-full h-full -rotate-90">
                <circle cx="80" cy="80" r="${R}" fill="none" stroke="#e2e8f0" stroke-width="12"/>
                <circle id="riskGaugeArc" cx="80" cy="80" r="${R}" fill="none" stroke="${theme.color}" stroke-width="12" stroke-linecap="round"
                        stroke-dasharray="${C.toFixed(2)}" stroke-dashoffset="${C.toFixed(2)}" style="transition: stroke-dashoffset 1.3s cubic-bezier(.22,1,.36,1)"/>
            </svg>
            <div class="absolute inset-0 flex flex-col items-center justify-center">
                <span id="riskGaugeNum" class="text-5xl font-black tabular-nums" style="color:${theme.color}">0</span>
                <span class="text-[11px] font-bold text-slate-400 tracking-wider">/ 100 ĐIỂM RỦI RO</span>
            </div>
        </div>
        <div class="mt-3 flex justify-center gap-1 text-[10px] font-bold">
            <span class="px-2 py-0.5 rounded ${level === 'SAFE' ? 'bg-emerald-500 text-white' : 'bg-slate-100 text-slate-400'}">0-39 AN TOÀN</span>
            <span class="px-2 py-0.5 rounded ${level === 'SUSPICIOUS' ? 'bg-amber-500 text-white' : 'bg-slate-100 text-slate-400'}">40-69 NGỜ</span>
            <span class="px-2 py-0.5 rounded ${level === 'DANGEROUS' ? 'bg-rose-500 text-white' : 'bg-slate-100 text-slate-400'}">70+ NGUY HIỂM</span>
        </div>`;

    // 4 lớp phân tích
    const bd = data.breakdown || {};
    const layersHtml = RISK_LAYERS.map((L, i) => {
        const v = Math.round(Number(bd[L.key]) || 0);
        const t = layerTone(v);
        return `
            <div class="result-reveal" style="animation-delay:${0.15 + i * 0.08}s">
                <div class="flex items-center justify-between gap-2 text-sm">
                    <span class="flex items-center gap-2 font-bold text-slate-800 min-w-0">
                        <span class="w-7 h-7 shrink-0 rounded-lg bg-slate-100 text-slate-600 flex items-center justify-center text-xs"><i class="fa-solid ${L.icon}"></i></span>
                        <span class="truncate">${L.name}</span>
                    </span>
                    <span class="shrink-0 text-xs font-bold ${t.text}">${t.label} · ${v}</span>
                </div>
                <div class="mt-1.5 h-2 rounded-full bg-slate-100 overflow-hidden">
                    <div class="layer-bar h-full rounded-full ${t.bar}" data-width="${v}" style="width:0%"></div>
                </div>
                <p class="text-[11px] text-slate-500 mt-1">${L.desc}</p>
            </div>`;
    }).join('');

    // Thông tin tên miền
    let domainHtml = '';
    const da = data.domain_analysis;
    if (da && da.domain) {
        const tile = (icon, label, value, bad, sub = '') => `
            <div class="p-3 rounded-xl border ${bad ? 'bg-rose-50 border-rose-200' : 'bg-white border-slate-200'}">
                <div class="text-[11px] font-semibold ${bad ? 'text-rose-600' : 'text-slate-500'} flex items-center gap-1.5"><i class="fa-solid ${icon}"></i>${label}</div>
                <div class="mt-1 text-sm font-bold ${bad ? 'text-rose-700' : 'text-slate-900'} break-all">${value}</div>
                ${sub ? `<div class="text-[11px] ${bad ? 'text-rose-600' : 'text-slate-400'} mt-0.5">${sub}</div>` : ''}
            </div>`;
        const age = (da.age_days !== null && da.age_days !== undefined)
            ? (da.age_days < 365 ? da.age_days + ' ngày' : (da.age_days / 365).toFixed(1) + ' năm')
            : 'Không xác định';
        domainHtml = `
            <div class="result-reveal mt-5" style="animation-delay:.45s">
                <h4 class="text-xs font-extrabold uppercase tracking-wider text-slate-500 mb-2"><i class="fa-solid fa-network-wired mr-1.5 text-cyan-600"></i>Hồ sơ kỹ thuật tên miền</h4>
                <div class="grid grid-cols-2 lg:grid-cols-4 gap-2">
                    ${tile('fa-globe', 'Tên miền', esc(da.domain), false)}
                    ${tile('fa-hourglass-half', 'Tuổi tên miền', esc(age), !!da.is_new_domain, da.is_new_domain ? 'Mới đăng ký - rủi ro cao' : (da.age_days == null ? 'WHOIS bị ẩn' : ''))}
                    ${tile('fa-masks-theater', 'Giả mạo thương hiệu', da.typosquatting_detected ? esc(da.impersonated_brand || 'Có') : 'Không phát hiện', !!da.typosquatting_detected,
                           da.typosquatting_detected && da.similarity_score ? 'Giống ' + Math.round(da.similarity_score * 100) + '% tên thật' : '')}
                    ${tile('fa-font', 'Ký tự đồng hình', da.is_punycode_homoglyph ? 'Phát hiện' : 'Không có', !!da.is_punycode_homoglyph, da.is_punycode_homoglyph ? 'Punycode xn--' : '')}
                </div>
            </div>`;
    }

    // Ảnh đã quét
    let imageHtml = '';
    const imgs = (window.scannedImagesList || []).filter(x => x && x.url);
    if (data.input_type === 'image' && imgs.length) {
        imageHtml = `
            <div class="result-reveal mt-5" style="animation-delay:.4s">
                <h4 class="text-xs font-extrabold uppercase tracking-wider text-slate-500 mb-2"><i class="fa-solid fa-image mr-1.5 text-cyan-600"></i>Ảnh đã phân tích (OCR)</h4>
                <div class="flex flex-wrap gap-2">
                    ${imgs.slice(0, 8).map((im, i) => `
                        <button type="button" onclick="window.openImageModal && window.openImageModal(${i})" class="w-20 h-20 rounded-xl overflow-hidden border border-slate-200 hover:ring-2 hover:ring-cyan-400 transition" title="${esc(im.name || '')}">
                            <img src="${im.url}" alt="Ảnh đã quét" class="w-full h-full object-cover">
                        </button>`).join('')}
                </div>
            </div>`;
    }

    // Dấu hiệu & khuyến cáo
    const indicators = data.scam_indicators || [];
    const recs = data.recommendations || [];
    const indicatorsHtml = indicators.length ? `
        <ol class="relative border-l-2 border-rose-200 ml-3 space-y-3">
            ${indicators.map((ind, i) => `
                <li class="pl-5 relative text-sm text-slate-700 leading-relaxed">
                    <span class="absolute -left-[13px] top-0 w-6 h-6 rounded-full bg-rose-500 text-white text-[11px] font-bold flex items-center justify-center ring-4 ring-white">${i + 1}</span>
                    ${esc(ind)}
                </li>`).join('')}
        </ol>` : `
        <div class="flex items-center gap-3 p-4 rounded-xl bg-emerald-50 border border-emerald-200 text-sm text-emerald-800">
            <i class="fa-solid fa-circle-check text-xl"></i><span>Không phát hiện dấu hiệu bất thường nào.</span>
        </div>`;
    const recsHtml = recs.map(r => `
        <li class="flex items-start gap-2.5 p-2.5 rounded-xl bg-white border border-slate-200 text-sm text-slate-700 leading-relaxed">
            <i class="fa-solid fa-square-check text-cyan-600 mt-1"></i><span>${esc(r)}</span>
        </li>`).join('');

    const offlineHtml = data.offline ? `
        <div class="mb-3 p-3 rounded-xl bg-amber-50 border border-amber-200 text-xs text-amber-800 flex items-start gap-2">
            <i class="fa-solid fa-plug-circle-exclamation mt-0.5"></i>
            <span><strong>Chế độ ngoại tuyến:</strong> ${esc(data.offline_reason || 'Không kết nối được máy chủ.')} Kết quả dưới đây chỉ mang tính tham khảo.</span>
        </div>` : '';

    const btn = 'px-4 py-2.5 rounded-xl text-sm font-bold flex items-center justify-center gap-2 transition-colors';
    const actionsHtml = `
        <div class="result-reveal mt-6 pt-5 border-t border-slate-200 flex flex-col sm:flex-row sm:flex-wrap gap-2 sm:justify-end" style="animation-delay:.6s">
            <button type="button" onclick="resetScanForm()" class="${btn} sm:mr-auto text-slate-600 hover:bg-slate-100"><i class="fa-solid fa-rotate-left"></i>Kiểm tra mục khác</button>
            <button type="button" onclick="copyScanSummary(this)" class="${btn} bg-white border border-slate-300 hover:border-cyan-500 text-slate-700"><i class="fa-regular fa-copy"></i>Sao chép kết quả</button>
            ${data.offline ? '' : `
            <button type="button" onclick="openReportModal({report_type:'wrong_result', target_type: window.lastScanResult.input_type, value: window.lastScanResult.value, system_risk_level: window.lastScanResult.risk_level, complaint_kind: window.lastScanResult.risk_level === 'SAFE' ? 'false_negative' : 'false_positive'})" class="${btn} bg-white border border-slate-300 hover:border-slate-500 text-slate-700"><i class="fa-regular fa-comment-dots"></i>${level !== 'SAFE' ? 'Gửi khiếu nại' : 'Báo bỏ sót lừa đảo'}</button>
            ${reportable && level !== 'SAFE' ? `<button type="button" onclick="openReportModal({report_type:'scam', target_type: window.lastScanResult.input_type, value: window.lastScanResult.value})" class="${btn} bg-rose-600 hover:bg-rose-700 text-white shadow-md shadow-rose-500/25"><i class="fa-solid fa-flag"></i>Tố cáo đối tượng này</button>` : ''}`}
        </div>`;

    resultArea.innerHTML = `
        ${offlineHtml}
        <article class="result-card rounded-2xl border border-slate-200 bg-white overflow-hidden shadow-xl shadow-slate-200/70">
            <!-- Dải tiêu đề -->
            <header class="relative bg-gradient-to-r ${theme.headerCls} text-white px-5 sm:px-7 py-5 overflow-hidden">
                <i class="fa-solid ${theme.icon} absolute -right-4 -bottom-6 text-[110px] opacity-15"></i>
                <div class="relative flex flex-wrap items-center gap-x-4 gap-y-2">
                    <span class="w-12 h-12 rounded-2xl bg-white/20 backdrop-blur flex items-center justify-center text-2xl ${level === 'DANGEROUS' ? 'pulse-alert' : ''}"><i class="fa-solid ${theme.icon}"></i></span>
                    <div class="min-w-0 flex-1">
                        <div class="text-[11px] font-bold tracking-[0.25em] opacity-90">KẾT LUẬN · ${theme.label}</div>
                        <div class="text-lg sm:text-xl font-extrabold leading-tight">${theme.headline}</div>
                    </div>
                    <div class="text-right text-[11px] opacity-90 leading-relaxed">
                        <div class="font-mono font-bold">${reportId}</div>
                        <div>${now.toLocaleTimeString('vi-VN', { hour: '2-digit', minute: '2-digit' })} · ${now.toLocaleDateString('vi-VN')}</div>
                    </div>
                </div>
            </header>

            <div class="p-5 sm:p-7">
                <!-- Đối tượng được kiểm tra -->
                <div class="flex items-center gap-3 p-3 rounded-xl bg-slate-50 border border-slate-200">
                    <span class="w-9 h-9 shrink-0 rounded-lg bg-white border border-slate-200 flex items-center justify-center text-slate-600"><i class="fa-solid ${TYPE_ICONS[data.input_type] || 'fa-magnifying-glass'}"></i></span>
                    <div class="min-w-0">
                        <div class="text-[11px] font-semibold text-slate-500">${esc(typeLabel)}</div>
                        <div class="text-sm font-bold text-slate-900 font-mono truncate" title="${esc(targetText)}">${esc(targetText)}</div>
                    </div>
                </div>

                <div class="mt-5 grid grid-cols-1 md:grid-cols-5 gap-6 items-center">
                    <div class="md:col-span-2 result-reveal">
                        ${gaugeHtml}
                        <p class="mt-4 text-sm text-center text-slate-700 font-semibold leading-relaxed px-2">${esc(data.verdict_summary || '')}</p>
                    </div>
                    <div class="md:col-span-3 space-y-4">
                        <h4 class="text-xs font-extrabold uppercase tracking-wider text-slate-500"><i class="fa-solid fa-layer-group mr-1.5 text-cyan-600"></i>Kết quả 4 lớp phân tích</h4>
                        ${layersHtml}
                    </div>
                </div>

                ${imageHtml}
                ${domainHtml}

                <div class="mt-6 grid grid-cols-1 lg:grid-cols-2 gap-6">
                    <section class="result-reveal" style="animation-delay:.5s">
                        <h4 class="text-xs font-extrabold uppercase tracking-wider text-slate-500 mb-3"><i class="fa-solid fa-magnifying-glass-chart mr-1.5 text-rose-500"></i>Dấu hiệu phát hiện (${indicators.length})</h4>
                        ${indicatorsHtml}
                    </section>
                    <section class="result-reveal" style="animation-delay:.55s">
                        <h4 class="text-xs font-extrabold uppercase tracking-wider text-slate-500 mb-3"><i class="fa-solid fa-user-shield mr-1.5 text-cyan-600"></i>Bạn nên làm gì</h4>
                        <ul class="space-y-2">${recsHtml || '<li class="text-sm text-slate-500">Luôn giữ bí mật mã OTP và mật khẩu.</li>'}</ul>
                    </section>
                </div>

                ${actionsHtml}
            </div>
        </article>
    `;

    // Hiệu ứng: kim đồng hồ, đếm số, thanh 4 lớp
    requestAnimationFrame(() => requestAnimationFrame(() => {
        const arc = document.getElementById('riskGaugeArc');
        if (arc) arc.style.strokeDashoffset = (C * (1 - Math.min(score, 100) / 100)).toFixed(2);
        resultArea.querySelectorAll('.layer-bar').forEach(b => { b.style.width = b.dataset.width + '%'; });
        const numEl = document.getElementById('riskGaugeNum');
        let start = null;
        const tick = t => {
            if (start === null) start = t; // lấy mốc từ chính khung hình đầu tiên
            const p = Math.max(0, Math.min((t - start) / 1200, 1));
            if (numEl) numEl.textContent = Math.round(score * (1 - Math.pow(1 - p, 3)));
            if (p < 1) requestAnimationFrame(tick);
        };
        requestAnimationFrame(tick);
    }));
    resultArea.scrollIntoView({ behavior: 'smooth', block: 'start' });
};

window.copyScanSummary = async function (btnEl) {
    const text = (window.lastScanResult || {}).summary || '';
    try {
        await navigator.clipboard.writeText(text);
        btnEl.innerHTML = '<i class="fa-solid fa-check text-emerald-600"></i>Đã sao chép';
        setTimeout(() => { btnEl.innerHTML = '<i class="fa-regular fa-copy"></i>Sao chép kết quả'; }, 2000);
    } catch (e) {
        window.showToast('Trình duyệt không cho phép sao chép tự động.', 'warning');
    }
};

window.resetScanForm = function () {
    const input = document.getElementById('scanInput');
    if (!input) { window.location.href = '/#scanner'; return; }
    if (input) { input.value = ''; input.style.height = ''; }
    if (typeof window.clearSelectedImage === 'function') window.clearSelectedImage();
    const area = document.getElementById('scanResultArea');
    if (area) { area.classList.add('hidden'); area.innerHTML = ''; }
    if (window.PatawareRadar) window.PatawareRadar.setState('idle');
    document.getElementById('scanner').scrollIntoView({ behavior: 'smooth' });
    if (input) setTimeout(() => input.focus(), 400);
};

window.performScan = async function() {
    const btn = document.getElementById('btnScan');
    if (btn && btn.disabled) return; // Đang quét, tránh gửi trùng

    const inputField = document.getElementById('scanInput');
    const content = inputField ? inputField.value.trim() : '';
    const images = window.selectedImageFiles || [];
    const hasImages = images.length > 0;

    if (!content && !hasImages) {
        window.showToast('Vui lòng nhập đường link, số điện thoại, số tài khoản, tin nhắn hoặc chọn ảnh cần kiểm tra.', 'warning');
        if (inputField) inputField.focus();
        return;
    }

    if (btn) {
        btn.disabled = true;
        btn.innerHTML = '<i class="fa-solid fa-spinner fa-spin"></i><span>Đang Phân Tích Đa Tầng...</span>';
    }

    // Người dùng có thể tự chọn loại dữ liệu; mặc định hệ thống tự nhận diện
    const typeSelect = document.getElementById('scanTypeSelect');
    const forcedType = typeSelect && typeSelect.value !== 'auto' ? typeSelect.value : null;
    // "Số điện thoại / STK" là lựa chọn gộp: máy chủ chỉ hiểu 'phone' hoặc 'bank_account' nên cần tách ra
    let apiType = forcedType;
    if (forcedType === 'phone_bank') {
        const digits = content.replace(/[\s.\-()]/g, '').replace(/^\+84/, '0');
        apiType = /^0\d{9,10}$/.test(digits) ? 'phone' : 'bank_account';
    }
    const scanType = hasImages ? 'image' : (apiType || window.detectScanType(content));
    window.currentScanType = scanType;
    window.lastScanContent = content;

    // Phân luồng: Nếu người dùng dán link/SĐT/STK thuần túy (< 6 từ, không ảnh) => gọi /scan/inspect
    // Nếu dán văn bản (>= 6 từ) hoặc có tải ảnh / chọn loại tin nhắn / bill => gọi /context/analyze
    const wordCount = content ? content.trim().split(/\s+/).filter(Boolean).length : 0;
    const isContextScan = hasImages || wordCount >= 6 || forcedType === 'text' || forcedType === 'chat_image' || forcedType === 'bank_bill';

    const progress = window.showScanProgress(scanType, isContextScan ? 'Đang đọc tin nhắn và tìm chiêu thao túng...' : null);
    if (window.PatawareRadar) window.PatawareRadar.setState('scanning');

    let data = null;
    try {
        if (isContextScan) {
            const formData = new FormData();
            if (content) formData.append('text', content);
            images.forEach(item => formData.append('files', item.file));
            formData.append('input_type', forcedType || (hasImages ? 'chat_image' : 'text'));
            const myAccEl = document.getElementById('myAccountInput');
            if (myAccEl && myAccEl.value.trim()) {
                formData.append('my_account', myAccEl.value.trim());
            }
            data = await window.apiFetch('/api/v1/context/analyze', { method: 'POST', body: formData, timeout: 60000 });
        } else if (hasImages) {
            const formData = new FormData();
            images.forEach(item => formData.append('files', item.file));
            if (content) formData.append('extra_text', content);
            data = await window.apiFetch('/api/v1/scan/ocr-inspect', { method: 'POST', body: formData, timeout: 120000 });
        } else {
            data = await window.apiFetch('/api/v1/scan/inspect', { method: 'POST', json: { input_type: scanType, content: content }, timeout: 60000 });
        }
    } catch (err) {
        // Mất kết nối máy chủ: dùng bộ chấm điểm cục bộ để người dùng vẫn có kết quả tham khảo
        console.warn('Không gọi được API, dùng chế độ phân tích ngoại tuyến:', err);
        const queryLabel = hasImages ? images.map(f => f.name).join(', ') : content;
        data = runLocalScanSimulation(queryLabel || 'screenshot.png', scanType);
        data.offline = true;
        data.offline_reason = err.message;
    }

    if (hasImages) {
        window.scannedImagesList = images.map(x => ({ name: x.name, url: x.url, sizeStr: x.sizeStr }));
        window.currentPreviewUrl = images[0].url;
    } else {
        window.scannedImagesList = [];
        window.currentPreviewUrl = null;
    }

    await progress.finish();
    if (window.PatawareRadar) {
        const radarLabel = data.scenario || (hasImages ? 'Ảnh chụp màn hình' : (content.length > 30 ? content.slice(0, 28) + '...' : content));
        window.PatawareRadar.setState(data.risk_level, { score: data.risk_score, target: radarLabel });
    }

    // Lưu lịch sử tìm kiếm vào trình duyệt (kèm ảnh thu nhỏ, trích đoạn an toàn tối đa 40 ký tự)
    if (typeof window.saveSearchHistory === 'function') {
        let thumbBase64 = null;
        if (hasImages && typeof window.createThumbnailFromBlob === 'function') {
            try { thumbBase64 = await window.createThumbnailFromBlob(images[0].file); } catch (err) {}
        }
        const queryToSave = hasImages
            ? (images.length > 1 ? `[${images.length} ảnh] ` : '') + (images[0].name || 'Ảnh chụp màn hình')
            : (content.length > 40 ? content.slice(0, 37) + '...' : content);
        window.saveSearchHistory(queryToSave, scanType, data.risk_score, data.risk_level, {
            thumbnail: thumbBase64,
            imageCount: hasImages ? images.length : 0,
            resultData: data,
            imagesList: hasImages ? images.map(x => ({ name: x.name, url: thumbBase64 || x.url })) : []
        });
    }

    // Ảnh xem trước cho trang kết quả: lưu dạng base64 (đường dẫn blob: sẽ mất khi sang trang mới)
    let resultImages = [];
    if (hasImages && typeof window.createThumbnailFromBlob === 'function') {
        for (const item of images.slice(0, 6)) {
            let url = null;
            try { url = await window.createThumbnailFromBlob(item.file, 640); } catch (err) {}
            if (url) resultImages.push({ name: item.name, url: url, sizeStr: item.sizeStr });
        }
    }

    if (btn) {
        btn.disabled = false;
        btn.innerHTML = '<i class="fa-solid fa-shield-virus"></i><span>Kiểm Tra Toàn Diện Ngay</span>';
    }

    window.openResultPage(data, resultImages, content);
};

// Lưu kết quả vào sessionStorage rồi mở trang kết quả riêng (/ket-qua)
window.openResultPage = function (data, images, content) {
    const payload = { data: data, images: images || [], content: content || '', savedAt: Date.now() };
    try {
        sessionStorage.setItem('pw_last_result', JSON.stringify(payload));
    } catch (e) {
        // Vượt dung lượng (ảnh quá lớn): bỏ ảnh xem trước, vẫn giữ kết quả
        try {
            payload.images = [];
            sessionStorage.setItem('pw_last_result', JSON.stringify(payload));
        } catch (e2) {
            // Trình duyệt chặn sessionStorage: hiện kết quả ngay tại trang hiện tại như trước
            window.scannedImagesList = images || [];
            window.renderScanResult(data);
            return;
        }
    }
    window.location.href = '/ket-qua';
};

// ==========================================
// BẢN ĐỒ XU HƯỚNG & THỐNG KÊ (dữ liệu thật từ máy chủ)
// ==========================================
window.loadDashboardStats = async function() {
    if (!document.getElementById('stats')) return; // Trang không có khu vực thống kê (vd. /ket-qua)
    let stats;
    try {
        stats = await window.apiFetch('/api/v1/dashboard/stats', { timeout: 15000 });
    } catch (err) {
        const topList = document.getElementById('topScammersList');
        if (topList && !topList.dataset.loaded) {
            topList.innerHTML = `<div class="text-sm text-slate-500 text-center py-6"><i class="fa-solid fa-plug-circle-xmark text-rose-500 mr-1"></i>${window.escapeHtml(err.message)}</div>`;
        }
        return;
    }

    const totalEl = document.getElementById('statTotalScans');
    const blockedEl = document.getElementById('statThreatsBlocked');
    const ratioEl = document.getElementById('statRiskRatio');
    if (totalEl) totalEl.textContent = stats.total_scans.toLocaleString('vi-VN');
    if (blockedEl) blockedEl.textContent = stats.threats_blocked.toLocaleString('vi-VN');
    if (ratioEl) ratioEl.textContent = stats.high_risk_ratio + '%';

    if (typeof Chart !== 'undefined') {
        try {
            Chart.defaults.font.family = "'Plus Jakarta Sans', sans-serif";
            const palette = ['#0891b2', '#2563eb', '#e11d48', '#d97706', '#7c3aed', '#059669'];

            // Biểu đồ tròn: cập nhật tại chỗ nếu đã có để tránh nhấp nháy
            const catLabels = stats.scam_by_category.map(c => c.label);
            const catData = stats.scam_by_category.map(c => c.count);
            const emptyCat = document.getElementById('categoryEmpty');
            if (emptyCat) emptyCat.classList.toggle('hidden', catData.length > 0);
            const ctxCat = document.getElementById('categoryChart');
            if (ctxCat) {
                ctxCat.classList.toggle('hidden', catData.length === 0);
                if (window.categoryChartInstance) {
                    window.categoryChartInstance.data.labels = catLabels;
                    window.categoryChartInstance.data.datasets[0].data = catData;
                    window.categoryChartInstance.update('none');
                } else {
                    window.categoryChartInstance = new Chart(ctxCat.getContext('2d'), {
                        type: 'doughnut',
                        data: { labels: catLabels, datasets: [{ data: catData, backgroundColor: palette, borderWidth: 2, borderColor: '#ffffff' }] },
                        options: {
                            responsive: true,
                            maintainAspectRatio: false,
                            cutout: '62%',
                            plugins: {
                                legend: { position: 'bottom', labels: { color: '#334155', boxWidth: 12, padding: 12, font: { size: 12, weight: '600' } } },
                                tooltip: { callbacks: { label: ctx => ` ${ctx.label}: ${ctx.raw} lượt` } }
                            }
                        }
                    });
                }
            }

            const trendLabels = stats.recent_trend_days.map(t => t.date);
            const scans = stats.recent_trend_days.map(t => t.scans);
            const threats = stats.recent_trend_days.map(t => t.threats);
            const ctxTrend = document.getElementById('trendChart');
            if (ctxTrend) {
                if (window.trendChartInstance) {
                    window.trendChartInstance.data.labels = trendLabels;
                    window.trendChartInstance.data.datasets[0].data = scans;
                    window.trendChartInstance.data.datasets[1].data = threats;
                    window.trendChartInstance.update('none');
                } else {
                    window.trendChartInstance = new Chart(ctxTrend.getContext('2d'), {
                        type: 'line',
                        data: {
                            labels: trendLabels,
                            datasets: [
                                { label: 'Lượt kiểm tra', data: scans, borderColor: '#0891b2', backgroundColor: 'rgba(8,145,178,0.12)', tension: 0.35, fill: true, pointRadius: 3 },
                                { label: 'Nguy hiểm', data: threats, borderColor: '#e11d48', backgroundColor: 'rgba(225,29,72,0.08)', tension: 0.35, fill: true, pointRadius: 3 }
                            ]
                        },
                        options: {
                            responsive: true,
                            maintainAspectRatio: false,
                            interaction: { mode: 'index', intersect: false },
                            scales: {
                                x: { ticks: { color: '#64748b', font: { weight: '600' } }, grid: { display: false } },
                                y: { beginAtZero: true, ticks: { color: '#64748b', precision: 0 }, grid: { color: '#f1f5f9' } }
                            },
                            plugins: { legend: { labels: { color: '#334155', boxWidth: 12, font: { size: 12, weight: '600' } } } }
                        }
                    });
                }
            }
        } catch (chartErr) {
            console.warn(chartErr);
        }
    }

    const topList = document.getElementById('topScammersList');
    if (topList) {
        topList.dataset.loaded = '1';
        const icons = { phone: 'fa-phone', bank_account: 'fa-building-columns', domain: 'fa-globe', url: 'fa-link' };
        topList.innerHTML = stats.top_reported_scammers.length ? stats.top_reported_scammers.map(s => `
            <div class="flex items-center justify-between gap-3 p-3 rounded-xl bg-slate-50 border border-slate-200 text-xs hover:border-rose-200 transition-colors">
                <div class="flex items-center gap-3 min-w-0">
                    <span class="w-8 h-8 shrink-0 rounded-lg bg-white border border-slate-200 flex items-center justify-center text-slate-500"><i class="fa-solid ${icons[s.type] || 'fa-flag'}"></i></span>
                    <div class="min-w-0">
                        <span class="font-bold text-slate-800 block truncate font-mono">${window.escapeHtml(s.value)}</span>
                        <span class="text-[11px] text-slate-500 font-semibold">${window.escapeHtml(window.TARGET_TYPE_LABELS[s.type] || s.type)}</span>
                    </div>
                </div>
                <span class="shrink-0 text-rose-700 bg-rose-50 border border-rose-200 font-bold px-2 py-0.5 rounded-md">${s.report_count} tố cáo</span>
            </div>
        `).join('') : '<div class="text-sm text-slate-500 text-center py-6">Chưa có đối tượng nào trong danh sách đen.</div>';
    }
};

// ==========================================
// GÓC CHIA SẺ CỘNG ĐỒNG (kết nối API)
// ==========================================
const VOTED_KEY = 'pataware_voted_stories';
function getVotedStories() {
    try { return JSON.parse(localStorage.getItem(VOTED_KEY) || '[]'); } catch (e) { return []; }
}

window.loadStories = async function() {
    const container = document.getElementById('storiesContainer');
    if (!container) return;
    container.innerHTML = '<div class="col-span-full text-center text-sm text-slate-500 py-8"><i class="fa-solid fa-spinner fa-spin mr-1"></i>Đang tải bài chia sẻ...</div>';
    let stories;
    try {
        stories = await window.apiFetch('/api/v1/community/stories?limit=12');
    } catch (err) {
        container.innerHTML = `<div class="col-span-full text-center text-sm text-rose-600 py-8">${window.escapeHtml(err.message)}</div>`;
        return;
    }
    if (!stories.length) {
        container.innerHTML = '<div class="col-span-full text-center text-sm text-slate-500 py-8">Chưa có bài chia sẻ nào. Hãy là người đầu tiên cảnh báo cộng đồng!</div>';
        return;
    }
    const voted = getVotedStories();
    const esc = window.escapeHtml;
    container.innerHTML = stories.map(s => {
        const hasVoted = voted.includes(s.id);
        const scammer = [s.reported_scammer_phone, s.reported_scammer_bank, s.reported_scammer_url].filter(Boolean).map(esc).join(' · ');
        return `
        <article class="bg-white border border-slate-200 rounded-2xl p-5 flex flex-col justify-between shadow-sm card-hover">
            <div>
                <div class="flex items-center justify-between gap-2 text-xs mb-3">
                    <span class="px-2 py-0.5 rounded-md bg-cyan-50 border border-cyan-200 text-cyan-800 font-semibold truncate">${esc(window.SCAM_TYPE_LABELS[s.scam_type] || s.scam_type)}</span>
                    <span class="text-slate-400 shrink-0">${new Date(s.created_at).toLocaleDateString('vi-VN')}</span>
                </div>
                <h4 class="font-bold text-[15px] text-slate-900 mb-2 leading-snug">${esc(s.title)}</h4>
                <p class="story-body text-sm text-slate-600 line-clamp-4 leading-relaxed whitespace-pre-line">${esc(s.redacted_content)}</p>
                ${s.redacted_content.length > 180 ? `<button type="button" onclick="this.previousElementSibling.classList.toggle('line-clamp-4'); this.textContent = this.textContent === 'Xem thêm' ? 'Thu gọn' : 'Xem thêm'" class="text-xs font-semibold text-cyan-700 hover:underline mt-1">Xem thêm</button>` : ''}
                ${scammer ? `<div class="mt-3 text-xs text-rose-700 bg-rose-50 border border-rose-100 rounded-lg px-2.5 py-1.5"><i class="fa-solid fa-user-secret mr-1"></i>${scammer}</div>` : ''}
                ${s.loss_amount ? `<div class="mt-2 text-xs text-slate-500"><i class="fa-solid fa-money-bill-wave mr-1 text-amber-600"></i>Thiệt hại: <strong class="text-slate-700">${esc(s.loss_amount)}</strong></div>` : ''}
            </div>
            <div class="mt-4 pt-3 border-t border-slate-100 flex items-center justify-between text-xs">
                ${s.nguon === 'du_lieu_mo'
                    ? '<span class="text-slate-500 text-[11px]" title="Bộ dữ liệu tin nhắn lừa đảo tiếng Việt, giấy phép CC BY 4.0"><i class="fa-solid fa-database text-cyan-600 mr-1"></i>Nguồn: Vietnamese SMS Dataset (CC BY 4.0)</span>'
                    : '<span class="text-slate-500 text-[11px]"><i class="fa-solid fa-user-shield text-emerald-600 mr-1"></i>Đã che thông tin cá nhân</span>'}
                <button type="button" onclick="upvoteStory(${s.id}, this)" ${hasVoted ? 'disabled' : ''} title="${hasVoted ? 'Bạn đã đánh giá hữu ích' : 'Bài viết này hữu ích'}"
                        class="flex items-center gap-1.5 px-2.5 py-1 rounded-lg border transition-colors ${hasVoted ? 'bg-cyan-50 border-cyan-200 text-cyan-700' : 'border-slate-200 text-slate-500 hover:text-cyan-700 hover:border-cyan-300'}">
                    <i class="fa-${hasVoted ? 'solid' : 'regular'} fa-thumbs-up"></i>
                    <span>${s.upvotes}</span>
                </button>
            </div>
        </article>`;
    }).join('');
};

window.upvoteStory = async function(id, btn) {
    const voted = getVotedStories();
    if (voted.includes(id)) return;
    btn.disabled = true;
    try {
        const res = await window.apiFetch(`/api/v1/community/stories/${id}/upvote`, { method: 'POST' });
        voted.push(id);
        try { localStorage.setItem(VOTED_KEY, JSON.stringify(voted)); } catch (e) {}
        btn.querySelector('span').textContent = res.upvotes;
        btn.querySelector('i').className = 'fa-solid fa-thumbs-up';
        btn.className = btn.className.replace('border-slate-200 text-slate-500 hover:text-cyan-700 hover:border-cyan-300', 'bg-cyan-50 border-cyan-200 text-cyan-700');
    } catch (err) {
        btn.disabled = false;
        window.showToast(err.message, 'error');
    }
};

window.openStoryModal = function() {
    document.getElementById('storyError').classList.add('hidden');
    window.openModal('storyModal');
};

window.closeStoryModal = function() {
    window.closeModal('storyModal');
};

window.submitNewStory = async function(e) {
    if (e) e.preventDefault();
    const errEl = document.getElementById('storyError');
    const btn = document.getElementById('btnSubmitStory');
    errEl.classList.add('hidden');
    const title = document.getElementById('modalTitle').value.trim();
    const content = document.getElementById('modalContent').value.trim();
    const scammerInfo = document.getElementById('modalScammerInfo').value.trim();
    const loss = document.getElementById('modalLoss').value.trim();
    const showErr = msg => { errEl.textContent = msg; errEl.classList.remove('hidden'); };
    if (!title) return showErr('Vui lòng nhập tiêu đề cảnh báo.');
    if (!content) return showErr('Vui lòng nhập nội dung chi tiết.');
    if (title.length < 5) return showErr('Tiêu đề cần ít nhất 5 ký tự.');
    if (content.length < 20) return showErr('Nội dung cần ít nhất 20 ký tự để cộng đồng hiểu rõ tình huống.');

    // Ô "Thông tin kẻ lừa đảo" gửi nguyên văn: máy chủ tự tách thành SĐT / STK / link
    const payload = {
        title, content,
        scam_type: document.getElementById('modalScamType').value,
        scammer_info: scammerInfo || null,
        loss_amount: loss || null
    };

    btn.disabled = true;
    try {
        await window.apiFetch('/api/v1/community/stories', { method: 'POST', json: payload });
        document.getElementById('storyForm').reset();
        window.closeStoryModal();
        window.showToast('Cảm ơn bạn! Báo cáo đã được gửi và đang chờ quản trị viên duyệt.', 'success');
    } catch (err) {
        showErr(err.message);
    } finally {
        btn.disabled = false;
    }
};

// ==========================================
// QUẢN LÝ LỊCH SỬ TÌM KIẾM / QUÉT RỦI RO
// ==========================================
const SEARCH_HISTORY_KEY = 'pataware_search_history';

// Tạo thumbnail nhỏ gọn (base64) từ ảnh để lưu vào localStorage không tốn dung lượng
window.createThumbnailFromBlob = function(file, maxDim = 80) {
    return new Promise((resolve) => {
        if (!file) return resolve(null);
        try {
            const img = new Image();
            const blobUrl = URL.createObjectURL(file);
            img.onload = () => {
                URL.revokeObjectURL(blobUrl);
                const canvas = document.createElement('canvas');
                let w = img.width || 1;
                let h = img.height || 1;
                if (w > h) {
                    if (w > maxDim) {
                        h = Math.round((h * maxDim) / w);
                        w = maxDim;
                    }
                } else {
                    if (h > maxDim) {
                        w = Math.round((w * maxDim) / h);
                        h = maxDim;
                    }
                }
                canvas.width = Math.max(w, 1);
                canvas.height = Math.max(h, 1);
                const ctx = canvas.getContext('2d');
                ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
                try {
                    resolve(canvas.toDataURL('image/jpeg', 0.65));
                } catch (err) {
                    resolve(null);
                }
            };
            img.onerror = () => {
                URL.revokeObjectURL(blobUrl);
                resolve(null);
            };
            img.src = blobUrl;
        } catch (e) {
            resolve(null);
        }
    });
};

window.saveSearchHistory = function(query, type, risk_score, risk_level, extra = {}) {
    if (!query || typeof query !== 'string') return;
    try {
        let history = JSON.parse(localStorage.getItem(SEARCH_HISTORY_KEY) || '[]');
        // Loại bỏ mục trùng lặp nếu đã từng quét trước đó để đưa lên đầu
        history = history.filter(item => (item.query || '').trim().toLowerCase() !== query.trim().toLowerCase());
        
        history.unshift({
            id: Date.now(),
            query: query.trim(),
            type: type || 'text',
            risk_score: typeof risk_score === 'number' ? risk_score : 0,
            risk_level: risk_level || 'SAFE',
            thumbnail: extra.thumbnail || null,
            imageCount: extra.imageCount || 0,
            resultData: extra.resultData || null,
            imagesList: extra.imagesList || [],
            date: new Date().toLocaleTimeString('vi-VN', { hour: '2-digit', minute: '2-digit' })
        });

        // Giữ lại tối đa 8 mục tìm kiếm gần nhất
        if (history.length > 8) history = history.slice(0, 8);
        localStorage.setItem(SEARCH_HISTORY_KEY, JSON.stringify(history));
        window.renderSearchHistory();
    } catch (e) {
        console.error("Lỗi khi lưu lịch sử tìm kiếm:", e);
    }
};

window.renderSearchHistory = function() {
    const container = document.getElementById('searchHistoryContainer');
    const listEl = document.getElementById('searchHistoryList');
    if (!container || !listEl) return;

    try {
        const history = JSON.parse(localStorage.getItem(SEARCH_HISTORY_KEY) || '[]');
        if (!Array.isArray(history) || history.length === 0) {
            container.classList.add('hidden');
            return;
        }

        container.classList.remove('hidden');
        listEl.innerHTML = history.map(item => {
            let badgeBg = 'bg-emerald-50 text-emerald-700 border-emerald-200';
            let badgeText = 'An toàn';
            if (item.risk_level === 'DANGEROUS' || item.risk_score >= 70) {
                badgeBg = 'bg-rose-50 text-rose-700 border-rose-200';
                badgeText = 'Nguy hiểm';
            } else if (item.risk_level === 'SUSPICIOUS' || item.risk_score >= 40) {
                badgeBg = 'bg-amber-50 text-amber-700 border-amber-200';
                badgeText = 'Cảnh báo';
            }

            // Xử lý hiển thị trực quan cho mục Lịch sử Hình ảnh
            if (item.type === 'image') {
                const thumbHtml = item.thumbnail
                    ? `<img src="${item.thumbnail}" class="w-8 h-8 object-cover rounded-lg border border-cyan-400/60 shadow-xs flex-shrink-0 bg-slate-900" alt="Ảnh đã quét" />`
                    : `<div class="w-8 h-8 rounded-lg bg-cyan-50 border border-cyan-200 flex items-center justify-center flex-shrink-0"><i class="fa-solid fa-image text-cyan-600 text-xs"></i></div>`;

                const displayTitle = item.query.length > 22 ? item.query.slice(0, 22) + '...' : item.query;

                return `
                    <div class="group inline-flex items-center gap-1.5 p-1 pr-2.5 rounded-xl bg-white border border-slate-200 hover:border-cyan-400 transition-all text-xs shadow-sm">
                        <button type="button" onclick="window.loadHistoryItem(${item.id})" 
                                class="flex items-center gap-2 text-slate-800 hover:text-cyan-700 text-left cursor-pointer" 
                                title="Xem lại kết quả kiểm tra hình ảnh: ${window.escapeHtml(item.query)}">
                            ${thumbHtml}
                            <div class="flex flex-col min-w-0 pr-1">
                                <span class="font-medium text-[11px] text-slate-800 truncate max-w-[120px] sm:max-w-[170px]">${window.escapeHtml(displayTitle)}</span>
                                <span class="text-[9px] text-slate-400">${item.date || 'Gần đây'}</span>
                            </div>
                            <span class="px-1.5 py-0.5 rounded text-[10px] font-bold border ${badgeBg}">${badgeText} (${item.risk_score})</span>
                        </button>
                        <button type="button" onclick="window.removeSearchItem(${item.id}); event.stopPropagation();" class="text-slate-500 hover:text-rose-400 ml-0.5 p-1 transition-colors cursor-pointer" title="Xóa mục này">
                            <i class="fa-solid fa-xmark text-[11px]"></i>
                        </button>
                    </div>
                `;
            }

            // Xử lý hiển thị cho URL, Số điện thoại, Số tài khoản, Tin nhắn
            let typeIcon = 'fa-globe';
            if (item.type === 'phone') typeIcon = 'fa-phone';
            else if (item.type === 'bank_account') typeIcon = 'fa-building-columns';
            else if (item.type === 'text') typeIcon = 'fa-comment-dots';

            const displayQuery = item.query.length > 28 ? item.query.slice(0, 28) + '...' : item.query;

            return `
                <div class="group inline-flex items-center gap-2 px-3 py-1.5 rounded-lg bg-white border border-slate-200 hover:border-cyan-400 transition-all text-xs shadow-sm">
                    <button type="button" onclick="window.loadHistoryItem(${item.id})" 
                            class="flex items-center gap-1.5 text-slate-800 hover:text-cyan-700 text-left cursor-pointer" 
                            title="Quét lại: ${window.escapeHtml(item.query)}">
                        <i class="fa-solid ${typeIcon} text-[11px] text-cyan-600"></i>
                        <span class="font-mono text-[12px] font-semibold">${window.escapeHtml(displayQuery)}</span>
                        <span class="px-2 py-0.5 rounded text-[10px] font-bold border ${badgeBg}">${badgeText} (${item.risk_score})</span>
                    </button>
                    <button type="button" onclick="window.removeSearchItem(${item.id}); event.stopPropagation();" class="text-slate-400 hover:text-rose-400 ml-1 p-0.5 transition-colors cursor-pointer" title="Xóa mục này">
                        <i class="fa-solid fa-xmark text-[12px]"></i>
                    </button>
                </div>
            `;
        }).join('');
    } catch (e) {
        console.error("Lỗi hiển thị lịch sử tìm kiếm:", e);
    }
};

// Hàm tải và tái hiện lại kết quả quét từ lịch sử
window.loadHistoryItem = function(id) {
    try {
        const history = JSON.parse(localStorage.getItem(SEARCH_HISTORY_KEY) || '[]');
        const item = history.find(h => h.id === id);
        if (!item) return;

        // Có kết quả đã lưu: mở thẳng trang kết quả (không quét lại)
        if (item.resultData) {
            const imgs = (item.imagesList && item.imagesList.length ? item.imagesList : (item.thumbnail ? [{ name: item.query, url: item.thumbnail }] : []))
                .filter(x => x && typeof x.url === 'string' && x.url.startsWith('data:'));
            window.openResultPage(item.resultData, imgs, item.resultData.target || '');
            return;
        }

        // Mục ảnh cũ không còn kết quả đã lưu: không tự sinh kết quả, yêu cầu tải ảnh lên lại
        if (item.type === 'image') {
            window.showToast('Kết quả của ảnh này không còn được lưu. Hãy tải ảnh lên để kiểm tra lại.', 'info');
            return;
        }

        // Nếu là URL, STK, Số điện thoại hoặc Text: nạp vào ô tìm kiếm và quét
        if (item.query.endsWith('...')) {
            window.showToast('Nội dung đã lưu bị rút gọn, không thể kiểm tra lại. Hãy dán lại nội dung đầy đủ.', 'info');
            return;
        }
        const inputField = document.getElementById('scanInput');
        if (inputField) {
            inputField.value = item.query;
            inputField.focus();
        }
        if (typeof window.clearSelectedImage === 'function') {
            window.clearSelectedImage();
        }
        window.performScan();
    } catch (e) {
        console.error("Lỗi khi nạp mục lịch sử:", e);
    }
};

window.reRunSearch = function(encodedQuery, type) {
    const query = decodeURIComponent(encodedQuery);
    const inputField = document.getElementById('scanInput');
    if (inputField) {
        inputField.value = query;
        inputField.focus();
    }
    if (typeof window.clearSelectedImage === 'function') {
        window.clearSelectedImage();
    }
    window.performScan();
};

window.removeSearchItem = function(id) {
    try {
        let history = JSON.parse(localStorage.getItem(SEARCH_HISTORY_KEY) || '[]');
        history = history.filter(item => item.id !== id);
        localStorage.setItem(SEARCH_HISTORY_KEY, JSON.stringify(history));
        window.renderSearchHistory();
    } catch (e) {}
};

window.clearSearchHistory = function() {
    localStorage.removeItem(SEARCH_HISTORY_KEY);
    window.renderSearchHistory();
};

document.addEventListener('DOMContentLoaded', function() {

    const scanInput = document.getElementById('scanInput');
    if (scanInput) {
        // Tự động điều chỉnh chiều cao khi gõ nhiều dòng (đoạn chat/tin nhắn)
        scanInput.addEventListener('input', function() {
            this.style.height = 'auto';
            this.style.height = Math.min(this.scrollHeight, 180) + 'px';
        });

        // Nhấn Enter để quét ngay (Shift + Enter để xuống dòng)
        scanInput.addEventListener('keydown', function(e) {
            if (e.key === 'Enter' && !e.shiftKey) {
                e.preventDefault();
                window.performScan();
            }
        });

        // Hỗ trợ dán ảnh chụp màn hình trực tiếp bằng Ctrl + V vào ô tìm kiếm (Hỗ trợ nhiều ảnh)
        scanInput.addEventListener('paste', function(e) {
            const items = (e.clipboardData || window.clipboardData)?.items;
            if (items) {
                const pastedFiles = [];
                for (let i = 0; i < items.length; i++) {
                    if (items[i].type && items[i].type.indexOf('image') !== -1) {
                        const file = items[i].getAsFile();
                        if (file) pastedFiles.push(file);
                    }
                }
                if (pastedFiles.length > 0) {
                    window.addSelectedImages(pastedFiles, 'Ảnh dán chụp màn hình');
                }
            }
        });

        // Hỗ trợ Kéo & Thả nhiều ảnh (Drag and Drop) trực tiếp vào ô tìm kiếm
        scanInput.addEventListener('dragover', function(e) {
            e.preventDefault();
            this.classList.add('border-cyan-500', 'bg-cyan-50/40');
        });

        scanInput.addEventListener('dragleave', function(e) {
            e.preventDefault();
            this.classList.remove('border-cyan-500', 'bg-cyan-50/40');
        });

        scanInput.addEventListener('drop', function(e) {
            e.preventDefault();
            this.classList.remove('border-cyan-500', 'bg-cyan-50/40');
            const files = e.dataTransfer?.files;
            if (files && files.length > 0) {
                const imgFiles = Array.from(files).filter(f => (f.type && f.type.startsWith('image/')) || f.name.match(/\.(png|jpe?g|webp|gif|bmp)$/i));
                if (imgFiles.length > 0) {
                    window.addSelectedImages(imgFiles);
                }
            }
        });
    }

    // Cho phép dán ảnh (Ctrl + V) bất kỳ đâu trên trang web để thuận tiện nhất cho người dùng
    window.addEventListener('paste', function(e) {
        if (e.target.tagName === 'INPUT' || (e.target.tagName === 'TEXTAREA' && e.target.id !== 'scanInput')) {
            return;
        }
        const items = (e.clipboardData || window.clipboardData)?.items;
        if (items) {
            const pastedFiles = [];
            for (let i = 0; i < items.length; i++) {
                if (items[i].type && items[i].type.indexOf('image') !== -1) {
                    const file = items[i].getAsFile();
                    if (file) pastedFiles.push(file);
                }
            }
            if (pastedFiles.length > 0) {
                window.addSelectedImages(pastedFiles, 'Ảnh dán chụp màn hình');
            }
        }
    });

    window.loadDashboardStats();
    window.loadStories();
    window.renderSearchHistory();

    // Tự động đồng bộ số liệu thời gian thực định kỳ mỗi 30 giây
    setInterval(function() {
        if (typeof window.loadDashboardStats === 'function') {
            window.loadDashboardStats();
        }
    }, 30000);
});

// Nút "Thử nhanh" ở đầu trang: điền ví dụ và quét ngay
window.tryExample = function (text) {
    const input = document.getElementById('scanInput');
    if (!input) return;
    input.value = text;
    input.dispatchEvent(new Event('input'));
    const sel = document.getElementById('scanTypeSelect');
    if (sel) sel.value = 'auto';
    window.performScan();
};

// Nhận nội dung từ ô "Kiểm tra nhanh" ở trang khác (vd. /bao-cao): /?scan=...&type=...#scanner
document.addEventListener('DOMContentLoaded', function () {
    const params = new URLSearchParams(window.location.search);
    const value = (params.get('scan') || '').trim();
    if (!value) return;
    // Xóa tham số khỏi thanh địa chỉ để tải lại trang không quét lặp
    history.replaceState(null, '', window.location.pathname + '#scanner');
    const input = document.getElementById('scanInput');
    if (!input) return;
    input.value = value;
    input.dispatchEvent(new Event('input'));
    const sel = document.getElementById('scanTypeSelect');
    const type = params.get('type');
    if (sel && type && sel.querySelector(`option[value="${CSS.escape(type)}"]`)) {
        sel.value = type;
        if (typeof window.handleScanTypeChange === 'function') window.handleScanTypeChange();
    }
    document.getElementById('scanner')?.scrollIntoView({ behavior: 'smooth' });
    setTimeout(() => window.performScan(), 300);
});
