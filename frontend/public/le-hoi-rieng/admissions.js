/*
 * Bộ hình ngày lễ riêng của bản Tuyển sinh: máy bay giấy bay vòng qua màn hình, để lại nét đứt.
 * Nạp khi PORTAL_HOLIDAY_SET=admissions, dùng cùng /le-hoi.js. Không có dải treo ngang phía trên.
 */
window.LE_HOI_RIENG = function (L) {
  var f = L.f;
  var NAVY = "#1d4f91", INK = "#163a6e";

  // Máy bay giấy hướng sang phải, mũi ở (64,14). scarf: khăn len đỏ bay sau đuôi (Noel).
  function plane(x, y, k, flip, scarf) {
    var t = "translate(" + f(x) + " " + f(y) + ")" + (flip ? " scale(-" + k + " " + k + ")" : " scale(" + k + ")");
    var s = "<g transform='" + t + "' stroke='" + INK + "' stroke-width='" + f(1.5 / k) + "' stroke-linejoin='round'>";
    if (scarf) s += "<path d='M6 9q-9-3-17 3t-17 2' fill='none' stroke='#d6303a' stroke-width='" + f(4.2 / k) + "' stroke-linecap='round'/><path d='M-9 11.500l-2 5M-19 13.500l-1 5' stroke='#fff' stroke-width='" + f(1.6 / k) + "' stroke-linecap='round'/>";
    s += "<path d='M0 6L64 14L18 18Z' fill='#ffffff'/><path d='M18 18L64 14L20 25Z' fill='#9db6d9'/><path d='M18 18L64 14L26 34Z' fill='#dbe7f7'/>";
    return s + "</g>";
  }
  function sparkle(x, y, r, k) { return "<g class='w' style='--p:-" + (k * 700) + "ms'>" + L.star(x, y, r, "#f5b93c") + "</g>"; }

  // Máy bay lớn: bay từ trái sang phải, nét đứt phía sau có một vòng nhào lộn.
  function bigPlane() {
    var p = "M4 118C70 122 96 70 140 76C188 82 190 138 150 136C112 134 122 78 176 68C236 57 300 66 366 36";
    return "<svg viewBox='0 0 470 150'>" +
      "<path class='vet' d='" + p + "' fill='none' stroke='" + NAVY + "' stroke-opacity='.5' stroke-width='2.400' stroke-dasharray='7 8' stroke-linecap='round'/>" +
      sparkle(150, 136, 4.5, 0) + sparkle(176, 68, 3.5, 2) + sparkle(96, 92, 3, 4) +
      plane(366, 18, 1.4, false, true) + "</svg>";
  }
  // Máy bay nhỏ bay ngược lại (chỉ trên màn hình rộng).
  function smallPlane() {
    return "<svg viewBox='0 0 230 64'><path class='vet' d='M226 44C182 50 150 22 104 26C90 27 76 24 64 20' fill='none' stroke='" + NAVY + "' stroke-opacity='.4' stroke-width='2' stroke-dasharray='6 7' stroke-linecap='round'/>" +
      plane(64, 8, 0.8, true, false) + "</svg>";
  }

  // Quả châu treo ở góc: nền xanh, máy bay giấy trắng.
  function orn() {
    return L.orna("<path d='M19 12h8v6h-8z' fill='#d6a33a'/><circle cx='23' cy='35' r='18' fill='#c3202f'/><path d='M12 28q4-9 13-10' fill='none' stroke='#fff' stroke-opacity='.35' stroke-width='3' stroke-linecap='round'/>" +
      "<g transform='translate(9.500 29) scale(.42)'><path d='M0 6L64 14L18 18Z' fill='#fff'/><path d='M18 18L64 14L20 25Z' fill='#9db6d9'/><path d='M18 18L64 14L26 34Z' fill='#dbe7f7'/></g>" +
      "<path d='M8 44q8 6 15 6' fill='none' stroke='#fff' stroke-opacity='.6' stroke-width='1.300' stroke-dasharray='2 2.500'/>");
  }

  function person(x, y, coat, bag, scarf) { // người đi bộ nhỏ, đứng trên (x, y)
    return "<g transform='translate(" + x + " " + y + ")'>" +
      "<path d='M-5 0l2-15M5 0l-2-15' stroke='#2b3550' stroke-width='3.400' stroke-linecap='round'/>" +
      "<path d='M-8-14q-1-17 8-18q9 1 8 18z' fill='" + coat + "'/>" +
      "<path d='M5-30h7v13h-7z' fill='" + bag + "' rx='2'/>" +
      (scarf ? "<path d='M-6-30q6 3 12 0' stroke='#d6303a' stroke-width='3.400' fill='none' stroke-linecap='round'/>" : "") +
      "<circle cy='-38' r='6.500' fill='#f1c7a5'/><path d='M-6.500-39q1-8 6.500-7.500q6 0 6.500 7.500q-3-4-6.500-4t-6.500 4z' fill='#2a2a2a'/></g>";
  }
  function tree(x, y, h) {
    var s = "", k = h / 100;
    [[0, 44, 38], [-28, 36, 30], [-52, 28, 22]].forEach(function (t, i) {
      var b = y + t[0] * k, w = t[1] * k, ht = t[2] * k;
      s += "<path d='M" + f(x - w) + " " + f(b) + "L" + f(x) + " " + f(b - ht - 14 * k) + "L" + f(x + w) + " " + f(b) + "Z' fill='" + ["#1f6a45", "#257a50", "#2d8a5b"][i] + "'/><path d='M" + f(x - w * 0.8) + " " + f(b - 2) + "q" + f(w * 0.8) + " " + f(6 * k) + " " + f(w * 1.6) + " 0' fill='none' stroke='#fff' stroke-opacity='.85' stroke-width='2.400' stroke-linecap='round'/>";
    });
    s += "<path d='M" + f(x - 6 * k) + " " + f(y) + "h" + f(12 * k) + "v" + f(12 * k) + "h-" + f(12 * k) + "z' fill='#7a4b2e'/>";
    [[-20, -6], [14, -10], [-8, -32], [18, -36], [-4, -58], [8, -18]].forEach(function (p, i) {
      s += "<circle class='w' style='--p:-" + i * 480 + "ms' cx='" + f(x + p[0] * k) + "' cy='" + f(y + p[1] * k) + "' r='3.600' fill='" + ["#ffd66b", "#ff8f7a", "#fff1c9"][i % 3] + "'/>";
    });
    return s + "<g class='w'>" + L.star(x, y - 96 * k, 9, "#ffd66b") + "</g>";
  }

  // Thiệp: cổng trường phủ tuyết đón tân sinh viên, máy bay giấy trên trời.
  function gate() {
    var s = "<defs><linearGradient id='tsk' x1='0' y1='0' x2='0' y2='1'><stop offset='0' stop-color='#0d2350'/><stop offset='.65' stop-color='#2d5aa0'/><stop offset='1' stop-color='#8fb3e0'/></linearGradient></defs>";
    s += "<path d='M0 0h380v360H0z' fill='url(#tsk)'/>" + L.stars(46, 170);
    s += "<path class='vet' d='M18 132C70 140 96 96 132 100C168 104 170 146 140 144C112 142 124 100 170 88C214 77 248 84 286 62' fill='none' stroke='#dbe7f7' stroke-opacity='.6' stroke-width='2' stroke-dasharray='6 7' stroke-linecap='round'/>";
    s += plane(286, 48, 0.85, false, true);
    // cổng
    s += "<path d='M0 282Q190 262 380 282V360H0z' fill='#eef4fb'/><path d='M0 300Q190 286 380 304V360H0z' fill='#dfe9f6'/>";
    s += "<path d='M92 152h30v138H92zM258 152h30v138h-30z' fill='#f3e9d6'/><path d='M92 152h30v8H92zM258 152h30v8h-30z' fill='#c9b48e'/>";
    s += "<path d='M84 126h212v30H84z' fill='" + NAVY + "'/><path d='M84 126h212v4H84z' fill='#2f68b3'/>";
    s += "<text x='190' y='146' text-anchor='middle' font-family='Inter,system-ui,sans-serif' font-size='12.500' font-weight='700' letter-spacing='1.400' fill='#fff'>CHÀO TÂN SINH VIÊN</text>";
    s += "<path d='M80 127q8-10 20-6q14-7 26 0q16-8 30 0q18-6 34 0q16-7 32 0q16-6 30 1q12-5 24 0q8 0 8 5H80z' fill='#fff'/>";
    s += "<path d='M88 152q19-9 38 0zM254 152q19-9 38 0z' fill='#fff'/>";
    for (var i = 0; i < 9; i++) s += "<circle class='w' style='--p:-" + i * 430 + "ms' cx='" + (100 + i * 22.5) + "' cy='" + (164 + (i % 2) * 4) + "' r='3.200' fill='" + ["#ffd66b", "#ff8f7a", "#9fe0b8"][i % 3] + "'/>";
    s += "<path d='M100 160q90 18 180 0' fill='none' stroke='#2b6b45' stroke-width='1.600'/>";
    // cây thông, người đi qua cổng
    s += tree(46, 286, 120) + tree(338, 290, 96);
    s += person(160, 300, "#2f68b3", "#f0a93a", true) + person(194, 304, "#d6303a", NAVY, false) + person(226, 298, "#2d8a5b", "#d6a33a", true);
    s += "<path d='M150 310q40 8 90-2' fill='none' stroke='#c9d8ea' stroke-width='2' stroke-dasharray='3 5' stroke-linecap='round'/>";
    return L.pic("Cổng trường phủ tuyết đêm Giáng sinh, các bạn tân sinh viên đi qua cổng, máy bay giấy bay trên trời", s);
  }

  var CSS = ".ts-bay .vet{animation:tsv 1.6s linear infinite}@keyframes tsv{to{stroke-dashoffset:-30}}@media (prefers-reduced-motion:reduce){.ts-bay .vet{animation:none}}";
  var LOP = [
    { kieu: "bay", lop: "ts-bay", w: 470, h: 150, wNho: 270, y: 0.14, doc: 0.1, giay: 15, sau: 1.5, song: 1, nhun: 18, svg: bigPlane },
    { kieu: "bay", lop: "ts-bay", w: 230, h: 64, y: 0.58, doc: -0.14, giay: 17, sau: 10, chieu: "trai", song: 1.5, nhun: 10, dienThoai: false, svg: smallPlane }
  ];

  var DO = ":root{--brand:#bb1e2d!important;--primary:354 72% 43%!important;--destructive:29 100% 27%}" +
    ".dark{--brand:#b8323f!important;--primary:354 57% 46%!important;--destructive:29 100% 30%}" +
    ".dark .text-brand,.dark .text-primary{color:#f5a3a8}" +
    // Nút chính đã đỏ nên nút xóa và chữ báo lỗi chuyển sang cam nâu.
    ".text-red-600{color:#8a4300}.bg-red-600{background-color:#8a4300}.bg-red-600:hover{background-color:#6f3600}.dark .text-red-400,.dark .text-destructive{color:#f0a860}";

  return {
    chung: { garland: false, lop: LOP, css: CSS },
    noel: {
      garland: false, lop: LOP, css: CSS,
      // Áo đỏ thắm trong mùa Noel; tắt trang trí hoặc hết dịp là về màu gốc. --brand và --primary do trang ghi thẳng vào thẻ html nên cần !important.
      trang: DO,
      logo: "header img:not([alt=Avatar]),img[width='64'][height='64']",
      tuyet: { o: "dau", vao: "header.bg-brand", bang: true, h: 20, hNho: 16, hat: 58 },
      orn: orn, scene: gate, fall: "none",
      nut: ["Phóng máy bay giấy", "Launch a paper plane"],
      colors: ["#ffd66b", "#dbe7f7", "#ff8f7a", "#9fe0b8"],
      card: ["#7a1420", "#fbdedb"], nutMau: ["#ffd66b", "#5a0e17"],
      vi: { h: "Giáng sinh an lành", p: "Chúc các bạn thí sinh và quý phụ huynh một mùa Giáng sinh ấm áp, ôn tập vững vàng để tự tin bước qua cổng trường đại học mơ ước." },
      en: { h: "Merry Christmas", p: "Wishing every applicant and family a warm Christmas, and steady study on the way to the university of your dreams." }
    }
  };
};
