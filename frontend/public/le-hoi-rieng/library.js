/*
 * Bộ hình ngày lễ của Thư viện: giá sách, đèn đọc và chú mèo ngủ. Dùng cùng le-hoi.js.
 * Portal không có chân trang trống, nên giá sách đứng trên mép ô nhập ở màn hình bắt đầu trò chuyện
 * (tự mất khi đã có tin nhắn) và trên các thẻ ở trang chào. Bấm vào mèo để mở thiệp.
 */
window.LE_HOI_RIENG = function (L) {
  var f = L.f;
  // Góc phải là nút Gửi; góc trái là chân thanh bên, luôn trống. Chỉ dùng khi mèo khuất.
  var tag = typeof document === "undefined" ? null : document.querySelector("script[src*='/le-hoi.js']");
  if (tag) tag.dataset.corner = "left";

  function rect(x, y, w, h, c, r) { return "<rect x='" + f(x) + "' y='" + f(y) + "' width='" + f(w) + "' height='" + f(h) + "' rx='" + (r === undefined ? 1.5 : r) + "' fill='" + c + "'/>"; }
  function line(d, c, w) { return "<path d='" + d + "' fill='none' stroke='" + c + "' stroke-width='" + w + "' stroke-linecap='round' stroke-linejoin='round'/>"; }
  function at(x, y, k, s) { return "<g transform='translate(" + f(x) + " " + f(y) + ") scale(" + Math.round(k * 1000) / 1000 + ")'>" + s + "</g>"; }

  // Một cuốn đứng, gốc ở góc dưới bên trái.
  function spine(x, b, w, h, c, i, nghieng) {
    var s = rect(x, b - h, w, h, c) + rect(x, b - h, w * 0.22, h, "rgba(255,255,255,.16)");
    s += rect(x, b - h + 7, w, 1.6, "#f3dca4", 0) + rect(x, b - 11, w, 1.6, "#f3dca4", 0);
    if (i % 3 === 0 && h > 40) s += rect(x + w * 0.28, b - h * 0.62, w * 0.44, h * 0.24, "#f7ecd2", 1);
    if (i % 3 === 1) s += rect(x, b - h + 11, w, 1.2, "#f3dca4", 0);
    return nghieng ? "<g transform='rotate(" + nghieng + " " + f(x + w) + " " + f(b) + ")'>" + s + "</g>" : s;
  }
  // Một cuốn nằm, gốc ở giữa mép dưới.
  function lying(x, b, w, h, c) {
    return rect(x - w / 2, b - h, w, h, c, 2) + rect(x - w / 2 + 3, b - h + 2.2, w - 3, h - 4.4, "#f7ecd2", 1) + rect(x - w / 2, b - h, w * 0.86, h, c, 2) + rect(x - w / 2 + 9, b - h, 2, h, "#f3dca4", 0) + rect(x + w * 0.24, b - h, 2, h, "#f3dca4", 0);
  }

  // Các vật bày, gốc (0,0) ở giữa mép dưới, cao khoảng 90.
  function tree() { // cây thông xếp bằng gáy sách
    var G = ["#2c7a58", "#1f6347", "#3b9069"], s = "", i, h, deco = "";
    for (i = -5; i <= 5; i++) {
      h = 88 - Math.abs(i) * 13.5;
      s += spine(i * 11.6 - 5.4, 0, 10.8, h, G[(i + 6) % 3], i === 0 ? 1 : 2) + "<path d='M" + f(i * 11.6 - 6) + " " + f(-h + 1.500) + "q0-4 6-4t6 4q-1.500 3.400-3.600 1.200-2.400 3.400-4.600 0-2.600 1.800-3.800-1.200z' fill='#f6fbff'/>";
    }
    [[0, -58], [-23, -40], [23, -36], [-12, -24], [12, -46], [35, -20], [-35, -18], [0, -30], [-46, -8], [24, -14], [46, -8]].forEach(function (p, k) {
      deco += "<circle class='w' style='--p:-" + k * 470 + "ms' cx='" + p[0] + "' cy='" + p[1] + "' r='3.300' fill='" + ["#ffd66b", "#e8514a", "#fff0c4"][k % 3] + "'/>";
    });
    return s + deco + "<g class='w'>" + L.star(0, -99, 11, "#ffcc4d") + "</g>";
  }
  function vase(c, body) { return body + "<path d='M-9-34h18q-3 6 3 13 6 10-2 21H-10q-8-11-2-21 6-7 3-13z' fill='" + c + "'/><path d='M-9-34h18' stroke='#f3dca4' stroke-width='2.500' stroke-linecap='round'/>" + "<path d='M-13-14q13 5 26 0' fill='none' stroke='#f3dca4' stroke-width='1.500' opacity='.8'/>"; }
  function dao() { // cành đào ngày Tết
    var s = line("M0-32Q-4-56-24-72M-9-58Q-24-58-36-50M0-34Q8-58 30-78M13-62Q26-60 38-52M3-44Q2-72 6-92", "#6b4432", 3);
    [[-24, -73], [-36, -50], [-20, -58], [30, -79], [38, -52], [20, -67], [6, -93], [3, -68], [-13, -65], [26, -58], [-30, -64], [14, -80]].forEach(function (p, k) { s += L.bloom(p[0], p[1], 7.500, k % 3 ? "#f58fa9" : "#fbb6c6", "#ffe08a", 5, k * 31, 0.42); });
    return vase("#b3262e", s);
  }
  function tulip() {
    var s = line("M0-32V-74M-3-32Q-8-56-20-66M3-32Q8-56 20-66M-2-32Q-10-46-30-48M2-32Q10-46 30-48", "#4d8a57", 2.6);
    [[0, -74, 0, "#ef6f8e"], [-20, -66, -18, "#f7b7c5"], [20, -66, 18, "#d9466d"], [-30, -48, -42, "#ef6f8e"], [30, -48, 42, "#f7b7c5"]].forEach(function (p) { s += "<path transform='translate(" + p[0] + " " + p[1] + ") rotate(" + p[2] + ")' d='M-7.500-15l4 4.500L0-17l3.500 6.500 4-4.500Q10 3 0 4-10 3-7.500-15z' fill='" + p[3] + "'/>"; });
    return vase("#3f6fb5", s);
  }
  function co() { return "<g transform='translate(-22 0)'>" + rect(-13, -5, 26, 5, "#8a5a3c", 2) + rect(-1.5, -92, 3, 88, "#c89234", 1) + "<circle cy='-93' r='3.200' fill='#f3c550'/>" + L.flag(1.5, -88, 54) + "</g>"; }
  function sao() { return rect(-13, -5, 26, 5, "#8a5a3c", 2) + line("M0-4V-94H-22", "#8a5a3c", 3) + line("M-22-94v10", "#c89234", 1.5) + "<g class='w'>" + L.starLantern(-22, -60, 24) + "</g>" + line("M-22-35v13M-26-35l-2 11M-18-35l2 11", "#f2a93c", 1.8); }
  function hoa() {
    var s = line("M0-32V-62M-3-32Q-8-50-18-58M3-32Q8-50 18-58", "#4d8a57", 2.4);
    [[0, -70, 12, "#ffcf3f", "#e29a1e"], [-19, -60, 11, "#fff", "#f2b632"], [19, -60, 11, "#ff9f5a", "#c9622a"], [-10, -80, 9, "#ff9f5a", "#c9622a"], [11, -82, 9, "#fff", "#f2b632"], [-28, -44, 8, "#ffcf3f", "#e29a1e"], [28, -44, 8, "#fff", "#f2b632"]].forEach(function (p, k) { s += L.bloom(p[0], p[1], p[2], p[3], p[4], 12, k * 17, 0.2); });
    return vase("#2563a8", s);
  }

  function lamp(bat) { // đèn đọc sách chao xanh
    var g = "<ellipse class='w' cx='-4' cy='-34' rx='56' ry='44' fill='url(#qs)'/>";
    return (bat === false ? "" : g) + rect(-16, -5, 32, 5, "#b98a34", 2.5) + rect(-2, -56, 4, 52, "#c99b45", 1) + "<circle cy='-62' r='3' fill='#e3bd6a'/><path d='M-32-44q2-17 16-17h32q14 0 16 17z' fill='#23805c'/><path d='M-26-48q3-9 11-9h12' fill='none' stroke='#7cc9a4' stroke-width='2.400' stroke-linecap='round'/><path d='M-29-44h58l-4 4h-50z' fill='#fff0b8'/>" + line("M14-41v12", "#c99b45", 1.4) + "<circle cx='14' cy='-28' r='2' fill='#e3bd6a'/>";
  }
  var QS = "<defs><radialGradient id='qs'><stop offset='0' stop-color='#ffd98a' stop-opacity='.5'/><stop offset='1' stop-color='#ffd98a' stop-opacity='0'/></radialGradient></defs>";

  // Mèo ngủ, gốc ở giữa mép dưới, rộng 112, cao 56 (chưa kể mũ).
  function cat(mu) {
    var A = "#ee9b4c", B = "#d97a2f", C = "#fde6c8";
    var s = "<path class='duoi' d='M44-9q17-1 15 12-2 12-17 10' fill='none' stroke='" + B + "' stroke-width='9' stroke-linecap='round'/>";
    s += "<g class='tho'><path d='M-40 0q-6-34 24-44 30-9 52 8 20 16 17 36z' fill='" + A + "'/>" + line("M2-46q5 7 3 14M18-43q6 7 4 14M33-35q6 6 5 13", B, 4.5) + "<path d='M20 0q-6-24 14-25 17 0 19 25z' fill='" + B + "' opacity='.35'/></g>";
    s += "<path d='M-34 0q-2-9 9-9h20q8 0 8 9z' fill='" + C + "'/>";
    s += "<path d='M-56-30l-3-17 15 7zM-22-34l8-15 5 17z' fill='" + A + "'/><path d='M-54-33l-1.500-9 8 4.500zM-19-36l4-8 2.500 9z' fill='#f7b9a0'/>";
    s += "<path d='M-60-21q0-19 24-20 25 0 25 19 0 18-25 19-24-1-24-18z' fill='" + A + "'/><path d='M-49-12q3-9 13-9t13 9q-4 9-13 9t-13-9z' fill='" + C + "'/>";
    s += line("M-52-20q4 4.500 9 0M-29-20q4 4.500 9 0", "#5b3218", 2.2) + "<path d='M-38.500-17h5l-2.500 3z' fill='#d9607a'/>" + line("M-36-14q-3 4-6 1.500M-36-14q3 4 6 1.500", "#5b3218", 1.4) + line("M-55-13l-9-2M-55-10l-9 2M-17-13l9-2M-17-10l9 2", "#fff3e0", 1.1);
    if (mu) s += "<g transform='rotate(-12 -36 -40)'><path d='M-52-39q3-23 22-25 15-1 22 11-9-3-13 3l-2 11z' fill='#d22f37'/><path d='M-55-41q18-6 34 0 3 1 2 4t-4 2q-14-4-30 0-3 1-4-2t2-4z' fill='#fbfdff'/><circle cx='-8' cy='-51' r='5.500' fill='#fbfdff'/></g>";
    return s + "<g fill='none' stroke='#9db7dc' stroke-width='2.200' stroke-linecap='round' stroke-linejoin='round'><path class='zz' d='M-70-46h7l-7 8h7'/><path class='zz z2' d='M-80-62h9l-9 10h9'/></g>";
  }

  // Giá sách. o: { vat, sach (màu gáy), van (có ván kệ) }. Vẽ từ mép dưới lên nên không bị co theo chiều cao khung.
  function shelf(o) {
    return function (g) {
      var W = g.w, H = g.h, b = H - (o.van ? 7 : 0), t = o.chat && thap(), k = t ? 0.37 : innerWidth < 768 ? 0.74 : 1, s = QS, C = o.sach;
      function row(x, n, seed) { // một cụm sách đứng, cuốn cuối ngả vào
        var r = L.rng(seed), t = "", q = x;
        for (var i = 0; i < n; i++) { var w = (9 + r() * 7) * k, h = (40 + r() * 26) * k; t += spine(q, b, w, h, C[(i + seed) % C.length], i + seed, i === n - 1 ? -9 : 0); q += w + (i === n - 2 ? 11 * k : 0.6); }
        return t;
      }
      if (o.van) {
        s += W < 520 ? row(W * 0.02, t ? 8 : 4, 5) + at(W * 0.40, b, k * (t ? 1 : 0.92), o.vat()) + (t ? at(W * 0.6, b, k, lamp()) : "")
          : row(W * 0.035, 7, 11) + at(W * 0.235, b, k, o.vat()) + row(W * 0.335, 5, 23) + at(W * 0.475, b, k, lamp()) + row(W * 0.545, 8, 37) + (W > 860 ? row(W * 0.9, 6, 41) : "");
        s += rect(0, b, W, 7, "#a56b43", 1) + rect(0, b, W, 2.4, "#c98d5f", 1);
      } else s += o.den ? at(W / 2, b, 0.8, lamp(false)) : at(62, b, 0.86, o.vat()) + row(132, 4, 5);
      return "<svg viewBox='0 0 " + W + " " + H + "'>" + s + "</svg>";
    };
  }
  // Mèo nằm trên ba cuốn sách. Khung bấm luôn nhỏ; còn chỗ thì vẽ to hơn khung.
  function nap(o, chat, to) {
    return function () {
      var C = o.sach, t = chat && thap() ? (innerWidth < 768 ? 0.78 : 0.55) : to;
      return "<svg viewBox='" + [-72 / t, -84 / t, 144 / t, 84 / t].map(f).join(" ") + "'>" + lying(0, 0, 122, 11, C[0]) + lying(3, -11, 110, 10, C[2]) + lying(-2, -21, 116, 10, C[1]) + "<g transform='translate(6 -31)'>" + cat(o.mu) + "</g></svg>";
    };
  }

  // Thiệp: phòng đọc về đêm, ngoài cửa sổ đổi theo dịp.
  function room(o) {
    return function () {
      var s = QS + "<defs><linearGradient id='dem' x1='0' y1='0' x2='0' y2='1'><stop offset='0' stop-color='" + o.troi[0] + "'/><stop offset='1' stop-color='" + o.troi[1] + "'/></linearGradient><clipPath id='cs'><path d='M124 214V96q0-62 66-62t66 62v118z'/></clipPath><radialGradient id='am'><stop offset='0' stop-color='#ffce7a' stop-opacity='.5'/><stop offset='1' stop-color='#ffce7a' stop-opacity='0'/></radialGradient></defs>", r = L.rng(91), i, j;
      s += rect(0, 0, 380, 360, "#24395f", 0);
      s += "<g clip-path='url(#cs)'>" + rect(120, 30, 140, 190, "url(#dem)", 0) + "<g transform='translate(120 30) scale(.37)'>" + L.stars(46, 380) + "</g>" + (typeof o.ngoai === "function" ? o.ngoai() : o.ngoai) + "</g>";
      s += line("M124 214V96q0-62 66-62t66 62v118zM190 34v180M124 98h132M124 156h132", "#8a5a3c", 6) + rect(114, 212, 152, 9, "#a56b43", 2);
      function gia(x) { // giá sách cao hai bên
        s += rect(x, 0, 104, 300, "#5d3a27", 0);
        for (i = 0; i < 5; i++) {
          var y = 58 + i * 60, q = x + 7; s += rect(x + 6, y - 52, 92, 52, "#3b2419", 0);
          for (j = 0; q < x + 86; j++) { var w = 7 + r() * 6, h = 30 + r() * 17; s += spine(q, y, w, h, o.sach[Math.floor(r() * o.sach.length)], j); q += w + 0.6; }
          s += rect(x, y, 104, 7, "#a56b43", 0);
        }
      }
      gia(0); gia(276);
      s += line("M78 296L104 8M100 300L126 12", "#d19a63", 5); for (i = 0; i < 8; i++) s += line("M" + f(81 + i * 3) + " " + f(268 - i * 34) + "l22 3", "#d19a63", 4);
      s += "<ellipse cx='196' cy='250' rx='190' ry='96' fill='url(#am)'/>";
      s += rect(0, 292, 380, 68, "#8a5a3c", 0) + rect(0, 292, 380, 9, "#b77f58", 0);
      s += at(168, 296, 1.12, o.vat()) + at(54, 296, 1.06, lamp());
      s += lying(296, 296, 134, 12, o.sach[0]) + lying(299, 284, 122, 11, o.sach[2]) + lying(294, 273, 128, 11, o.sach[1]) + at(302, 262, 1.12, cat(o.mu));
      s += "<path d='M112 338q26-13 52-3 26-10 52 3v-15q-26-11-52-1-26-10-52 1z' fill='#fdf6e4'/><path d='M112 338q26-13 52-3 26-10 52 3l2 5q-28-11-54-2-26-9-54 2z' fill='#c4463f'/>" + line("M164 322v13M122 327q16-6 34-1M122 332q16-6 34-1M172 326q18-5 34 1M172 331q18-5 34 1", "#b9ab8f", 1.3);
      return L.pic(o.ta, s);
    };
  }
  function tuyet() { var r = L.rng(37), s = "", i; for (i = 0; i < 34; i++) s += "<circle class='roi' style='animation-delay:-" + f(r() * 9) + "s' cx='" + f(124 + r() * 132) + "' cy='" + f(30 + r() * 180) + "' r='" + f(1 + r() * 1.7) + "' fill='#fff' opacity='.9'/>"; return "<path d='M120 196q36-16 70-6t70-7v40H120z' fill='#dfeaf6'/>" + s; }
  function trang(R) { return "<circle cx='212' cy='84' r='" + R * 1.7 + "' fill='url(#am)'/><circle cx='212' cy='84' r='" + R + "' fill='#ffeeb4'/>"; }
  var NHA = "<path d='M120 220v-34h16v-14h18v20h14v-30h20v24h16v-14h18v18h18v-12h20v42z' fill='#1a2c4d'/><g fill='#ffd27a'><path d='M126 194h4v5h-4zM142 180h4v5h-4zM174 170h4v5h-4zM180 182h4v5h-4zM212 180h4v5h-4zM244 188h4v5h-4z'/></g>";

  // Chỗ bày.
  var CHAT = "div.flex-shrink-0[class*='min-h-[120px]'] div.shrink-0.bg-background", CHAO = "div[class*='max-w-3xl'][class*='my-auto']", THE = "div[class*='md:grid-cols-2'][class*='mb-10']";
  // Giữa các câu gợi ý và ô nhập luôn có một dải trống cao 48px: màn hình thấp thì thu hình vào đúng dải đó.
  function thap() { return innerHeight < (innerWidth < 768 ? 790 : 620); }
  function bay(o) {
    if (typeof innerWidth === "undefined") return []; // nạp ngoài trình duyệt (kiểm thử)
    var rong = innerWidth >= 768;
    function ke(vao, ay, by, dy, van) { return { kieu: "gan", vao: vao, theo: 1, w: 1000, h: 100, ax: 0, bx: 0, ay: ay, by: by, dy: dy, svg: shelf({ vat: o.vat, sach: o.sach, van: van, chat: vao === CHAT }) }; }
    function meo(vao, ax, ay, dy) { var w = rong ? (vao === CHAT ? 138 : 118) : 77; return { kieu: "gan", vao: vao, w: w, wNho: w, h: w * 0.583, ax: ax, ay: ay, bx: 0.5, by: 1, dy: dy, mo: true, svg: nap(o, vao === CHAT, rong ? 1 : 1.34) }; }
    // Trang chào trên máy tính: hai hình nhỏ ở hai bên, khung không trùm lên tên và dòng giới thiệu ở giữa.
    function ben(ax, w, h, den) { return { kieu: "gan", vao: THE, w: w, wNho: w, h: h, ax: ax, ay: 0, bx: 0.5, by: 1, dy: den ? 0 : -1, svg: shelf({ vat: o.vat, sach: o.sach, den: den }) }; }
    var l = [ke(CHAT, 0, 1, 0, true), meo(CHAT, rong ? 0.8 : 0.79, 0, -6)];
    if (innerHeight < (rong ? 640 : 600)) return l; // trang chào phải cuộn: không bày để khỏi trôi lên thanh đầu trang
    return l.concat(rong ? [ben(0.165, 196, 70, false), ben(0.742, 56, 50, true), meo(THE, 0.885, 0, 1)] : [ke(CHAO, 1, 0, 36, true), meo(CHAO, 0.79, 1, 24 + Math.round(innerWidth * 0.1))]);
  }

  // Logo lớn ở trang chào và trang đăng nhập cũng đội mũ như logo trên thanh đầu trang (khóa "logo").
  var LOGO = CHAO + " .mb-8 img, img[width='64'][height='64']";
  function doi(id) { return L.mu ? [{ kieu: "gan", vao: LOGO, theo: 0.62, w: 64, h: 52, ax: 0.36, ay: 0.02, bx: 0.5, by: 0.62, svg: function () { return L.mu(id); } }] : []; }
  // Áo đỏ gạch như bìa vải của sách cũ. Màu báo lỗi và nút xóa đổi sang cam nâu để không lẫn với nút chính.
  var DO = ":root{--brand:#9c3226!important;--primary:6 61% 38%!important;--destructive:29 100% 27%}.dark{--brand:#8f2f25!important;--primary:10 53% 48%!important}" +
    ".bg-red-600,.bg-red-700{background-color:#8a4300!important}:root:not(.dark) .text-red-500,:root:not(.dark) .text-red-600{color:#8a4300!important}.dark .text-red-400,.dark .text-red-500{color:#f0a45d!important}";
  function dip(o, vi, en, id) {
    return { trang: id === "noel" ? DO : "", tuyet: id === "noel" ? { o: "dau", hat: 23, h: 10, hNho: 10 } : null, garland: false, fall: "none", lop: bay(o).concat(doi(id)), orn: false, scene: room(o), card: o.the, nutMau: ["#ffd66b", "#22324f"], vi: vi, en: en };
  }
  var X = ["#2f66b3", "#c4463f", "#e0a63c", "#6b4a86", "#2f8a7d", "#d9793f"];
  return {
    chung: {
      logo: { vao: "header img", by: 0.5 },
      orn: function () { return L.orna("<path d='M9 13h25q4 0 4 4v31q0 4-4 4H9z' fill='#c4463f'/><path d='M9 13h5v39H9z' fill='#97302c'/><path d='M12 47h26v1q0 4-4 4H12z' fill='#fdf6e4'/>" + L.star(25, 29, 8, "#ffd66b") + "<path d='M29 13h5v17l-2.500-3-2.500 3z' fill='#2f8a5f'/>"); },
      css: ".duoi{transform-box:fill-box;transform-origin:10% 20%;animation:duoi 6s ease-in-out infinite}@keyframes duoi{0%,62%,100%{transform:rotate(0)}72%{transform:rotate(-13deg)}84%{transform:rotate(7deg)}}" +
        ".tho{transform-box:fill-box;transform-origin:50% 100%;animation:tho 4.2s ease-in-out infinite}@keyframes tho{50%{transform:scaleY(1.035)}}" +
        ".zz{transform-box:fill-box;opacity:0;animation:zz 4.2s ease-in-out infinite}.z2{animation-delay:.9s}@keyframes zz{0%{opacity:0;transform:translate(6px,8px) scale(.7)}35%,60%{opacity:.95}100%{opacity:0;transform:translate(-4px,-8px)}}" +
        ".roi{animation:roi 9s linear infinite}@keyframes roi{from{transform:translateY(-90px)}to{transform:translateY(110px)}}"
    },
    noel: dip({ vat: tree, sach: X, mu: true, the: ["#6b211b", "#f7ddd0"], troi: ["#0c1c3d", "#40629c"], ngoai: function () { return NHA + tuyet(); }, ta: "Phòng đọc thư viện đêm Giáng sinh, mèo ngủ trên chồng sách" },
      { h: "Giáng sinh ở phòng đọc", p: "Chúc bạn một mùa lễ ấm áp, có sách hay và một góc ngồi thật yên." }, { h: "Christmas in the reading room", p: "Wishing you a warm holiday, a good book and a quiet corner." }, "noel"),
    tet: dip({ vat: dao, sach: ["#b3262e", "#e0a63c", "#d9793f", "#8f1f2b", "#2f8a5f"], the: ["#6e1a22", "#f6dcc4"], troi: ["#1a1440", "#7a3560"], ngoai: NHA + L.burst(160, 84, 24, "#ffd66b") + L.burst(222, 72, 20, "#ff9aa8") + L.burst(206, 124, 14, "#ffe9b8"), ta: "Phòng đọc thư viện đêm giao thừa, cành đào bên cửa sổ" },
      { h: "Đầu xuân mở sách", p: "Chúc bạn năm mới bình an, đọc được nhiều điều hay và học thêm nhiều điều mới." }, { h: "Happy Lunar New Year", p: "Wishing you a peaceful year full of good reading." }, "tet"),
    "8-3": dip({ vat: tulip, sach: ["#d9466d", "#f0a3b5", "#6b4a86", "#e0a63c", "#4f86c6"], the: ["#5b2a49", "#f5dbe4"], troi: ["#3a3f7c", "#eba7a5"], ngoai: NHA, ta: "Phòng đọc thư viện, bình hoa tulip trên bàn" },
      { h: "Mừng ngày 8/3", p: "Chúc các cô, các chị và các bạn nữ một ngày vui, có hoa và có thời gian cho riêng mình." }, { h: "Happy Women's Day", p: "Wishing you flowers, joy and time for yourself." }, "8-3"),
    "2-9": dip({ vat: co, sach: ["#c9303a", "#e0a63c", "#8f1f2b", "#d9793f", "#2f66b3"], the: ["#7a1a20", "#fbe0b8"], troi: ["#16244d", "#b4574e"], ngoai: NHA + L.burst(166, 82, 22, "#ffdd3c") + L.burst(222, 100, 17, "#ff8f7a"), ta: "Phòng đọc thư viện ngày Quốc khánh, lá cờ đỏ sao vàng trên bàn" },
      { h: "Mừng Quốc khánh 2/9", p: "Chúc bạn ngày lễ vui vẻ và một năm học mới nhiều hứng khởi." }, { h: "Happy National Day", p: "Wishing you a joyful holiday and a great new school year." }, "2-9"),
    "trung-thu": dip({ vat: sao, sach: ["#e0a63c", "#6b4a86", "#d9793f", "#2f66b3", "#c4463f"], the: ["#2b2454", "#e6dcf2"], troi: ["#15123c", "#4b4688"], ngoai: trang(24) + NHA, ta: "Phòng đọc thư viện đêm rằm, đèn ông sao trên bàn" },
      { h: "Trung thu ở phòng đọc", p: "Chúc bạn một đêm rằm đủ đầy, có trăng sáng và có chuyện hay để kể." }, { h: "Happy Mid-Autumn", p: "Wishing you a bright full moon and good stories to share." }, "trung-thu"),
    "20-11": dip({ vat: hoa, sach: ["#2f66b3", "#e0a63c", "#2f8a5f", "#c4463f", "#6b4a86"], the: ["#27406b", "#dfe8f6"], troi: ["#30386f", "#e3a06c"], ngoai: NHA, ta: "Phòng đọc thư viện, bình hoa tặng thầy cô" },
      { h: "Tri ân thầy cô", p: "Cảm ơn các thầy cô đã mở ra những trang sách đầu tiên cho bao thế hệ học trò." }, { h: "Thank you, teachers", p: "Thank you for opening the first pages for every generation of students." }, "20-11")
  };
};
