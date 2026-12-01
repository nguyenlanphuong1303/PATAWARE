// ==========================================================
// PATAWARE - Trang Trắc nghiệm (cần nạp auth.js trước)
// ==========================================================
// ==========================================
// TRẮC NGHIỆM NHẬN DIỆN LỪA ĐẢO (kết nối API)
// ==========================================
const QUIZ_CATEGORY_LABELS = { banking: 'Ngân hàng', job_scam: 'Việc làm', impersonation: 'Mạo danh', crypto: 'Đầu tư', phishing: 'Link giả mạo', general: 'Tổng hợp' };
const QUIZ_DIFFICULTY_LABELS = { easy: 'Dễ', medium: 'Trung bình', hard: 'Khó' };

window.loadQuiz = async function() {
    const content = document.getElementById('quizContent');
    if (!content) return;
    content.innerHTML = '<div class="text-center text-sm text-slate-500 py-8"><i class="fa-solid fa-spinner fa-spin mr-1"></i>Đang tải câu hỏi...</div>';
    try {
        window.cachedQuizQuestions = await window.apiFetch('/api/v1/quiz/questions');
    } catch (err) {
        content.innerHTML = `<div class="text-center text-sm text-rose-600 py-8">${window.escapeHtml(err.message)}</div>`;
        return;
    }
    const esc = window.escapeHtml;
    const total = window.cachedQuizQuestions.length;
    content.innerHTML = `<div id="quizSummary" class="hidden"></div>` + window.cachedQuizQuestions.map((q, idx) => `
        <div class="p-5 rounded-xl bg-white border border-slate-200 shadow-sm" id="quiz-card-${q.id}">
            <div class="flex items-center justify-between gap-2 text-xs mb-2">
                <span class="text-cyan-700 font-bold">Câu hỏi ${idx + 1}/${total}</span>
                <span class="flex gap-1.5">
                    <span class="text-slate-600 text-[11px] px-2 py-0.5 rounded-md bg-slate-100 border border-slate-200">${esc(QUIZ_CATEGORY_LABELS[q.category] || q.category)}</span>
                    <span class="text-slate-600 text-[11px] px-2 py-0.5 rounded-md bg-slate-100 border border-slate-200">${esc(QUIZ_DIFFICULTY_LABELS[q.difficulty] || q.difficulty)}</span>
                </span>
            </div>
            <h4 class="font-bold text-[15px] text-slate-900 mb-2">${esc(q.scenario_title)}</h4>
            <p class="text-sm text-slate-600 leading-relaxed mb-4">${esc(q.scenario_description)}</p>
            <div class="space-y-2">
                ${q.options.map(opt => `
                    <label id="quiz-opt-${opt.id}" class="flex items-start gap-3 p-3 rounded-lg bg-slate-50 hover:bg-cyan-50 border border-slate-200 hover:border-cyan-300 cursor-pointer text-sm transition-colors has-[:checked]:border-cyan-500 has-[:checked]:bg-cyan-50">
                        <input type="radio" name="q_${q.id}" value="${opt.id}" class="mt-1 accent-cyan-600">
                        <span class="text-slate-700">${esc(opt.option_text)}</span>
                    </label>
                `).join('')}
            </div>
            <div id="quiz-exp-${q.id}" class="hidden mt-4 p-3.5 rounded-lg text-sm leading-relaxed"></div>
        </div>
    `).join('') + `
        <div class="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pt-2">
            <span class="text-xs text-slate-500"><i class="fa-solid fa-circle-info mr-1"></i>Trả lời hết các câu rồi bấm nộp bài</span>
            <button type="button" id="btnSubmitQuiz" onclick="submitQuizAnswers()" class="px-6 py-3 rounded-xl bg-gradient-to-r from-cyan-500 to-blue-600 hover:from-cyan-600 hover:to-blue-700 text-white font-bold text-sm shadow-lg shadow-cyan-500/20">
                Nộp Bài & Xem Giải Thích
            </button>
        </div>
    `;
};

