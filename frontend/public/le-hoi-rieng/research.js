/* Bộ hình ngày lễ "chòm sao": dành cho hệ thống nghiên cứu. Dùng cùng /le-hoi.js, bật bằng PORTAL_HOLIDAY_SET=research. */
window.LE_HOI_RIENG = function (L) {
  var f = L.f;
  // Sao bốn cánh nhọn.
  function spark(x, y, r, c) {
    var q = r * 0.16;
    return "<path d='M" + f(x) + " " + f(y - r) + "Q" + f(x + q) + " " + f(y - q) + " " + f(x + r) + " " + f(y) + "Q" + f(x + q) + " " + f(y + q) + " " + f(x) + " " + f(y + r) + "Q" + f(x - q) + " " + f(y + q) + " " + f(x - r) + " " + f(y) + "Q" + f(x - q) + " " + f(y - q) + " " + f(x) + " " + f(y - r) + "z' fill='" + c + "'/>";
  }
  // Cây thông ghép từ các nút mạng, khung rộng 100 cao 100, gốc ở đỉnh cây.
  var TREE = [[0, 0], [-15, 24], [14, 25], [-27, 49], [1, 45], [27, 50], [-40, 76], [-13, 73], [15, 74], [41, 77], [0, 100]];
  var LINK = [[0, 1], [0, 2], [1, 2], [1, 3], [1, 4], [2, 4], [2, 5], [3, 4], [4, 5], [3, 6], [3, 7], [4, 7], [4, 8], [5, 8], [5, 9], [6, 7], [7, 8], [8, 9], [7, 10], [8, 10]];
  function netTree(x, y, k, line, w, R) {
    var d = "", s = "", col = ["#ffd86b", "#7fc4ff", "#ff9b8a", "#fff3cf"];
    LINK.forEach(function (e) { var a = TREE[e[0]], b = TREE[e[1]]; d += "M" + f(x + a[0] * k) + " " + f(y + a[1] * k) + "L" + f(x + b[0] * k) + " " + f(y + b[1] * k); });
    TREE.forEach(function (q, i) { if (i) s += "<circle class='w' style='--p:-" + (i * 610) % 4000 + "ms' cx='" + f(x + q[0] * k) + "' cy='" + f(y + q[1] * k) + "' r='" + f(R * (i % 3 ? 1 : 1.35)) + "' fill='" + col[i % 4] + "'/>"; });
    return "<path d='" + d + "' fill='none' stroke='" + line + "' stroke-width='" + w + "' stroke-linecap='round'/>" + s + spark(x, y, R * 3.6, "#ffe08a");
  }
  function globe() {
    return L.orna("<rect x='17.5' y='10' width='11' height='7' rx='1.5' fill='#e2b557'/><circle cx='23' cy='36' r='20' fill='url(#rg)'/><circle cx='23' cy='36' r='19.3' fill='none' stroke='#ffc9b8' stroke-opacity='.55' stroke-width='1.2'/>" +
      netTree(23, 23, 0.27, "#ffd9c2", 0.9, 1.45) + "<ellipse cx='14.5' cy='27' rx='4.4' ry='2.4' transform='rotate(-42 14.5 27)' fill='#fff' opacity='.4'/>",
      "<defs><radialGradient id='rg' cx='.38' cy='.3' r='.85'><stop offset='0' stop-color='#d0384c'/><stop offset='.55' stop-color='#8f1a2c'/><stop offset='1' stop-color='#4a0a16'/></radialGradient></defs>");
  }
  function pine(x, b, h) {
    var s = ""; for (var k = 0; k < 3; k++) { var w = h * (0.17 + k * 0.08), t = b - h + k * h * 0.24; s += "<path d='M" + x + " " + f(t) + "l" + f(w) + " " + f(h * 0.42) + "h" + f(-2 * w) + "z' fill='" + (k % 2 ? "#14405a" : "#184d68") + "'/><path d='M" + x + " " + f(t) + "l" + f(w * 0.42) + " " + f(h * 0.17) + "q" + f(-w * 0.4) + " " + f(h * 0.05) + " " + f(-w * 0.84) + " 0z' fill='#e6f1fb'/>"; } return s;
  }
  function observatory() {
    var s = L.sky("#071a3d", "#17427f", "#6d8fc4", "<radialGradient id='ha'><stop offset='0' stop-color='#ffd68a' stop-opacity='.75'/><stop offset='1' stop-color='#ffd68a' stop-opacity='0'/></radialGradient>") + L.stars(60, 210);
    // Chòm sao hình cây thông, nơi kính thiên văn đang nhìn tới.
    s += netTree(268, 38, 1.24, "#8dbcf2", 1.5, 3.3);
    s += "<path d='M0 268q70-34 150-18t120-6 110 4v112H0z' fill='#2b5288'/>" + pine(330, 292, 62) + pine(362, 300, 46) + pine(26, 300, 54);
    // Đài thiên văn: tường, mái vòm, khe mở, kính.
    s += "<ellipse cx='128' cy='252' rx='120' ry='74' fill='url(#ha)'/><path d='M66 238h124v66H66z' fill='#dfe8f4'/><path d='M154 238h36v66h-36z' fill='#b9c8de'/><path d='M60 230h136v11H60z' fill='#8ba3c6'/>";
    s += "<path d='M66 230a62 62 0 0 1 124 0z' fill='#f3f7fc'/><path d='M150 172.500a62 62 0 0 1 40 57.500h-24q-2-36-16-57.500z' fill='#c6d4e8'/>";
    s += "<path d='M128 230q2-34 24-57l20 14q-16 17-18 43z' fill='#14305e'/><g transform='translate(146 212) rotate(-48)'><path d='M-14-7h44v14h-44z' fill='#d9a441'/><path d='M30-9.500h30v19H30z' fill='#f0c05c'/><path d='M58-12h7v24h-7z' fill='#a87420'/><path d='M-22-4h9v8h-9z' fill='#7a5316'/></g>";
    s += "<path d='M68 224q6-46 46-54-30 18-34 54z' fill='#fff'/>";
    s += L.win(82, 256, 15, 20, "#ffcf6e", 1) + L.win(160, 256, 15, 20, "#ffc55a", 3) + "<path class='w' style='--p:-700ms' d='M114 304v-32q0-14 14-14t14 14v32z' fill='#ffd98c'/><path d='M128 258v46' stroke='#a87420' stroke-width='1.600'/>";
    // Vòng lá trên cửa.
    s += "<circle cx='128' cy='249' r='7' fill='none' stroke='#2f7d5b' stroke-width='4'/><circle cx='128' cy='256' r='2.200' fill='#d8323c'/>";
    s += "<path d='M0 300q80-14 170-4t210-6v70H0z' fill='#dbe8f6'/><path d='M0 322q90-15 190-4t190-8v50H0z' fill='#f7fbff'/>";
    // Hai người ngắm sao.
    function person(x, y, c, k) { return "<path d='M" + x + " " + y + "c-5 0-8 4-8.500 11l-1 14h19l-1-14c-.5-7-3.500-11-8.500-11z' fill='" + c + "'/><path d='M" + (x - 6) + " " + (y + 3) + "h12v4h-12z' fill='" + k + "'/><circle cx='" + x + "' cy='" + (y - 4) + "' r='5.200' fill='#e9c6a2'/><path d='M" + (x - 6) + " " + (y - 5) + "q6-9.500 12 0z' fill='" + k + "'/><circle cx='" + x + "' cy='" + (y - 11) + "' r='2' fill='#fff'/>"; }
    s += person(236, 304, "#1f5fae", "#d8323c") + person(258, 309, "#c9563f", "#f0c05c") + "<path d='M241 310l15-13' stroke='#1f5fae' stroke-width='4.500' stroke-linecap='round'/>";
    return L.pic("Đài thiên văn trong đêm Giáng sinh, kính nhìn lên chòm sao hình cây thông", s);
  }
  // Chòm sao hình cây thông ở khoảng trống góc trên phải; các nút lần lượt sáng từ gốc lên ngọn rồi giữ sáng.
  function constellation() {
    var X = 80, Y = 24, k = 1.36, lines = "", nodes = "", n = TREE.length, at = function (q) { return [f(X + q[0] * k), f(Y + q[1] * k)]; };
    var delay = function (i) { return "style='animation-delay:" + ((n - i) * 150) + "ms'"; };
    LINK.forEach(function (e) { lines += "<path class='noi' " + delay(e[1]) + " d='M" + at(TREE[e[0]]) + "L" + at(TREE[e[1]]) + "'/>"; });
    TREE.forEach(function (q, i) {
      if (!i) return;
      var a = at(q), gold = i % 3 === 0, r = gold ? 4.6 : 3.4;
      nodes += "<g class='sao' " + delay(i) + ">" + (gold ? "<circle cx='" + a[0] + "' cy='" + a[1] + "' r='10' fill='#ffc94d' opacity='.22'/>" : "") + "<circle cx='" + a[0] + "' cy='" + a[1] + "' r='" + r + "' fill='" + (gold ? "#f6b93b" : "#3f8fe8") + "' stroke='#fff' stroke-width='1'/></g>";
    });
    return "<svg viewBox='0 0 160 176'><g fill='none' stroke='#6ea3e2' stroke-width='1.4' stroke-linecap='round'>" + lines + "</g>" + nodes + "<g class='sao' " + delay(0) + "><circle cx='" + X + "' cy='" + Y + "' r='20' fill='#ffc94d' opacity='.18'/>" + spark(X, Y, 17, "#f6b93b") + "<circle cx='" + X + "' cy='" + Y + "' r='3' fill='#fff8e1'/></g></svg>";
  }
  // Sao băng: đuôi nằm đúng hướng bay, tính theo cỡ màn hình.
  function meteor(o) {
    return function (g) {
      var a = Math.atan2(innerHeight * o.doc, innerWidth + g.w), len = g.w - 14, x = len * Math.cos(a), y = len * Math.sin(a), hx = 8 + x, hy = 8 + y;
      return "<svg viewBox='0 0 " + g.w + " " + g.h + "'><defs><linearGradient id='bg' gradientUnits='userSpaceOnUse' x1='8' y1='8' x2='" + f(hx) + "' y2='" + f(hy) + "'><stop offset='0' stop-color='#6ea3e2' stop-opacity='0'/><stop offset='.7' stop-color='#6ea3e2' stop-opacity='.55'/><stop offset='1' stop-color='#ffc94d'/></linearGradient></defs><path d='M8 8L" + f(hx) + " " + f(hy) + "' stroke='url(#bg)' stroke-width='2.600' stroke-linecap='round'/>" + spark(hx, hy, 8, "#f6b93b") + "</svg>";
    };
  }
  function bay(w, y, doc, giay, sau) { return { kieu: "bay", w: w, h: Math.round(w * 0.75), wNho: Math.round(w * 0.7), y: y, doc: doc, giay: giay, sau: sau, nhun: 0, svg: meteor({ doc: doc }) }; }
  var DO = ":root{--brand:#8a1a2b!important;--primary:351 68% 32%!important;--destructive:29 100% 27%}" +
    ".dark{--brand:#a32a3c!important;--primary:351 59% 40%!important;--destructive:29 100% 30%}" +
    "header.bg-brand{background-color:#6d1122}" +
    ".dark .text-brand,.dark .text-primary{color:#f2a0aa}" +
    // Nút chính đã đỏ nên nút xóa và chữ báo lỗi chuyển sang cam nâu.
    ".text-red-600{color:#8a4300}.bg-red-600{background-color:#8a4300}.bg-red-600:hover{background-color:#6f3600}.dark .text-red-400,.dark .text-destructive{color:#f0a860}";
  return {
    noel: {
      nut: ["Thả sao băng", "Send shooting stars"],
      garland: false, orn: globe, scene: observatory, fall: "none",
      // Áo đỏ rượu trong mùa Noel: chỉ đổi biến màu, tắt trang trí hoặc hết dịp là về màu gốc. --brand và --primary do trang ghi thẳng vào thẻ html nên cần !important.
      trang: DO,
      logo: "header img:not([alt=Avatar]),img[width='64'][height='64']",
      tuyet: { o: "dau", vao: "header.bg-brand", h: 9, hNho: 10, hat: 37 },
      // Chỗ đặt chòm sao do trang chủ và trang trò chuyện trống dành sẵn (components/holiday-spot.tsx).
      lop: [
        { kieu: "gan", vao: "[data-holiday-spot]", w: 160, h: 176, theo: 1, ay: 0, by: 0, svg: constellation },
        bay(190, 0.08, 0.05, 3.4, 4), bay(120, 0.09, 0.04, 3, 8)
      ],
      css: ".sao{animation:sao-sang 1s ease-out backwards}.noi{animation:sao-noi 1s ease-out backwards}@keyframes sao-sang{from{opacity:.3}60%{opacity:1}}@keyframes sao-noi{from{opacity:0}}",
      card: ["#5f0f1f", "#f6d5d2"], nutMau: ["#ffd86b", "#4a0a16"],
      vi: { h: "Giáng sinh an lành", p: "Chúc bạn một mùa lễ ấm áp và một năm mới có thêm nhiều phát hiện hay." },
      en: { h: "Merry Christmas", p: "Wishing you a warm holiday and a new year full of good discoveries." }
    }
  };
};
