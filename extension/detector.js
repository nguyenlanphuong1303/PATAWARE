// ==============================================================================
// PATAWARE DETECTOR - Nhận diện cờ bạc / game bài đổi thưởng / nội dung người lớn 18+
// Dùng chung cho background.js (importScripts) và content.js. Bản đối chiếu của
// app/services/content_filter.py ở backend - sửa một nơi nhớ sửa nơi kia.
// ==============================================================================
(function (root) {
    // Từ khóa đủ dài/đặc trưng: tìm theo chuỗi con trong tên miền
    const GAMBLING_STRONG = [
        "kubet", "ku789", "thabet", "tha789", "sunwin", "rikvip", "b52club", "188bet", "bet188", "jun88",
        "shbet", "f8bet", "789bet", "okvip", "789club", "taixiu", "keonhacai", "xoso66", "dagatructiep",
        "cmd368", "dafabet", "bong88", "sbobet", "sbotop", "12bet", "1xbet", "nhacai", "nohu", "xocdia",
        "baccarat", "casino", "fun88", "hitclub", "manclub", "gamebaidoithuong", "sin88", "red88", "five88",
        "lucky88", "sv388", "vn88", "debet", "iwin", "tipclub", "68gamebai", "68club", "bigkool", "zowin",
        "vinwin", "rikwin", "sodo66", "saba-sports", "nhacaiuytin", "soicau", "lode88", "cacuoc"
    ];
    // Từ khóa ngắn, dễ trùng: chỉ khớp khi là nguyên một "token" (hoặc token + số) của tên miền
    const GAMBLING_SHORT = ["w88", "m88", "fb88", "bk8", "new88", "hi88", "mb66", "go88", "ku11", "k8vn", "mu9",
        "banca", "daga", "sodo", "b52", "win88", "net88"];
    const GAMBLING_PHRASES = [
        "nha cai", "tai xiu", "no hu", "ban ca doi thuong", "game bai doi thuong", "danh bai doi thuong",
        "keo nha cai", "ty le keo", "soi cau", "xoc dia", "baccarat", "slot game", "ca cuoc bong da",
        "casino online", "dai ly nha cai", "nha cai uy tin", "dang ky tang", "rut tien nhanh", "bau cua",
        "lo de online", "danh de online", "xi dach", "mau binh", "poker online"
    ];

    const ADULT_STRONG = [
        "porn", "xvideos", "xnxx", "phimsex", "javhd", "hentai", "sexvn", "vlxx", "lauxanh", "gaixinh18",
        "goidau", "showhang", "clipnong", "thudam", "sextube", "pornhub", "stripchat", "chaturbate",
        "onlyfans-leak", "sexchat", "subnhanh18", "xhamster", "redtube", "youporn", "phimxx", "sexviet",
        "xemsex", "jav-", "javmost", "9sex", "motsex", "hotgirl18", "clipsex", "livesex", "camsex"
    ];
    const ADULT_PATH = ["porn", "xvideos", "xnxx", "hentai", "phimsex", "clipsex"];
    const ADULT_SHORT = ["sex", "xxx", "18plus", "jav", "av18", "nsfw"];
    const ADULT_PHRASES = [
        "phim sex", "xem sex", "sex viet", "phim 18+", "khieu dam", "gai goi",
        "adults only", "noi dung nguoi lon", "clip nong", "phim nguoi lon", "porn", "xxx", "hentai",
        "18+ only", "tuoi 18+", "chat sex"
    ];

    // 'chữ + số + bet/vip/club/win' (vd. abc88club) hoặc 'bet + số' - kiểu đặt tên nhà cái
    const MAU_NHA_CAI = /^(?:[a-z]{0,6}\d{2,4}(?:bet|vip|club|win)|bet\d{2,4})$/;

    function boDau(s) {
        return s.replace(/đ/g, "d").replace(/Đ/g, "D").normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();
    }

    // Khớp nguyên cụm từ (có ranh giới từ) để 'lo cu' không dính vào 'balo cute', 'no hu' vào 'khong hu'...
    function coCum(t, phrase) {
        const esc = phrase.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
        return new RegExp("(?<![a-z0-9])" + esc + "(?![a-z0-9])").test(t);
    }

    function matchShort(tokens, keys) {
        for (const t of tokens) {
            for (const k of keys) {
                if (t === k || new RegExp("^" + k.replace(/[.*+?^${}()|[\]\\]/g, "\\$&") + "\\d{1,3}$").test(t)) return k;
            }
        }
        return null;
    }

    function result(category, hits) {
        const g = category === "GAMBLING";
        return {
            is_malicious: true,
            risk_score: g ? 95 : 92,
            risk_level: "DANGEROUS",
            category,
            reasons: [g
                ? `Phát hiện dấu hiệu website cờ bạc, cá cược hoặc game bài đổi thưởng trái phép (${hits.slice(0, 3).join(", ")}).`
                : `Nội dung người lớn 18+ không phù hợp với học sinh/trẻ em (${hits.slice(0, 3).join(", ")}).`]
        };
    }

    // Phân tích theo URL (tức thì, không cần tải trang). Trả null nếu không vi phạm.
    function checkUrl(url) {
        let u;
        try { u = new URL(url); } catch { return null; }
        const host = u.hostname.toLowerCase();
        const hostClean = host.replace(/[^a-z0-9]/g, "");
        const tokens = host.split(/[-._]+/).filter(Boolean);
        const path = (u.pathname + u.search).toLowerCase();

        let hits = GAMBLING_STRONG.filter(k => host.includes(k) || hostClean.includes(k));
        const gs = matchShort(tokens, GAMBLING_SHORT);
        if (gs) hits.push(gs);
        if (!hits.length && tokens.slice(0, -1).some(t => MAU_NHA_CAI.test(t))) hits.push("mẫu tên nhà cái");
        if (hits.length) return result("GAMBLING", hits);

        hits = ADULT_STRONG.filter(k => host.includes(k) || hostClean.includes(k));
        const as = matchShort(tokens, ADULT_SHORT);
        if (as) hits.push(as);
        hits = hits.concat(ADULT_PATH.filter(k => path.includes(k)));
        if (hits.length) return result("ADULT", [...new Set(hits)]);
        return null;
    }

    // Phân tích nội dung trang (tiêu đề, mô tả, đoạn văn bản đầu trang). Trả null nếu không vi phạm.
    function checkPageText(text, metaRating) {
        const rating = (metaRating || "").toLowerCase();
        // Nhiều trang 18+ tự gắn nhãn RTA / rating=adult
        if (rating.includes("rta-5042-1996-1400-1577-rta") || /\b(adult|mature|restricted)\b/.test(rating)) {
            return result("ADULT", ["trang tự gắn nhãn 18+ (RTA/adult)"]);
        }
        const t = boDau(text || "");
        const g = GAMBLING_PHRASES.filter(p => coCum(t, p));
        if (g.length >= 3) return result("GAMBLING", g);
        const a = ADULT_PHRASES.filter(p => coCum(t, p));
        if (a.length >= 3) return result("ADULT", a);
        return null;
    }

    root.PatawareDetector = { checkUrl, checkPageText };
})(typeof self !== "undefined" ? self : this);