window.submitQuizAnswers = async function() {
    const questions = window.cachedQuizQuestions || [];
    const answers = [];
    let firstUnanswered = null;
    questions.forEach(q => {
        const checked = document.querySelector(`input[name="q_${q.id}"]:checked`);
        if (checked) answers.push({ question_id: q.id, selected_option_id: parseInt(checked.value) });
        else if (!firstUnanswered) firstUnanswered = q.id;
    });
    if (firstUnanswered) {
        window.showToast(`Bạn còn ${questions.length - answers.length} câu chưa trả lời.`, 'warning');
        document.getElementById('quiz-card-' + firstUnanswered).scrollIntoView({ behavior: 'smooth', block: 'center' });
        return;
    }

    const btn = document.getElementById('btnSubmitQuiz');
    btn.disabled = true;
    let result;
    try {
        result = await window.apiFetch('/api/v1/quiz/submit', { method: 'POST', json: { answers } });
    } catch (err) {
        btn.disabled = false;
        window.showToast(err.message, 'error');
        return;
    }

    const selectedMap = Object.fromEntries(answers.map(a => [a.question_id, a.selected_option_id]));
    result.details.forEach(d => {
        const card = document.getElementById('quiz-card-' + d.question_id);
        card.querySelectorAll('input[type=radio]').forEach(r => r.disabled = true);
        const correctEl = document.getElementById('quiz-opt-' + d.correct_option_id);
        if (correctEl) correctEl.className = 'flex items-start gap-3 p-3 rounded-lg border text-sm bg-emerald-50 border-emerald-400';
        if (!d.is_correct) {
            const wrongEl = document.getElementById('quiz-opt-' + selectedMap[d.question_id]);
            if (wrongEl) wrongEl.className = 'flex items-start gap-3 p-3 rounded-lg border text-sm bg-rose-50 border-rose-400';
        }
        const expEl = document.getElementById('quiz-exp-' + d.question_id);
        expEl.className = 'mt-4 p-3.5 rounded-lg text-sm leading-relaxed border ' + (d.is_correct ? 'bg-emerald-50 border-emerald-200 text-emerald-900' : 'bg-rose-50 border-rose-200 text-rose-900');
        expEl.innerHTML = `<div class="font-bold mb-1">${d.is_correct ? '<i class="fa-solid fa-circle-check mr-1"></i>Chính xác!' : '<i class="fa-solid fa-circle-xmark mr-1"></i>Chưa chính xác'}</div><div class="text-slate-700">${window.escapeHtml(d.explanation)}</div>`;
    });

    const pct = result.score_percentage;
    const tone = pct >= 80 ? ['emerald', 'Xuất sắc! Bạn có phản xạ phòng chống lừa đảo rất tốt.']
        : pct >= 50 ? ['amber', 'Khá tốt! Hãy đọc kỹ giải thích các câu sai để nâng cao cảnh giác.']
        : ['rose', 'Bạn cần cảnh giác hơn. Hãy đọc kỹ phần giải thích và xem thêm mục Mẹo an toàn trên trang chủ.'];
    const summary = document.getElementById('quizSummary');
    summary.className = `p-5 rounded-xl border bg-${tone[0]}-50 border-${tone[0]}-200 flex flex-col sm:flex-row sm:items-center justify-between gap-4`;
    summary.innerHTML = `
        <div>
            <div class="text-3xl font-black text-${tone[0]}-600">${result.correct_answers}/${result.total_questions} <span class="text-base font-bold">câu đúng (${pct}%)</span></div>
            <div class="text-sm text-slate-700 mt-1">${tone[1]}</div>
        </div>
        <button type="button" onclick="loadQuiz(); document.getElementById('quiz').scrollIntoView({behavior:'smooth'})" class="px-5 py-2.5 rounded-xl bg-white border border-slate-300 hover:border-cyan-500 text-slate-700 font-bold text-sm"><i class="fa-solid fa-rotate-right mr-1"></i>Làm lại</button>`;
    summary.scrollIntoView({ behavior: 'smooth', block: 'center' });
    btn.classList.add('hidden');
};


document.addEventListener('DOMContentLoaded', () => window.loadQuiz());
