/* Bộ hình ngày lễ "chòm sao": dành cho hệ thống nghiên cứu. Dùng cùng /le-hoi.js, bật bằng PORTAL_HOLIDAY_SET=research. */
window.LE_HOI_RIENG = function (L) {
  var f = L.f;
  // Sao bốn cánh nhọn.
  function spark(x, y, r, c) {
    var q = r * 0.16;
    return "<path d='M" + f(x) + " " + f(y - r) + "Q" + f(x + q) + " " + f(y - q) + " " + f(x + r) + " " + f(y) + "Q" + f(x + q) + " " + f(y + q) + " " + f(x) + " " + f(y + r) + "Q" + f(x - q) + " " + f(y + q) + " " + f(x - r) + " " + f(y) + "Q" + f(x - q) + " " + f(y - q) + " " + f(x) + " " + f(y - r) + "z' fill='" + c + "'/>";
  }
  // Mỗi chòm: các điểm [x, y, cỡ] trong khung rộng 100, và các cặp nối. Sao sáng nhất là sao thứ hai của mỗi chòm.
  var SKY = [
    { p: [[0, 9, 2], [21, 14, 3.4], [39, 11, 2.2], [57, 19, 2.6], [61, 31, 2.2], [92, 33, 2.4], [96, 17, 3]], e: [[0, 1], [1, 2], [2, 3], [3, 4], [4, 5], [5, 6], [6, 3]] }, // Bắc Đẩu
    { p: [[2, 13, 2.6], [25, 30, 3.4], [47, 15, 3], [71, 32, 2.4], [96, 11, 2.8]], e: [[0, 1], [1, 2], [2, 3], [3, 4]] }, // Thiên Hậu
    { p: [[8, 24, 2.4], [30, 11, 3.4], [55, 9, 2.2], [78, 18, 2.8], [60, 31, 2.2], [35, 33, 2.4], [98, 29, 2]], e: [[0, 1], [1, 2], [2, 3], [3, 4], [4, 5], [5, 0], [3, 6], [1, 4]] } // mạng nút
  ];
  function garland(g) {
    var w = g.small ? 104 : 150, gap = g.small ? 24 : 62, n = Math.max(2, Math.floor((g.w + gap) / (w + gap))), step = g.w / n, s = "", glow = "", k = 0, total = n * 6;
    for (var i = 0; i < n; i++) {
      var c = SKY[i % SKY.length], x0 = i * step + (step - w) / 2, sy = g.small ? 0.72 : 0.68, at = function (q) { return [x0 + q[0] * w / 100, 1 + q[1] * sy]; }, d = "";
      c.e.forEach(function (e) { d += "M" + at(c.p[e[0]]).map(f) + "L" + at(c.p[e[1]]).map(f); });
      s += "<path d='" + d + "' fill='none' stroke='#5e93d6' stroke-width='1.2' stroke-linecap='round'/>";
      c.p.forEach(function (q, j) {
        var a = at(q), r = q[2] * (g.small ? 0.9 : 1.1);
        if (j === 1) glow += L.lit(a[0], a[1], r * 4.2, k++, total, spark(a[0], a[1], r * 2.3, "#f6b93b") + "<circle cx='" + f(a[0]) + "' cy='" + f(a[1]) + "' r='" + f(r * 0.5) + "' fill='#fff8e1'/>");
        else if (j % 3 === 0) glow += L.lit(a[0], a[1], r * 3, k++, total, "<circle cx='" + f(a[0]) + "' cy='" + f(a[1]) + "' r='" + f(r) + "' fill='#ffd86b' stroke='#d9962a' stroke-width='.8'/>");
        else s += "<circle cx='" + f(a[0]) + "' cy='" + f(a[1]) + "' r='" + f(r) + "' fill='#2f7fe0' stroke='#e8f2ff' stroke-width='.9'/>";
      });
    }
    return "<g class='n'>" + s + "</g>" + glow;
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
    return L.orna("<rect x='17.5' y='10' width='11' height='7' rx='1.5' fill='#e2b557'/><circle cx='23' cy='36' r='20' fill='url(#rg)'/><circle cx='23' cy='36' r='19.3' fill='none' stroke='#8fc0f5' stroke-opacity='.55' stroke-width='1.2'/>" +
      netTree(23, 23, 0.27, "#9cc9f7", 0.9, 1.45) + "<ellipse cx='14.5' cy='27' rx='4.4' ry='2.4' transform='rotate(-42 14.5 27)' fill='#fff' opacity='.4'/>",
      "<defs><radialGradient id='rg' cx='.38' cy='.3' r='.85'><stop offset='0' stop-color='#2f6fc4'/><stop offset='.55' stop-color='#123f82'/><stop offset='1' stop-color='#081f47'/></radialGradient></defs>");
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
  function node(c, color, i) { // sao bốn cánh, xen cặp nút nối nhau
    if (i % 3 === 2) { c.lineWidth = 2; c.beginPath(); c.moveTo(-9, 6); c.lineTo(9, -6); c.stroke(); c.beginPath(); c.arc(-9, 6, 5, 0, 6.3); c.fill(); c.beginPath(); c.arc(9, -6, 3.6, 0, 6.3); c.fill(); return; }
    c.beginPath(); c.moveTo(0, -17); c.quadraticCurveTo(2.6, -2.6, 17, 0); c.quadraticCurveTo(2.6, 2.6, 0, 17); c.quadraticCurveTo(-2.6, 2.6, -17, 0); c.quadraticCurveTo(-2.6, -2.6, 0, -17); c.fill();
  }
  return {
    noel: {
      nut: ["Thả sao", "Release stars"],
      garland: garland, orn: globe, scene: observatory,
      fall: { draw: node, size: [9, 16], spin: 1 }, colors: ["#5b9be6", "#f0b840", "#8db9ee", "#f3cd73"],
      card: ["#0b2450", "#c9dbf4"], nutMau: ["#ffd86b", "#0b2450"],
      vi: { h: "Giáng sinh an lành", p: "Chúc bạn một mùa lễ ấm áp và một năm mới có thêm nhiều phát hiện hay." },
      en: { h: "Merry Christmas", p: "Wishing you a warm holiday and a new year full of good discoveries." }
    }
  };
};
