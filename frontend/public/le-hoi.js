/*
 * Trang trí ngày lễ dùng chung, bản 24/12/2026 lần 12. Một tệp, không phụ thuộc, không gọi mạng ngoài.
 * Sáu dịp: Tết Nguyên đán, 8/3, Quốc khánh 2/9, Trung thu, 20/11, Noel (đến hết 01/01). Tự bật, tự tắt theo giờ Việt Nam.
 * Gắn: <script src="/le-hoi.js" defer></script>. Tuỳ chọn trên thẻ script:
 *   data-events="noel,tet"      chỉ dùng các dịp này (noel, tet, 8-3, 2-9, trung-thu, 20-11)
 *   data-skip="^/exam|^/quiz"   trang không trang trí (regex, cộng thêm danh sách mặc định)
 *   data-only="^/$|^/courses"   chỉ trang trí các trang này
 *   data-header="header.site"   thanh đầu trang để treo dây (mặc định tự tìm)
 *   data-corner="left|right|none"  góc đặt vật treo mở thiệp
 *   data-greeting="..."         lời chúc trên thiệp
 *   data-z="60"                 z-index
 * Bộ hình riêng của từng hệ thống: đặt window.LE_HOI_RIENG (xem HUONG-DAN.md). Không có thì dùng bộ mặc định.
 * Xem thử: thêm ?le=tet vào địa chỉ. Tắt: ?le=0 hoặc nút trên thiệp.
 */
(function () {
  "use strict";
  if (window.__leHoi) return;
  window.__leHoi = true;
  try { if (window.self !== window.top) return; } catch (e) { return; }

  var script = document.currentScript || document.querySelector("script[src*='le-hoi.js'],script[src*='noel.js']");
  var opt = (script && script.dataset) || {};
  // Nhiều hệ thống chung một tên miền (fit.neu.edu.vn/sim, /codelab…): mỗi hệ thống nhớ nút tắt riêng, theo thư mục chứa tệp này.
  var OFF_KEY = "le-hoi-off"; try { OFF_KEY += ":" + new URL(script.src).pathname.replace(/[^/]*$/, ""); } catch (e) {}
  var store = {
    get: function (k) { try { return localStorage.getItem(k); } catch (e) { return null; } },
    set: function (k, v) { try { if (v === null) localStorage.removeItem(k); else localStorage.setItem(k, v); } catch (e) {} }
  };
  var force = (location.search.match(/[?&]le=([\w-]+)/) || [])[1];
  if (force === "0") return;
  function today() { var d = new Date(Date.now() + 7 * 3600e3); return { y: d.getUTCFullYear(), m: d.getUTCMonth() + 1, d: d.getUTCDate() }; } // giờ Việt Nam
  var ev = null, allow = opt.events ? opt.events.split(/[\s,]+/) : null;
  function pick() {
    var d = today();
    for (var i = 0; i < EVENTS.length; i++) { var e = EVENTS[i]; if (force ? e.id === force : (!allow || allow.indexOf(e.id) >= 0) && e.when(d)) return e; }
    return null;
  }

  // Trang cần tập trung thì để yên.
  var SKIP = /(^|\/)(exams?|thi|vao-thi|phong-thi|lam-bai|quiz(zes)?|tests?|practice|luyen-tap|luyen-de|contests?|proctor(ing)?|embed|print|present|player|checkout|thanh-toan)(\/|$)/i;
  var skipMore = rx(opt.skip), only = rx(opt.only);
  function rx(s) { try { return s ? new RegExp(s, "i") : null; } catch (e) { return null; } }
  function allowed() {
    var p = location.pathname;
    if (document.fullscreenElement) return false;
    if (only) return only.test(p) && !(skipMore && skipMore.test(p));
    return !SKIP.test(p) && !(skipMore && skipMore.test(p));
  }

  // Máy yếu hoặc đang tiết kiệm dữ liệu: chỉ giữ hình tĩnh, không vẽ tuyết, không vật bay.
  var yeu = !!(navigator.connection && navigator.connection.saveData) || navigator.deviceMemory <= 2 || navigator.hardwareConcurrency <= 2;
  var lanDau = true; try { lanDau = !sessionStorage.getItem("le-hoi-da-xem"); sessionStorage.setItem("le-hoi-da-xem", "1"); } catch (e) {}
  var reduce = window.matchMedia && matchMedia("(prefers-reduced-motion: reduce)").matches;
  var NS = "http://www.w3.org/2000/svg";
  var host, root, garland, snowCv, orn, card, lastFocus, snow, headerEl, born = 0, lastKey = "";

  function el(tag, attrs, parent, ns) {
    var n = ns ? document.createElementNS(NS, tag) : document.createElement(tag);
    for (var k in attrs) n.setAttribute(k, attrs[k]);
    if (parent) parent.appendChild(n);
    return n;
  }
  // Số giả ngẫu nhiên cố định, để dây thông không đổi hình mỗi lần vẽ lại.
  function rng(seed) { return function () { seed = (seed * 16807) % 2147483647; return seed / 2147483647; }; }

  var CSS = [
    ":host{all:initial}",
    "*{box-sizing:border-box}",
    ".g{position:fixed;left:0;top:0;pointer-events:none;overflow:visible}",
    ".b{opacity:.25}",
    ".on .b{animation:lit .5s ease-out forwards,breathe 5s ease-in-out infinite;animation-delay:var(--d),calc(var(--d) + .6s + var(--p))}",
    ".n{filter:drop-shadow(0 2px 2px rgba(8,32,24,.28))}",
    "@keyframes lit{0%{opacity:.25}60%{opacity:1}100%{opacity:.95}}",
    "@keyframes breathe{0%,100%{opacity:.95}50%{opacity:.55}}",
    ".s{position:fixed;inset:0;width:100%;height:100%;pointer-events:none;-webkit-mask-image:linear-gradient(#000 0,#000 40%,transparent 88%);mask-image:linear-gradient(#000 0,#000 40%,transparent 88%)}",
    ".s.len{-webkit-mask-image:linear-gradient(transparent 20%,#000 70%);mask-image:linear-gradient(transparent 20%,#000 70%)}",
    ".l{position:fixed;left:0;top:0;padding:0;border:0;background:none;pointer-events:none;opacity:0;transition:opacity 1s}.l.on{opacity:1}.l.tan,.l.che,.g.che{opacity:0!important;pointer-events:none!important;transition:opacity .25s}.yen,.yen *{animation-play-state:paused!important}.l-bay{opacity:1}.l svg{display:block;width:100%;height:100%;overflow:visible}",
    "button.l{pointer-events:auto;cursor:pointer;-webkit-tap-highlight-color:transparent}button.l:focus-visible{outline:3px solid #f4c868;outline-offset:2px;border-radius:6px}",
    ".o{position:fixed;bottom:14px;width:46px;height:58px;padding:0;border:0;background:none;cursor:pointer;transform-origin:50% 0;-webkit-tap-highlight-color:transparent}",
    ".o{transition:transform .45s cubic-bezier(.3,.9,.3,1)}.o.left.nep{transform:translateX(-68%)}.o.right.nep{transform:translateX(68%)}@media(max-width:640px){.o.left.nep{transform:translateX(-86%)}.o.right.nep{transform:translateX(86%)}}.o.nep:hover,.o.nep:focus-visible{transform:none;animation:none}",
    ".o.left{left:14px}.o.right{right:14px}",
    ".o svg{display:block;width:100%;height:100%;overflow:visible;filter:drop-shadow(0 4px 6px rgba(60,8,12,.35))}",
    ".o:hover{animation:swing 1.4s ease-in-out}",
    "@keyframes swing{0%,100%{transform:rotate(0)}20%{transform:rotate(9deg)}45%{transform:rotate(-7deg)}70%{transform:rotate(4deg)}85%{transform:rotate(-2deg)}}",
    ".o:focus-visible,.c button:focus-visible{outline:3px solid #f4c868;outline-offset:3px;border-radius:8px}",
    ".v{position:fixed;inset:0;display:grid;place-items:center;padding:16px;background:rgba(6,18,28,.62);animation:fade .25s ease-out}",
    "@keyframes fade{from{opacity:0}}",
    ".c{position:relative;width:min(380px,100%);max-height:calc(100vh - 32px);max-height:calc(100dvh - 32px);overflow:hidden auto;border-radius:6px;background:var(--bg);color:#fdf6e6;box-shadow:0 24px 70px rgba(0,0,0,.5);animation:rise .45s cubic-bezier(.2,.8,.2,1)}",
    "@keyframes rise{from{opacity:0;transform:translateY(18px) rotate(-1.2deg)}}",
    ".c svg{display:block;width:100%;height:auto;max-height:max(190px,calc(100vh - 262px))}",
    ".c canvas{position:absolute;left:0;top:0;width:100%;pointer-events:none}",
    ".t{padding:18px 24px 22px;background:var(--bg)}",
    ".t h2{margin:0 0 6px;font:700 25px/1.3 var(--fh);color:#fdf6e6}",
    ".t p{margin:0 0 18px;font:400 15px/1.6 var(--fb);color:var(--tx);text-wrap:balance}",
    ".r{display:flex;flex-wrap:wrap;gap:10px}",
    ".r button{appearance:none;min-height:42px;padding:0 16px;border-radius:4px;border:1px solid var(--b,#f4c868);font:600 14px/1.2 var(--fb);cursor:pointer}",
    ".r .p{background:var(--b,#f4c868);color:var(--bt,#16303f)}.r .p:hover{filter:brightness(1.08)}",
    ".r .q{background:transparent;color:#f3e3bd;border-color:rgba(255,240,210,.42)}.r .q:hover{border-color:#f4c868}",
    ".x{position:absolute;right:8px;top:8px;width:40px;height:40px;border:0;border-radius:50%;background:rgba(6,18,28,.45);color:#fdf6e6;font:400 22px/1 system-ui,sans-serif;cursor:pointer}",
    ".w{animation:glow 4s ease-in-out infinite;animation-delay:var(--p)}",
    "@keyframes glow{0%,100%{opacity:1}50%{opacity:.62}}",
    "@media (max-width:640px){.o{width:38px;height:48px;bottom:10px}.o.left{left:10px}.o.right{right:10px}}",
    "@media (prefers-reduced-motion:reduce){.on .b{animation:none;opacity:.95}.w,.v,.c,.o:hover,.l *{animation:none!important}}",
    "@media print{.g,.s,.o,.v,.l{display:none}}"
  ].join("\n");

  /* ---------- Hình vẽ dùng chung ---------- */
  function star(x, y, R, fill, rot) {
    var p = []; for (var i = 0; i < 10; i++) { var a = -Math.PI / 2 + i * Math.PI / 5 + (rot || 0), r = i % 2 ? R * 0.382 : R; p.push(f(x + Math.cos(a) * r) + "," + f(y + Math.sin(a) * r)); }
    return "<polygon points='" + p.join(" ") + "' fill='" + fill + "'/>";
  }
  function bloom(x, y, r, c, c2, n, rot, wide) {
    var s = "<g transform='translate(" + f(x) + " " + f(y) + ") rotate(" + f(rot || 0) + ")'>";
    for (var i = 0; i < n; i++) s += "<ellipse cy='" + f(-r * 0.56) + "' rx='" + f(r * (wide || 0.38)) + "' ry='" + f(r * 0.5) + "' transform='rotate(" + f(i * 360 / n) + ")' fill='" + c + "'/>";
    return s + "<circle r='" + f(r * 0.25) + "' fill='" + c2 + "'/></g>";
  }
  function rose(x, y, r, a, b, c) {
    return "<g transform='translate(" + f(x) + " " + f(y) + ")'><circle r='" + f(r) + "' fill='" + a + "'/><path d='M" + f(-r) + " 0a" + f(r) + " " + f(r) + " 0 0 0 " + f(2 * r) + " 0q" + f(-r * 0.4) + " " + f(r * 0.6) + " " + f(-r) + " " + f(r * 0.5) + "t" + f(-r) + " " + f(-r * 0.5) + "z' fill='" + b + "'/><circle cy='" + f(-r * 0.12) + "' r='" + f(r * 0.56) + "' fill='" + b + "'/><path d='M" + f(-r * 0.4) + " " + f(-r * 0.12) + "a" + f(r * 0.4) + " " + f(r * 0.4) + " 0 1 1 " + f(r * 0.5) + " " + f(r * 0.38) + "a" + f(r * 0.22) + " " + f(r * 0.22) + " 0 0 1 " + f(-r * 0.12) + " " + f(-r * 0.42) + "' fill='none' stroke='" + c + "' stroke-width='" + f(Math.max(0.7, r * 0.16)) + "' stroke-linecap='round'/></g>";
  }
  function lantern(x, y, r, c, d) {
    return "<path d='M" + f(x) + " " + f(y - r * 1.5) + "v" + f(r * 0.6) + "M" + f(x) + " " + f(y + r) + "v" + f(r * 0.9) + "' stroke='#c89234' stroke-width='" + f(r * 0.16) + "'/><ellipse cx='" + f(x) + "' cy='" + f(y) + "' rx='" + f(r) + "' ry='" + f(r * 0.86) + "' fill='" + c + "'/><path d='M" + f(x) + " " + f(y - r * 0.84) + "c" + f(-r * 0.8) + " " + f(r * 0.4) + " " + f(-r * 0.8) + " " + f(r * 1.28) + " 0 " + f(r * 1.68) + "c" + f(r * 0.8) + " " + f(-r * 0.4) + " " + f(r * 0.8) + " " + f(-r * 1.28) + " 0 " + f(-r * 1.68) + "' fill='none' stroke='" + d + "' stroke-width='" + f(r * 0.13) + "'/><path d='M" + f(x - r * 0.42) + " " + f(y - r * 0.9) + "h" + f(r * 0.84) + "M" + f(x - r * 0.42) + " " + f(y + r * 0.9) + "h" + f(r * 0.84) + "' stroke='#e6b450' stroke-width='" + f(r * 0.24) + "' stroke-linecap='round'/>";
  }
  function starLantern(x, y, R) { // đèn ông sao
    return "<circle cx='" + f(x) + "' cy='" + f(y) + "' r='" + f(R * 1.04) + "' fill='none' stroke='#f2c14e' stroke-width='" + f(R * 0.1) + "'/>" + star(x, y, R, "#d8232f") + star(x, y, R * 0.62, "#ffcf4a") + "<circle cx='" + f(x) + "' cy='" + f(y) + "' r='" + f(R * 0.17) + "' fill='#d8232f'/>";
  }
  function flag(x, y, w, a) { // cờ đỏ sao vàng, tỉ lệ 2:3
    return "<g transform='translate(" + f(x) + " " + f(y) + ") rotate(" + f(a || 0) + ")'><path d='M0 0h" + f(w) + "v" + f(w * 2 / 3) + "h" + f(-w) + "z' fill='#da251d'/>" + star(w / 2, w / 3, w * 0.2, "#ffff00") + "</g>";
  }
  function win(x, y, w, h, c, k) { return "<path class='w' style='--p:-" + ((k || 0) * 613) % 4000 + "ms' d='M" + x + " " + y + "h" + w + "v" + h + "h-" + w + "z' fill='" + (c || "#ffd27a") + "'/>"; }
  function sky(a, b, c, extra) { return "<defs><linearGradient id='sk' x1='0' y1='0' x2='0' y2='1'><stop offset='0' stop-color='" + a + "'/><stop offset='.62' stop-color='" + b + "'/><stop offset='1' stop-color='" + c + "'/></linearGradient>" + (extra || "") + "</defs><path d='M0 0h380v360H0z' fill='url(#sk)'/>"; }
  function stars(n, h) { var r = rng(77), s = "<g fill='#fff4d6'>"; for (var i = 0; i < n; i++) s += "<circle cx='" + f(r() * 380) + "' cy='" + f(r() * h) + "' r='" + f(0.5 + r() * 0.9) + "' opacity='" + f(0.3 + r() * 0.6) + "'/>"; return s + "</g>"; }
  function burst(x, y, R, c) { var s = ""; for (var i = 0; i < 18; i++) { var a = i * Math.PI / 9, k = i % 2 ? 0.72 : 1; s += "M" + f(x + Math.cos(a) * R * 0.3) + " " + f(y + Math.sin(a) * R * 0.3) + "L" + f(x + Math.cos(a) * R * k) + " " + f(y + Math.sin(a) * R * k); } return "<path class='w' style='--p:-" + (x * 17) % 4000 + "ms' d='" + s + "' stroke='" + c + "' stroke-width='1.6' stroke-linecap='round'/>"; }
  function pic(label, body) { return "<svg viewBox='0 0 380 360' role='img' aria-label='" + label + "'>" + body + "</svg>"; }

  /* ---------- Cảnh trên thiệp: mỗi dịp lễ một nơi của Hà Nội ---------- */
  function thapRua() {
    var s = sky("#3a0d22", "#a8323a", "#f4a85c", "<radialGradient id='ha'><stop offset='0' stop-color='#ffdf9a' stop-opacity='.8'/><stop offset='1' stop-color='#ffdf9a' stop-opacity='0'/></radialGradient>") + "<circle cx='190' cy='196' r='130' fill='url(#ha)'/>";
    s += "<path d='M0 262h380v98H0z' fill='#7a2431'/><path d='M120 270q70-20 140 0l12 8H108z' fill='#3c5a3a'/>";
    function lvl(x, y, w, h, n) { var t = "<path d='M" + x + " " + y + "h" + w + "v" + h + "h-" + w + "z' fill='#d8c39a'/><path d='M" + (x - 5) + " " + y + "h" + (w + 10) + "l-6-7h-" + (w - 2) + "z' fill='#8d5a3c'/>"; for (var i = 0; i < n; i++) { var g = w / n, a = x + g * i + g * 0.24, b = g * 0.52; t += "<path class='w' style='--p:-" + (i * 700 + y * 13) % 4000 + "ms' d='M" + f(a) + " " + (y + h) + "v-" + f(h * 0.5) + "a" + f(b / 2) + " " + f(b / 2) + " 0 0 1 " + f(b) + " 0v" + f(h * 0.5) + "z' fill='#ffcf70'/>"; } return t; }
    s += lvl(152, 230, 76, 36, 3) + lvl(160, 192, 60, 32, 3) + lvl(170, 160, 40, 27, 1) + "<path d='M164 153q14-3 26-20q12 17 26 20z' fill='#8d5a3c'/><path d='M190 134v-9' stroke='#d8c39a' stroke-width='2.4'/>";
    s += "<g opacity='.35'><path d='M156 282h68v50h-68z' fill='#d8a36a'/></g>"; for (var i = 0; i < 16; i++) s += "<path d='M" + (i * 53) % 350 + " " + (284 + (i * 17) % 64) + "h" + (18 + i * 7 % 24) + "' stroke='#ffcf8a' stroke-opacity='.4' stroke-width='1.8' stroke-linecap='round'/>";
    s += "<g fill='none' stroke='#4a261c' stroke-linecap='round'><path d='M-6 40Q70 46 126 92T214 96' stroke-width='6'/><path d='M44 48Q74 86 66 128M112 82Q122 118 154 128M150 100Q176 70 206 66' stroke-width='3.4'/></g>";
    var r = rng(8), P = [[20, 42], [46, 60], [70, 56], [62, 92], [68, 124], [96, 72], [120, 92], [136, 114], [156, 130], [160, 98], [182, 80], [206, 64], [214, 98], [86, 42], [30, 74], [188, 104]];
    P.forEach(function (p, i) { s += bloom(p[0], p[1], 9 + r() * 6, i % 3 ? "#ff9db4" : "#ffc3d0", "#c8324f", 5, r() * 72, 0.44); });
    s += lantern(318, 74, 23, "#d8232f", "#8f121d") + lantern(276, 48, 15, "#d8232f", "#8f121d") + "<path d='M318 0v40M276 0v26' stroke='#c89234' stroke-width='1.6'/>";
    return pic("Tháp Rùa bên cành đào ngày Tết", s);
  }
  function khueVanCac() {
    var s = sky("#f6d58d", "#f3b478", "#d98b5f") + "<circle cx='190' cy='150' r='78' fill='#ffeab8' opacity='.75'/><path d='M0 236q50-52 104-22t92-8 92 6 92-10v158H0z' fill='#5f7d4e'/><path d='M0 262q80-30 190-14t190-12v124H0z' fill='#476a45'/>";
    s += "<path d='M116 300v-66h22v66zM242 300v-66h22v66zM158 300v-66h14v66zM208 300v-66h14v66z' fill='#efe3c8'/><path d='M106 236h168v-10H106z' fill='#d9c8a3'/>";
    s += "<path d='M130 226v-54h120v54z' fill='#a5362c'/><path d='M130 172h8v54h-8zM242 172h8v54h-8zM160 172h6v54h-6zM214 172h6v54h-6z' fill='#7c231d'/>";
    var i, ray = ""; for (i = 0; i < 16; i++) { var a = i * Math.PI / 8; ray += "M190 199L" + f(190 + Math.cos(a) * 30) + " " + f(199 + Math.sin(a) * 25); }
    s += "<path d='" + ray + "' stroke='#e8b65a' stroke-width='2.6'/><circle class='w' style='--p:0ms' cx='190' cy='199' r='16' fill='#ffe09a' stroke='#e8b65a' stroke-width='3'/>";
    s += "<path d='M104 176q22-6 30-26h112q8 20 30 26l-6-12q-14-6-18-22H128q-4 16-18 22z' fill='#8a4a33'/><path d='M132 150h116v-10H132z' fill='#a5362c'/><path d='M112 142q24-6 40-32h76q16 26 40 32l-8-14q-18-6-24-26h-92q-6 20-24 26z' fill='#6f3826'/><path d='M150 104h80l-4-7h-72z' fill='#8a4a33'/>";
    s += "<path d='M0 300h380v60H0z' fill='#c9a777'/><path d='M140 300h100l40 60H100z' fill='#e3c99a'/>";
    function hoa(x, y, k) { return "<path d='M" + x + " " + y + "v" + 34 * k + "' stroke='#4d7440' stroke-width='3'/>" + bloom(x, y, 15 * k, "#ffce3d", "#b5651d", 13, x, 0.2); }
    s += hoa(36, 304, 1.15) + hoa(66, 316, 0.95) + hoa(18, 324, 0.85) + hoa(344, 304, 1.15) + hoa(314, 318, 0.95) + hoa(364, 324, 0.85);
    return pic("Khuê Văn Các ở Văn Miếu, hoa cúc vàng hai bên", s);
  }
  function cotCo(night) {
    var s = night ? sky("#10204a", "#5a3f7c", "#f0935e") + stars(34, 130) + burst(80, 90, 42, "#ffd27a") + burst(306, 70, 48, "#ff9d8a") : sky("#6fb4dc", "#bfe0ea", "#ffe3ae") + "<g fill='#fff' opacity='.85'><path d='M34 98q4-16 22-13 10-16 27-5 20-2 18 18zM268 62q4-14 18-11 9-13 24-4 17-2 16 15z'/></g>";
    var a = night ? "#6b4a4f" : "#b98a5e", b = night ? "#54393f" : "#a0744c", c = night ? "#856064" : "#d3a676";
    s += "<path d='M0 300q60-36 130-22t130 0 120 4v78H0z' fill='" + (night ? "#24344a" : "#6f9a55") + "'/>";
    s += "<path d='M84 312l10-34h192l10 34z' fill='" + a + "'/><path d='M94 278h192v-6H94z' fill='" + c + "'/><path d='M116 272l8-30h132l8 30z' fill='" + a + "'/><path d='M122 242h136v-6H122z' fill='" + c + "'/><path d='M168 236l7-108h30l7 108z' fill='" + a + "'/><path d='M190 128h15l7 108h-22z' fill='" + b + "'/><path d='M164 128h52l-5-9h-42zM170 119h40v-15h-40z' fill='" + c + "'/><path d='M176 104h28l-14-9z' fill='" + b + "'/>";
    [[186, 146], [186, 172], [186, 198]].forEach(function (p, i) { s += win(p[0], p[1], 8, 11, night ? "#ffd27a" : "#6a4a35", i); });
    s += "<path d='M180 312v-26a10 10 0 0 1 20 0v26z' fill='" + (night ? "#ffc963" : "#6a4a35") + "'/><path d='M190 96V16' stroke='" + (night ? "#e9dcc0" : "#7d8a92") + "' stroke-width='3'/>";
    s += "<path d='M191 20q24-9 46 0t45-1v58q-22 9-45 1t-46 0z' fill='#da251d'/>" + star(236, 49, 17, "#ffff00");
    s += "<path d='M0 322q90-18 190-8t190-6v52H0z' fill='" + (night ? "#1a2738" : "#4f7f45") + "'/>";
    if (!night) s += "<g fill='none' stroke='#fff' stroke-width='3' stroke-linecap='round'><path d='M62 156q8-9 14 0q7-9 14 0M106 130q6-7 11 0q6-7 11 0M300 150q7-8 12 0q7-8 12 0'/></g>";
    return pic("Cột cờ Hà Nội với lá cờ Tổ quốc", s);
  }
  function phoDen() {
    var s = sky("#0d1540", "#3c2a6b", "#c4604f", "<radialGradient id='ha'><stop offset='0' stop-color='#fff2c4' stop-opacity='.75'/><stop offset='1' stop-color='#fff2c4' stop-opacity='0'/></radialGradient>") + stars(40, 160) + "<circle cx='190' cy='98' r='104' fill='url(#ha)'/><circle cx='190' cy='98' r='47' fill='#fff0bd'/><g fill='#ecd894' opacity='.7'><circle cx='176' cy='86' r='9'/><circle cx='206' cy='108' r='12'/><circle cx='186' cy='122' r='5'/></g>";
    function nha(x, w, h, c, d, k) { var t = "<path d='M" + x + " 330v-" + h + "h" + w + "v" + h + "z' fill='" + c + "'/><path d='M" + (x - 5) + " " + (330 - h) + "l9-17h" + (w - 8) + "l9 17z' fill='" + d + "'/>"; t += win(x + w * 0.16, 330 - h + 16, w * 0.24, 24, "#ffd27a", k) + win(x + w * 0.6, 330 - h + 16, w * 0.24, 24, "#ffbf57", k + 2); return t + "<path d='M" + (x - 3) + " 272h" + (w + 6) + "l4 12H" + (x - 7) + "z' fill='" + d + "'/>" + win(x + w * 0.18, 290, w * 0.64, 40, "#ffb950", k + 4); }
    s += nha(-6, 62, 138, "#a8743c", "#5d2f2a", 1) + nha(58, 54, 108, "#6f8a7a", "#4d2a2c", 2) + nha(270, 54, 112, "#a65a4c", "#4d2a2c", 3) + nha(326, 62, 142, "#b98a3c", "#5d2f2a", 4);
    s += "<path d='M112 330h158v30H112z' fill='#4b2f4d'/><path d='M0 330h380v30H0z' fill='#3b2747'/>";
    s += "<path d='M50 178Q190 236 332 176M100 216Q190 262 284 212' stroke='#2a1730' stroke-width='1.6' fill='none'/>" + lantern(92, 214, 12, "#e2433b", "#96202a") + lantern(142, 226, 12, "#f0a63a", "#a8641a") + lantern(190, 228, 12, "#e05a8a", "#93294f") + lantern(238, 226, 12, "#4fb0a0", "#1f6b62") + lantern(288, 213, 12, "#e2433b", "#96202a");
    function be(x, c, d) { return "<path d='M" + x + " 306c-5 0-8 4-8.500 11l-1.500 17h20l-1.500-17c-.5-7-3.500-11-8.500-11z' fill='" + c + "'/><circle cx='" + x + "' cy='299' r='7' fill='#eec39a'/><path d='M" + (x - 7) + " 299a7 7 0 0 1 14 0q-7-5-14 0z' fill='#2b1a1a'/><path d='M" + (x + 6) + " 314L" + (x + 20) + " 300V276' stroke='#d9a25a' stroke-width='2.200' fill='none'/>" + starLantern(x + 20, 268, d); }
    s += be(142, "#d8453b", 13) + be(196, "#3f8f86", 14) + be(244, "#e9a93a", 12);
    return pic("Phố lồng đèn đêm Trung thu, trẻ em rước đèn ông sao", s);
  }
  function xeHoa(c1, c2, c3, warm) {
    var s = sky(warm ? "#fde6d2" : "#dcecea", warm ? "#fbd0c4" : "#f4dcd6", warm ? "#f3aea0" : "#eeb9b4"), r = rng(warm ? 5 : 9), i;
    s += "<path d='M0 0h380v292H0z' fill='" + (warm ? "#e9b45c" : "#d9a748") + "' opacity='.82'/><path d='M214 62h96v230h-96z' fill='#2f6b5e'/><path d='M220 68h40v218h-40zM264 68h40v218h-40z' fill='#3c8070'/>"; // tường vàng, cửa xanh phố cổ
    for (i = 0; i < 9; i++) s += "<path d='M224 " + (82 + i * 11) + "h32M268 " + (82 + i * 11) + "h32' stroke='#2f6b5e' stroke-width='3'/>";
    s += "<path d='M0 292h380v68H0z' fill='#9c8d86'/><path d='M0 292h380v7H0z' fill='#7f716c'/>";
    s += "<g fill='none' stroke='#26343a' stroke-width='4.500'><circle cx='110' cy='284' r='37'/><circle cx='256' cy='284' r='37'/></g><g stroke='#7b888c' stroke-width='1'>"; for (i = 0; i < 8; i++) { var a = i * Math.PI / 8, cx = Math.cos(a) * 35, sy = Math.sin(a) * 35; s += "<path d='M" + f(110 - cx) + " " + f(284 - sy) + "L" + f(110 + cx) + " " + f(284 + sy) + "M" + f(256 - cx) + " " + f(284 - sy) + "L" + f(256 + cx) + " " + f(284 + sy) + "'/>"; }
    s += "</g><path d='M110 284L142 222H226L178 284H110M142 222L178 284M256 284L222 196M212 194q16-10 28 2M130 206h28M142 222l-4-14' fill='none' stroke='#a82b38' stroke-width='5' stroke-linecap='round' stroke-linejoin='round'/><circle cx='178' cy='284' r='8' fill='#26343a'/>";
    s += "<path d='M52 206h92l-10 42H62z' fill='#b9824a'/><path d='M54 216h88M57 228h82M60 240h76' stroke='#8d5f32' stroke-width='2.400'/>";
    for (i = 0; i < 26; i++) s += "<path d='M" + f(58 + r() * 82) + " 208q" + f(r() * 24 - 12) + "-" + f(20 + r() * 26) + " " + f(r() * 40 - 20) + "-" + f(36 + r() * 42) + "' stroke='#4b7d4c' stroke-width='3' fill='none' stroke-linecap='round'/>";
    for (i = 0; i < 24; i++) { var x = 46 + r() * 106, y = 202 - Math.sin((x - 46) / 106 * Math.PI) * 74 * (0.2 + r() * 0.8); s += i % 4 === 3 ? bloom(x, y, 11 + r() * 4, "#fff6ea", "#f0b33c", 9, r() * 40, 0.24) : rose(x, y, 9 + r() * 4, [c1, c2][i % 2], c3, "#fff0ea"); }
    s += "<path d='M238 190h36l-5 26h-26z' fill='#b9824a'/>" + rose(244, 184, 9, c1, c3, "#fff0ea") + rose(260, 178, 10, c2, c3, "#fff0ea") + rose(272, 187, 8, c1, c3, "#fff0ea");
    return pic("Xe đạp chở hoa trên phố cổ Hà Nội", s);
  }

  /* ---------- Vật treo ở góc ---------- */
  function orna(body, defs) { return "<svg viewBox='0 0 46 58' aria-hidden='true'>" + (defs || "") + "<path d='M23 9.5c-3.4 0-4-5.600 0-5.600s3.400 5.600 0 5.600' fill='none' stroke='#b98a34' stroke-width='1.7'/>" + body + "</svg>"; }
  function liXi() { return orna("<path d='M8 12h30v42H8z' fill='#d3202c'/><path d='M8 12h30v9q-15 11-30 0z' fill='#a9141f'/><circle cx='23' cy='34' r='9.500' fill='none' stroke='#f4c65c' stroke-width='1.600'/>" + bloom(23, 34, 8, "#f9d77e", "#d3202c", 5, 0, 0.42) + "<path d='M13 49h20' stroke='#f4c65c' stroke-width='1.600' stroke-linecap='round'/>"); }
  function hongDon(a, b) { return "<svg viewBox='0 0 46 58' aria-hidden='true'><path d='M23 26q-2 16 1 30' stroke='#3f7a45' stroke-width='3.200' fill='none' stroke-linecap='round'/><path d='M23 44q-13-1-14-12 13 0 14 12zM24 50q12-1 13-11-12 0-13 11z' fill='#5a9b58'/>" + rose(23, 18, 15, a, b, "#ffe9e4") + "</svg>"; }
  function saoDo() { return orna("<circle cx='23' cy='34' r='20' fill='#da251d'/><circle cx='23' cy='34' r='17.500' fill='none' stroke='#ffd84a' stroke-width='1.300'/>" + star(23, 34.5, 13, "#ffff00") + "<rect x='19' y='9' width='8' height='6' rx='1.500' fill='#e2b557'/>"); }
  function denSao() { return orna(starLantern(23, 32, 19) + "<path d='M23 9v4M16 51l-2 6M23 52v6M30 51l2 6' stroke='#e2a93a' stroke-width='1.800' stroke-linecap='round'/>"); }
  function sachHoa() { return "<svg viewBox='0 0 46 58' aria-hidden='true'><path d='M23 30Q20 18 23 10' stroke='#4d7d43' stroke-width='3' fill='none'/>" + bloom(23, 13, 12.5, "#ffce3d", "#b5651d", 13, 0, 0.2) + "<path d='M3 32q11-5 20 1 9-6 20-1v21q-11-4-20 2-9-6-20-2z' fill='#fff8e6'/><path d='M3 32q11-5 20 1v22q-9-6-20-2z' fill='#f1e2bf'/><path d='M7 38q7-2 12 1M7 43q7-2 12 1M27 39q5-3 12-1M27 44q5-3 12-1' stroke='#b69a68' stroke-width='1.500' fill='none' stroke-linecap='round'/><path d='M3 53q11-4 20 2 9-6 20-2v3q-11-4-20 1-9-5-20-1z' fill='#a5362c'/></svg>"; }

  /* ---------- Dây treo dưới thanh đầu trang ---------- */
  function wire(g, c, w) { var s = ""; for (var i = 0; i < g.n; i++) s += "M" + g.pt(i, 0).map(f) + "Q" + f((i + 0.5) * g.step) + "," + f(1 + 2 * g.d(i)) + " " + g.pt(i, 1).map(f); return "<path d='" + s + "' fill='none' stroke='" + c + "' stroke-width='" + w + "'/>"; }
  function each(g, m, fn) { var k = 0; for (var i = 0; i < g.n; i++) for (var j = 0; j < m; j++) { var t = (j + 0.5) / m, p = g.pt(i, t); fn(p[0], p[1], Math.atan2(g.d(i) * 4 * (1 - 2 * t), g.step) * 57.3, k++, i); } }
  function lit(x, y, R, k, n, body) { return "<g class='b' style='--d:" + (k * (900 / n)).toFixed(0) + "ms;--p:" + (k * 1370) % 5000 + "ms'><circle cx='" + f(x) + "' cy='" + f(y) + "' r='" + R + "' fill='url(#ng)'/>" + body + "</g>"; }
  function gVine(g, o) {
    var s = "<g class='n'>" + wire(g, o.stem, g.small ? 1.7 : 2.3), m = g.small ? 6 : 11, r = g.rand, k = g.small ? 0.74 : 1;
    if (o.leaf) each(g, m * 2, function (x, y, a, i) { s += "<ellipse cx='" + f(x) + "' cy='" + f(y + (i % 2 ? 4.5 : -3) * k) + "' rx='" + f(5.6 * k) + "' ry='" + f(2.3 * k) + "' transform='rotate(" + f(a + (i % 2 ? 38 : -34) + r() * 20 - 10) + " " + f(x) + " " + f(y) + ")' fill='" + o.leaf[i % o.leaf.length] + "'/>"; });
    each(g, m, function (x, y, a, i) { s += o.item(x + r() * 5 - 2.5, y + (r() * 6 - 2) * k, k * (0.8 + r() * 0.4), i, r); });
    for (var i = 1; i < g.n; i++) s += o.knot ? o.knot(i * g.step, 4, k, i) : "";
    return s + "</g>";
  }
  function gFlags(g) {
    var s = "<g class='n'>" + wire(g, "#8a6a3a", 1.3), w = g.small ? 17 : 23, m = Math.max(2, Math.floor(g.step / (w * 1.55)));
    each(g, m, function (x, y, a) { var q = a / 57.3; s += flag(x - Math.cos(q) * w / 2, y - Math.sin(q) * w / 2, w, a); });
    return s + "</g>";
  }
  function gLanterns(g) {
    var s = "<g class='n'>" + wire(g, "#5a3a4a", 1.3) + "</g>", m = g.small ? 2 : 4, c = [["#e2433b", "#96202a"], ["#f0a63a", "#a8641a"], ["#e05a8a", "#93294f"], ["#3fa596", "#1f6b62"]], r = g.small ? 5.5 : 7.5;
    each(g, m, function (x, y, a, k) { s += lit(x, y + r * 1.5, r * 2.3, k, g.n * m, "") + lantern(x, y + r * 1.5, r, c[k % 4][0], c[k % 4][1]); });
    for (var i = 1; i < g.n; i++) s += "<g class='n'>" + starLantern(i * g.step, 9, g.small ? 8 : 11) + "</g>";
    return s;
  }

  /* ---------- Lịch các dịp lễ (dương lịch theo giờ Việt Nam) ---------- */
  // Mùng 1 Tết và rằm tháng Tám, tính theo âm lịch Việt Nam. Thêm năm mới vào cuối bảng.
  var TET = ["2027-02-06", "2028-01-26", "2029-02-13", "2030-02-02", "2031-01-23", "2032-02-11", "2033-01-31", "2034-02-19", "2035-02-08", "2036-01-28"];
  var RAM8 = ["2027-09-15", "2028-10-03", "2029-09-22", "2030-09-12", "2031-10-01", "2032-09-19", "2033-09-08", "2034-09-26", "2035-09-16", "2036-10-04"];
  var CAN = ["Giáp", "Ất", "Bính", "Đinh", "Mậu", "Kỷ", "Canh", "Tân", "Nhâm", "Quý"], CHI = ["Tý", "Sửu", "Dần", "Mão", "Thìn", "Tỵ", "Ngọ", "Mùi", "Thân", "Dậu", "Tuất", "Hợi"];
  function near(list, a, b) { return function (d) { return list.some(function (s) { var k = Math.round((Date.UTC(d.y, d.m - 1, d.d) - Date.parse(s + "T00:00:00Z")) / 864e5); return k >= a && k <= b; }); }; }
  function span(a, b) { return function (d) { var k = d.m * 100 + d.d; return a <= b ? k >= a && k <= b : k >= a || k <= b; }; }
  var PINK = ["#ffb3c4", "#ff93ab", "#ffd3dc"], ROSE = ["#e8566b", "#f48a9a", "#ffc1c8"];
  var peach = { stem: "#5b3323", item: function (x, y, k, i, r) { return i % 5 === 4 ? "<circle cx='" + f(x) + "' cy='" + f(y) + "' r='" + f(2.6 * k) + "' fill='#e5587a'/>" : bloom(x, y, 8 * k, i % 3 ? "#ff9db4" : "#ffc3d0", "#c8324f", 5, r() * 72, 0.44); }, knot: function (x, y, k) { return lantern(x, y + 9 * k, 7.5 * k, "#d8232f", "#8f121d"); } };
  function roses(a, b, c, w) { return { stem: "#3f7a45", leaf: ["#5a9b58", "#3f7a45", "#7fb36f"], item: function (x, y, k, i, r) { return i % 3 === 2 ? bloom(x, y, 6.5 * k, w, "#e9a93a", 9, r() * 40, 0.24) : i % 3 ? "" : rose(x, y, 5.8 * k, i % 2 ? a : b, c, "#fff0ea"); } }; }
  var cuc = { stem: "#4d7440", leaf: ["#6f9a55", "#4d7440", "#8db56c"], item: function (x, y, k, i, r) { return i % 2 ? "" : bloom(x, y, 8 * k, i % 4 ? "#ffce3d" : "#ffb32e", "#a5541a", 13, r() * 28, 0.2); } };

  // Dịp nào khớp trước thì dùng. fall: snow, petal, star, fire.
  var EVENTS = [
    { id: "noel", when: span(1215, 101), garland: null, orn: bauble, scene: scene, fall: "snow", card: ["#0f2b3c", "#c9dbe0"],
      vi: function () { return { h: "Giáng sinh an lành", p: "Chúc bạn và gia đình một mùa lễ ấm áp, bình yên." }; }, en: function () { return { h: "Merry Christmas", p: "Wishing you a peaceful and warm holiday season." }; } },
    { id: "tet", when: near(TET, -7, 6), garland: function (g) { return gVine(g, peach); }, orn: liXi, scene: thapRua, fall: "petal", colors: PINK, card: ["#5a1220", "#f3d3c4"],
      vi: function (d) { var y = d.m < 7 ? d.y : d.y + 1; return { h: "Chúc mừng năm mới", p: "Chúc bạn và gia đình một năm " + CAN[(y + 6) % 10] + " " + CHI[(y + 8) % 12] + " an khang, đủ đầy." }; }, en: function () { return { h: "Happy Lunar New Year", p: "Wishing you and your family health and prosperity." }; } },
    { id: "8-3", when: span(304, 308), garland: function (g) { return gVine(g, roses("#e8566b", "#f48a9a", "#b9283f", "#ffe48a")); }, orn: function () { return hongDon("#e8566b", "#b9283f"); }, scene: function () { return xeHoa("#e8566b", "#f79aa8", "#b9283f", 1); }, fall: "petal", colors: ROSE, card: ["#6b1f33", "#f6d6d6"],
      vi: function () { return { h: "Mừng ngày 8 tháng 3", p: "Chúc các cô, các chị và các bạn nữ luôn vui, khoẻ và được trân trọng." }; }, en: function () { return { h: "Happy Women's Day", p: "Wishing every woman joy, health and respect." }; } },
    { id: "2-9", when: span(829, 902), garland: gFlags, orn: saoDo, scene: function () { return cotCo(true); }, fall: "fire", colors: ["#da251d", "#f2b632", "#f7d34a"], card: ["#7a1713", "#fbe0b8"],
      vi: function () { return { h: "Mừng Quốc khánh 2/9", p: "Chúc bạn một ngày Tết Độc lập nhiều niềm vui." }; }, en: function () { return { h: "Vietnam National Day", p: "Wishing you a joyful 2 September." }; } },
    { id: "trung-thu", when: near(RAM8, -7, 0), garland: gLanterns, orn: denSao, scene: phoDen, fall: "star", colors: ["#f2b632", "#f7d34a", "#f0a63a"], card: ["#2b1b4e", "#e7d6ee"],
      vi: function () { return { h: "Trung thu đoàn viên", p: "Chúc bạn và gia đình một đêm rằm ấm áp, nhiều tiếng cười." }; }, en: function () { return { h: "Happy Mid-Autumn", p: "Wishing you and your family a warm full-moon night." }; } },
    { id: "20-11", when: span(1114, 1120), garland: function (g) { return gVine(g, cuc); }, orn: sachHoa, scene: khueVanCac, fall: "petal", colors: ["#ffce3d", "#ffb32e", "#ffe08a"], card: ["#4a2a1c", "#f2dfc2"],
      vi: function () { return { h: "Tri ân thầy cô", p: "Cảm ơn các thầy cô đã tận tâm với bao thế hệ học trò." }; }, en: function () { return { h: "Thank you, teachers", p: "Thank you for the care you give to every generation of students." }; } }
  ];
  // Bộ hình riêng: LE_HOI_RIENG = function (L) { return { chung: {...}, noel: {...} }; }. Ghép đè lên bộ mặc định; lỗi thì bỏ qua.
  var L = { f: f, rng: rng, star: star, bloom: bloom, rose: rose, lantern: lantern, starLantern: starLantern, flag: flag, win: win, sky: sky, stars: stars, burst: burst, pic: pic, orna: orna, wire: wire, each: each, lit: lit, vine: gVine, today: today, mu: function (id) { return mu(id); }, tuyetDong: tuyetDong };
  function custom() {
    var c = window.LE_HOI_RIENG; if (!c || c === custom.xong) return;
    custom.xong = c;
    try {
      if (typeof c === "function") c = c(L);
      EVENTS.forEach(function (e) { [c.chung, c[e.id]].forEach(function (o) { for (var k in o || {}) if (k !== "id" && k !== "when") { if (k === "orn") e.orn0 = e.orn; e[k] = o[k]; } }); });
    } catch (x) { if (window.console) console.warn("le-hoi: bộ hình riêng bị lỗi", x); }
  }
  function txt(en) { var t = en ? ev.en : ev.vi; t = typeof t === "function" ? t(today()) : t; return { h: t.h, p: t.p }; }
  var FALL = { snow: ["Cho tuyết rơi", "Let it snow"], petal: ["Cho hoa rơi", "Let petals fall"], star: ["Cho sao rơi", "Let stars fall"], fire: ["Bắn pháo hoa", "Light fireworks"] };

  /* ---------- Dây thông có đèn, treo ở mép dưới thanh đầu trang ---------- */
  function findHeader() {
    var list = [];
    if (opt.header) { try { list = document.querySelectorAll(opt.header); } catch (e) {} }
    if (!list.length) list = document.querySelectorAll("header,[role=banner],nav,.navbar,.topbar,.app-header");
    var best = null, vw = innerWidth;
    for (var i = 0; i < list.length; i++) {
      var r = list[i].getBoundingClientRect(), cs = getComputedStyle(list[i]);
      if (cs.display === "none" || cs.visibility === "hidden") continue;
      if (r.width < vw * 0.55 || r.height < 34 || r.height > 230) continue;
      if (r.top + Math.max(0, scrollY) > 160 && cs.position !== "fixed" && cs.position !== "sticky") continue;
      if (!best || r.bottom > best.b && r.top <= best.b + 2) best = { n: list[i], b: r.bottom };
    }
    return best && best.n;
  }

  var GLOW = "<defs><radialGradient id='ng'><stop offset='0' stop-color='#ffc648' stop-opacity='.8'/><stop offset='.4' stop-color='#ffb52e' stop-opacity='.26'/><stop offset='1' stop-color='#ffab1f' stop-opacity='0'/></radialGradient></defs>";
  function buildGarland(w) {
    if (ev.garland === null || ev.garland === undefined) return buildPine(w);
    var rand = rng(2412), small = w < 640, sp = small ? 122 : 208, n = Math.max(2, Math.round(w / sp)), step = w / n, sag = small ? 11 : 17, ds = [];
    for (var i = 0; i < n; i++) ds.push(sag * (0.86 + rand() * 0.28));
    var g = { w: w, small: small, rand: rand, n: n, step: step, d: function (i) { return ds[i]; }, pt: function (i, t) { return [(i + t) * step, 1 + ds[i] * 4 * t * (1 - t)]; } };
    var svg = el("svg", { "class": "g", width: w, height: 44, viewBox: "0 0 " + w + " 44", "aria-hidden": "true" }, null, 1);
    if (ev.garland) svg.innerHTML = GLOW + ev.garland(g, L);
    return svg;
  }
  function buildPine(w) {
    var rand = rng(2412), small = w < 640;
    var span = small ? 122 : 208, n = Math.max(2, Math.round(w / span)), step = w / n, sag = small ? 11 : 17;
    var dark = "", mid = "", light = "", stems = "", bulbs = [], berries = "";
    for (var i = 0; i < n; i++) {
      var x0 = i * step, d = sag * (0.86 + rand() * 0.28);
      var pt = function (t) { return [x0 + t * step, 1 + d * 4 * t * (1 - t)]; };
      stems += "M" + pt(0).map(f) + "Q" + f(x0 + step / 2) + "," + f(1 + 2 * d) + " " + pt(1).map(f);
      for (var s = 0; s <= step; s += 2.1) {
        var t = s / step, p = pt(t), slope = Math.atan2(d * 4 * (1 - 2 * t), step);
        for (var k = 0; k < 2; k++) {
          var side = k ? 1 : -1, lean = (rand() * 0.75 + 0.45) * side, dir = slope + lean + (t > 0.5 ? Math.PI - 2 * lean * 0 : 0);
          if (t > 0.5) dir = slope + Math.PI - lean;
          var len = (small ? 5 : 7) + rand() * (small ? 3 : 4.5);
          var seg = "M" + f(p[0]) + "," + f(p[1]) + "l" + f(Math.cos(dir) * len) + "," + f(Math.sin(dir) * len);
          var c = rand(); if (c < 0.42) dark += seg; else if (c < 0.82) mid += seg; else light += seg;
        }
      }
      var m = small ? 3 : 5;
      for (var j = 0; j < m; j++) { var q = pt((j + 0.5) / m); bulbs.push([q[0], q[1] + (small ? 4.5 : 6)]); }
      if (i) {
        for (var h = 0; h < 3; h++) berries += "<circle cx='" + f(x0 + (h - 1) * 4.4) + "' cy='" + f(3.5 + (h === 1 ? 3.4 : 0)) + "' r='2.7'/>";
      }
    }
    var svg = el("svg", { "class": "g", width: w, height: 44, viewBox: "0 0 " + w + " 44", "aria-hidden": "true" }, null, 1);
    var html = GLOW + "<g class='n'><path d='" + stems + "' fill='none' stroke='#3f2c1c' stroke-width='1.6'/>" +
      line(dark, "#12432f", 1.5) + line(mid, "#1f6a45", 1.35) + line(light, "#5a9b69", 1.1) +
      "<g fill='#b3202c'>" + berries + "</g></g>";
    var R = small ? 9 : 13, r = small ? 2.3 : 3.1;
    bulbs.forEach(function (b, i) {
      html += "<g class='b' style='--d:" + (i * (900 / bulbs.length)).toFixed(0) + "ms;--p:" + ((i * 1370) % 5000) + "ms'><circle cx='" + f(b[0]) + "' cy='" + f(b[1]) + "' r='" + R + "' fill='url(#ng)'/><ellipse cx='" + f(b[0]) + "' cy='" + f(b[1]) + "' rx='" + r + "' ry='" + r * 1.35 + "' fill='#ffdc7c' stroke='#ee9a1c' stroke-width='1'/><circle cx='" + f(b[0] - r * 0.3) + "' cy='" + f(b[1] - r * 0.4) + "' r='" + f(r * 0.36) + "' fill='#fffbe9'/></g>";
    });
    svg.innerHTML = html;
    return svg;
    function line(d, c, w) { return "<path d='" + d + "' fill='none' stroke='" + c + "' stroke-width='" + w + "' stroke-linecap='round'/>"; }
  }
  function f(v) { return Math.round(v * 10) / 10; }

  /* ---------- Vật đội trên logo và màu trang theo dịp ---------- */
  function mu(id) {
    var s;
    var B = "<path d='M5 46q14-22 50-36M26 27q1-12 11-19M36 19q12 0 18 7' fill='none' stroke='#6b4630' stroke-width='3' stroke-linecap='round'/>";
    if (id === "noel") s = "<g transform='rotate(-12 32 28) translate(-2 18) scale(1.950)'><path d='M6.500 6C7.500-2 13-7.600 18.500-7.200 24.500-6.800 28.400-3.600 29.400.6 27.600-.8 25.800-1.200 24.200-.8 25.200 1.400 25.600 3.600 25.600 6z' fill='#d8232f'/><path d='M24.200-.8C22.800-2.600 21-3.600 19-3.800' fill='none' stroke='#991b1b' stroke-width='.8' stroke-linecap='round'/><rect x='4.200' y='3.400' width='23.600' height='5.400' rx='2.700' fill='#fff' stroke='#cbd5e1' stroke-width='.6'/><circle cx='29.600' cy='1.600' r='2.700' fill='#fff' stroke='#cbd5e1' stroke-width='.6'/></g>";
    else if (id === "tet") s = B + bloom(13, 36, 9, "#f58fb0", "#ffd66b", 5, 10) + bloom(28, 24, 11, "#ff9dbb", "#ffd66b", 5, 40) + bloom(40, 9, 8, "#f58fb0", "#ffd66b", 5, 0) + bloom(54, 12, 10, "#ff9dbb", "#ffd66b", 5, 20) + bloom(53, 28, 7, "#ffc2d3", "#ffd66b", 5, 50);
    else if (id === "8-3") s = "<path d='M12 40q8-14 20-14t20 14q-20-9-40 0z' fill='#4f9355'/>" + rose(20, 28, 9, "#e8566b", "#b9283f", "#fff0ea") + rose(44, 28, 9, "#f48a9a", "#d9485f", "#fff0ea") + rose(32, 20, 12, "#e8566b", "#b9283f", "#fff0ea");
    else if (id === "2-9") s = flag(20, 6, 40, -8) + "<path d='M19 4l5 44' stroke='#c89234' stroke-width='3' stroke-linecap='round'/>";
    else if (id === "trung-thu") s = starLantern(32, 25, 19) + "<path d='M32 45v6' stroke='#c89234' stroke-width='3' stroke-linecap='round'/>";
    else s = "<path d='M32 8L62 21 32 34 2 21z' fill='#1f3d63'/><path d='M16 28v11q16 9 32 0V28L32 35z' fill='#2d5688'/><path d='M32 21l22 5v14' fill='none' stroke='#f2b632' stroke-width='2.500'/><circle cx='54' cy='42' r='3.500' fill='#f2b632'/>";
    return "<svg viewBox='0 0 64 52'>" + s + "</svg>";
  }
  // Tuyết đọng: ụ tuyết cao thấp không đều, hạt giống khác nhau thì hình khác nhau; "bang" có thêm nhũ băng rủ xuống.
  function tuyetDong(g, hat, bang, phu) {
    var r = rng(hat || 7), W = g.w, H = g.h, k = bang ? 0.55 : phu ? 0.5 : 1, y0 = H * k, s = "";
    function lop(c, lo, hi, xuong) {
      var p = [], x = 0, d = "M0 " + f(y0) + "V", i; for (; x < W + 130; x += 34 + r() * 70) p.push([x, xuong ? y0 + (H - y0) * (lo + r() * (hi - lo)) : y0 * (1 - lo - r() * (hi - lo))]);
      d += f(p[0][1]); for (i = 1; i < p.length; i++) { var m = (p[i - 1][0] + p[i][0]) / 2; d += "C" + f(m) + " " + f(p[i - 1][1]) + " " + f(m) + " " + f(p[i][1]) + " " + f(p[i][0]) + " " + f(p[i][1]); }
      return "<path d='" + d + "V" + f(xuong ? y0 - 1 : y0 + 0.5) + (xuong ? "H0" : "") + "z' fill='" + c + "'/>";
    }
    s = lop("#c9dcec", 0.45, 0.98) + lop("#fdfdff", 0.2, 0.72);
    if (phu) s += lop("#c9dcec", 0.45, 1, 1) + lop("#fdfdff", 0.15, 0.7, 1); // tuyết phủ tràn xuống mặt footer
    if (bang) for (var x = 20; x < W; x += 26 + r() * 90) { var w = 3 + r() * 4, h = (H - y0) * (0.35 + r() * 0.65); s += "<path d='M" + f(x - w) + " " + f(y0 - 1) + "h" + f(2 * w) + "q" + f(-w * 0.8) + " " + f(h * 0.3) + " " + f(-w) + " " + f(h) + "q" + f(-w * 0.2) + " " + f(-h * 0.7) + " " + f(-w) + " " + f(-h) + "z' fill='#e4eff8' stroke='#b9d0e4' stroke-width='.6'/>"; }
    return "<svg viewBox='0 0 " + W + " " + H + "'>" + s + "</svg>";
  }
  // Màu trang theo dịp: đặt CSS vào khóa "trang" của bộ riêng. Bảng kiểu chỉ tồn tại khi trang trí đang bật, tắt là trở lại màu gốc.
  var paint = null;
  function trang(on) {
    try {
      var css = on && ev && ev.trang || "", cur = document.adoptedStyleSheets;
      if (paint && paint.css === css && cur.indexOf(paint.sheet) >= 0) return;
      if (paint) { document.adoptedStyleSheets = [].filter.call(cur, function (x) { return x !== paint.sheet; }); paint = null; }
      if (css) { var sh = new CSSStyleSheet(); sh.replaceSync("@media screen{" + css + "}"); document.adoptedStyleSheets = [].concat.apply([sh], [].slice.call(document.adoptedStyleSheets)).sort(function (a, b) { return (a === sh) - (b === sh); }); paint = { css: css, sheet: sh }; }
    } catch (e) {}
  }

  /* ---------- Lớp trang trí riêng: chân trang, góc, gắn vào phần tử, bay ngang, mép bên ---------- */
  var lops = [];
  function buildLops() {
    lops = [];
    var g = typeof ev.logo === "string" ? { vao: ev.logo } : ev.logo;
    if (g) { var d = { kieu: "gan", lop: "mu", w: 64, h: 52, theo: g.w ? 0 : 0.78, ax: 0.42, ay: 0, bx: 0.5, by: 0.6, svg: function () { return mu(ev.id); } }, m; for (m in g) d[m] = g[m]; if (g.w && !g.h) d.h = Math.round(g.w * 52 / 64); if (g.w && !g.wNho) d.wNho = g.w; g = [d]; }
    var td = ev.tuyet; if (td) { if (typeof td === "string") td = { o: td }; g = (g || []).concat([{ kieu: "dong", o: td.o || "dau", vao: td.vao, w: 100, h: td.h || (td.bang ? 24 : td.o === "chan" ? 28 : 14), hNho: td.hNho || (td.bang ? 18 : td.o === "chan" ? 20 : 11), bang: td.bang, svg: function (c) { return tuyetDong(c, td.hat, td.bang, td.o === "chan"); } }]); }
    (g || []).concat(ev.lop || []).forEach(function (o) {
      var small = innerWidth < 640; if (small && o.dienThoai === false) return;
      var n = el(o.mo ? "button" : "div", { "class": "l l-" + o.kieu + (o.lop ? " " + o.lop : "") }, null);
      if (o.mo) { n.type = "button"; n.title = "Mở thiệp: " + txt(0).h; n.setAttribute("aria-label", n.title); n.onclick = openCard; } else n.setAttribute("aria-hidden", "true");
      root.insertBefore(n, orn || null);
      lops.push({ o: o, n: n, key: "", co: 1 });
      if (o.kieu === "bay") bay(lops[lops.length - 1], o.sau === undefined ? 1200 : o.sau * 1000);
    });
  }
  // Hộp trang trí có đè lên chữ, nút hay ảnh của trang không? "bo" là phần tử được phép đè (logo).
  function che(x, y, w, h, bo, chiChu) {
    var W = document.documentElement.clientWidth, H = innerHeight, nx = Math.max(2, Math.min(24, Math.ceil(w / 22))), ny = Math.max(2, Math.min(5, Math.ceil(h / 14))), xem = [], day = 0;
    for (var i = 0; i < nx; i++) for (var j = 0; j < ny; j++) {
      var px = x + w * (i + 0.5) / nx, py = y + h * (j + 0.5) / ny; if (px < 0 || py < 0 || px >= W || py >= H) continue;
      var l = document.elementsFromPoint(px, py), e = l[0] === host ? l[1] : l[0];
      if (!e || e === host || xem.indexOf(e) >= 0 || e === document.body || e === document.documentElement) continue;
      xem.push(e); if (bo && (e === bo || bo.contains(e))) continue;
      var b = null;
      for (var c = e.firstChild; c; c = c.nextSibling) if (c.nodeType === 3 && c.data.trim()) {
        var g = document.createRange(); g.selectNodeContents(c); var rs = g.getClientRects();
        for (var k = 0; k < rs.length && k < 40; k++) if (rs[k].right > x + 1 && rs[k].left < x + w - 1 && rs[k].bottom > y + 3 && rs[k].top < y + h - 3) { b = rs[k]; day = Math.max(day, b.bottom); }
      }
      if (!b) {
        var m = e.closest("button,input,select,textarea,summary,[role=button],[contenteditable=true]" + (chiChu ? "" : ",a")) || (/^(img|svg|path|video|canvas|iframe|use|rect|circle|g)$/i.test(e.tagName) && !chiChu ? e : null);
        if (m && !(bo && m.contains(bo))) { b = m.getBoundingClientRect(); if (b.width < W * 0.9 || b.height < H * 0.5) day = Math.max(day, b.bottom); else b = null; }
      }
    }
    return day; // 0 là không che; khác 0 là mép dưới của thứ bị che
  }
  function vuong(m) { return !!m && m !== host && !!m.closest("a,button,input,textarea,select,img,p,h1,h2,h3,h4,li,td,label,aside,nav,[role=button]"); }
  function draw(q, w, h) { var k = w + "x" + h; if (q.key === k) return; q.key = k; q.n.style.width = w + "px"; q.n.style.height = h + "px"; q.n.innerHTML = q.o.svg({ w: w, h: h, small: innerWidth < 640, rand: rng(q.o.hat || 2412) }, L); }
  function bay(q, sau) { // bay ngang màn hình một lượt
    var o = q.o, small = innerWidth < 640, w = small ? o.wNho || o.w * 0.7 : o.w, h = w * o.h / o.w; draw(q, Math.round(w), Math.round(h)); q.n.style.visibility = "hidden";
    q.n.style.pointerEvents = "none"; q.n.tabIndex = -1; // vật bay không được chặn nút của trang
    if (reduce || yeu || !lanDau && !force || !q.n.animate) return;
    var tr = o.chieu === "trai", y = innerHeight * (o.y === undefined ? 0.2 : o.y), dy = innerHeight * (o.doc || 0), W = innerWidth, a = tr ? W + 20 : -w - 20, b = tr ? -w - 20 : W + 20, fr = [];
    for (var i = 0; i <= 24; i++) { var t = i / 24; fr.push({ transform: "translate(" + f(a + (b - a) * t) + "px," + f(y + dy * t + Math.sin(t * 6.283 * (o.song || 1)) * (o.nhun === undefined ? 14 : o.nhun)) + "px)" }); }
    clearTimeout(q.hen); if (q.anim) { q.anim.onfinish = null; q.anim.cancel(); q.anim = null; }
    q.hen = setTimeout(function () { if (!q.n.isConnected) return; q.n.style.visibility = ""; q.anim = q.n.animate(fr, { duration: (o.giay || 12) * 1000 * (small ? 0.7 : 1), easing: "linear" }); q.anim.onfinish = function () { q.n.style.visibility = "hidden"; }; }, sau);
  }
  function placeLops(ky) { // ky = dò kỹ (khi đứng yên); lúc đang cuộn chỉ dời theo vị trí đã biết
    if (!host || !lops.length) return;
    var W = document.documentElement.clientWidth, H = innerHeight, small = W < 640, doc = document.documentElement.scrollHeight, shell = doc <= H + 2, old = Date.now() - born, moOK = false;
    if (!headerEl || !headerEl.isConnected || !headerEl.offsetHeight) headerEl = findHeader();
    lops.forEach(function (q) {
      var o = q.o, n = q.n, x = 0, y = 0, show = true, w = small ? o.wNho || Math.round(o.w * 0.62) : o.w, h = Math.round(w * o.h / o.w);
      if (o.kieu === "bay" || !ky && (o.kieu === "mep" || o.kieu === "goc" && !/tren/.test(o.vi || "tren-phai"))) { if (o.mo && n.style.display !== "none" && o.kieu !== "bay") moOK = true; return; }
      if (o.kieu === "dong") { // tuyết đọng ở mép dưới thanh đầu trang ("dau") hoặc trên mép footer ("chan")
        var e0 = ky ? null : q.t; if (ky) try { q.t = e0 = o.vao ? document.querySelector(o.vao) : o.o === "chan" ? document.querySelector("footer") : headerEl; } catch (e) {}
        var bb = e0 && e0.getBoundingClientRect(); h = small ? o.hNho : o.h;
        if (!bb || !bb.width || !bb.height) show = false; else { w = Math.round(bb.width); x = bb.left; y = o.o === "chan" ? bb.top - h * 0.5 : bb.bottom - h * (o.bang ? 0.55 : 1) + 1; show = y < H && y > -h && (o.o === "chan" || bb.top < H * 0.5); if (show && ky) { q.cao = h; var d0 = o.o === "chan" ? che(x, y, w, h, null, true) : che(x, y, w, h - 1, null, true); if (d0) q.cao = o.o === "chan" || o.bang ? 0 : Math.max(0, Math.floor(bb.bottom - d0)); } if (show && q.cao < 5) show = false; else if (show && q.cao < h) { h = q.cao; y = bb.bottom - h + 1; } }
      } else if (o.kieu === "chan") { // cảnh chạy hết bề ngang, đứng trên footer hoặc ở cuối trang; vướng chữ hay nút thì ẩn
        w = W; h = small ? o.hNho || Math.round(o.h * 0.6) : o.h; var ft = ky ? (q.t = document.querySelector(o.tren || "footer")) : q.t, fr = ft && ft.getBoundingClientRect(); y = (fr && fr.height && fr.width > W * 0.6 ? fr.top : Math.max(H, doc - scrollY)) - h; show = y < H && y > -h;
        if (show && !ky) show = q.ok !== false; else if (show) for (var z = 1; z < 10 && show; z++) for (var u = 0; u < 2 && show; u++) { var py = y + h * (u ? 0.85 : 0.3); if (py > 0 && py < H && vuong(document.elementFromPoint(W * z / 10, py))) show = false; }
      } else if (o.kieu === "goc") {
        var v = o.vi || "tren-phai", hb = headerEl ? headerEl.getBoundingClientRect().bottom : 0;
        x = /trai/.test(v) ? 0 : W - w; x += (o.dx || 0) * (/trai/.test(v) ? 1 : -1);
        if (/tren/.test(v)) { y = (o.dinh ? 0 : Math.max(0, hb)) + (o.dy || 0) - (hb > 0 && !o.dinh && getComputedStyle(headerEl).position !== "static" ? Math.min(scrollY, H) : o.dinh ? scrollY : 0); show = y > -h; }
        else { y = H - h - (o.dy || 0); if (!o.mo && (old > (o.giu || 14) * 1000)) n.classList.add("tan"); }
      } else if (o.kieu === "gan") { // gắn vào một phần tử của trang, ví dụ đội mũ cho logo
        var t = !ky && q.t && q.t.isConnected ? q.t : null; if (!t) try { q.t = t = [].slice.call(document.querySelectorAll(o.vao)).filter(function (e) { var b = e.getBoundingClientRect(); return b.width > 8 && b.height > 8; })[0]; } catch (e) {}
        if (!t) show = false; else {
          var b = t.getBoundingClientRect(); if (o.theo) { w = Math.round(b.width * o.theo); h = Math.round(w * o.h / o.w); }
          x = b.left + b.width * (o.ax === undefined ? 0.5 : o.ax) - w * (o.bx === undefined ? 0.5 : o.bx) + (o.dx || 0); y = b.top + b.height * (o.ay || 0) - h * (o.by === undefined ? 1 : o.by) + (o.dy || 0);
          show = b.bottom > 0 && b.top < H && getComputedStyle(t).visibility !== "hidden"; if (show && !ky) show = q.ok !== false; else if (show) { var c = document.elementFromPoint(Math.min(W - 1, Math.max(0, b.left + b.width / 2)), Math.min(H - 1, Math.max(0, b.top + b.height / 2))); show = !!c && (c === host || t.contains(c) || c.contains(t)); }
          if (ky && show) { // đè lên chữ hay nút bên cạnh thì thu nhỏ, vẫn đè thì ẩn
            q.co = 1; while (q.co > 0.5 && che(x + w * (1 - q.co) * 0.5, y + h * (1 - q.co), w * q.co, h * q.co, t)) q.co -= 0.2;
            if (q.co <= 0.5) show = false;
          }
          if (show && q.co < 1) { x += w * (1 - q.co) * 0.5; y += h * (1 - q.co); w = Math.round(w * q.co); h = Math.round(h * q.co); }
        }
      } else if (o.kieu === "mep") { // dải dọc mép màn hình, chỉ khi còn lề trống
        h = H; w = o.w; x = o.ben === "phai" ? W - w : 0; show = W >= (o.tu || 1360);
        if (show) for (var i = 1; i < 6 && show; i++) { var m = document.elementFromPoint(x + w / 2, H * i / 6); if (vuong(m)) show = false; }
      }
      if (ky) { q.ok = show; if (show && (o.kieu === "goc" || o.kieu === "mep")) n.classList.toggle("che", !!che(x, y, w, h, null)); }
      if (show) { draw(q, Math.round(w), Math.round(h)); n.style.transform = "translate(" + f(x) + "px," + f(y) + "px)"; }
      n.style.display = show ? "" : "none"; if (show && !n.classList.contains("on")) setTimeout(function () { n.classList.add("on"); }, 60);
      if (o.mo && show && !n.classList.contains("che")) moOK = true;
    });
    // Có vật mở thiệp riêng thì ẩn vật treo ở góc; vật đó khuất thì hiện lại để luôn tắt được trang trí.
    if (orn && ev.orn === false) orn.style.visibility = moOK || (old < 4000 && lops.some(function (q) { return q.o.mo; })) ? "hidden" : ""; // chờ trang dựng xong, tránh nháy
  }

  function placeGarland(ky) {
    if (!host) return;
    placeLops(ky);
    if (ev.garland === false) return;
    if (!headerEl || !headerEl.isConnected || !headerEl.offsetHeight) headerEl = findHeader();
    var r = headerEl ? headerEl.getBoundingClientRect() : { left: 0, bottom: 0, width: document.documentElement.clientWidth };
    var w = Math.round(r.width), key = String(w);
    if (key !== lastKey) {
      lastKey = key;
      if (garland) garland.remove();
      garland = buildGarland(w);
      root.insertBefore(garland, root.firstChild);
      setTimeout(function () { garland && garland.classList.add("on"); }, 60);
    }
    // Không có thanh đầu trang: chỉ treo khi đang ở đỉnh trang.
    var y = headerEl ? r.bottom - 2 : -scrollY;
    garland.style.transform = "translate(" + r.left + "px," + y + "px)";
    garland.style.display = y < -50 || y > innerHeight * 0.6 ? "none" : "";
    if (ky) garland.classList.toggle("che", !!che(r.left, y + 4, w, innerWidth < 640 ? 18 : 28, null));
  }

  /* ---------- Tuyết ---------- */
  function lightPage() {
    var n = document.body, c;
    for (var i = 0; i < 2; i++) {
      c = getComputedStyle(i ? document.documentElement : n).backgroundColor.match(/[\d.]+/g);
      if (c && (c.length < 4 || +c[3] > 0.5)) return 0.299 * c[0] + 0.587 * c[1] + 0.114 * c[2] > 140;
    }
    return true;
  }
  function shape(kind, color, i) { // cánh hoa hoặc ngôi sao nhỏ
    var c = document.createElement("canvas"), g = c.getContext("2d"); c.width = c.height = 40; g.translate(20, 20); g.fillStyle = color; g.beginPath();
    if (kind.draw) { c.width = c.height = 80; g.translate(40, 40); g.scale(2, 2); g.fillStyle = g.strokeStyle = color; g.textAlign = "center"; g.textBaseline = "middle"; kind.draw(g, color, i); return c; } // vẽ trong ô 40x40, gốc ở giữa
    if (kind === "petal") { g.moveTo(0, 16); g.bezierCurveTo(-17, 6, -13, -15, -3, -15); g.lineTo(0, -11); g.lineTo(3, -15); g.bezierCurveTo(13, -15, 17, 6, 0, 16); }
    else for (var i = 0; i < 10; i++) { var a = i * Math.PI / 5 - Math.PI / 2, R = i % 2 ? 6.5 : 17; g.lineTo(Math.cos(a) * R, Math.sin(a) * R); }
    g.fill(); return c;
  }
  function sprite(size, light, crystal) {
    var c = document.createElement("canvas"), d = c.width = c.height = Math.ceil(size * 4), g = c.getContext("2d"), m = d / 2;
    if (crystal) {
      g.translate(m, m); g.strokeStyle = light ? "rgba(112,150,186,.8)" : "rgba(255,255,255,.9)"; g.lineWidth = Math.max(1, d / 26); g.lineCap = "round";
      for (var i = 0; i < 6; i++) {
        g.rotate(Math.PI / 3); g.beginPath(); g.moveTo(0, 0); g.lineTo(0, -m * 0.86);
        [0.42, 0.64].forEach(function (k, j) { var b = m * (0.26 - j * 0.07); g.moveTo(-b, -m * k - b * 0.62); g.lineTo(0, -m * k); g.lineTo(b, -m * k - b * 0.62); });
        g.stroke();
      }
    } else {
      var gr = g.createRadialGradient(m, m, 0, m, m, m), a = light ? "150,180,208" : "255,255,255";
      gr.addColorStop(0, "rgba(" + a + ",.95)"); gr.addColorStop(0.35, "rgba(" + a + ",.6)"); gr.addColorStop(1, "rgba(" + a + ",0)");
      g.fillStyle = gr; g.fillRect(0, 0, d, d);
    }
    return c;
  }
  function Snow(cv, o) {
    var len = o.shape && o.shape.len ? -1 : 1;
    var ctx = cv.getContext("2d"), W, H, flakes = [], raf = 0, last = 0, t = 0, until = 0, wind = 0;
    var shapes = o.shape && (o.colors || ["#ffd15c"]).map(function (c, i) { return shape(o.shape, c, i); });
    var dots = [2, 3.4, 5.6].map(function (s) { return sprite(s, o.light); }), crys = sprite(8, o.light, true);
    var cham = 0, khung = 0;
    function size() {
      var dpr = Math.min(devicePixelRatio || 1, o.fill ? 2 : 1.25);
      W = o.w ? o.w() : innerWidth; H = o.h ? o.h() : innerHeight;
      cv.width = W * dpr; cv.height = H * dpr; ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    }
    function make(y) {
      if (shapes) return { x: Math.random() * (W + 80) - 40, y: y, s: o.shape.size ? o.shape.size[0] + Math.random() * (o.shape.size[1] - o.shape.size[0]) : o.shape === "petal" ? 9 + Math.random() * 7 : 8 + Math.random() * 6, img: shapes[Math.floor(Math.random() * shapes.length)],
        v: 22 + Math.random() * 20, a: 0.95, ph: Math.random() * 6.28, sw: 14 + Math.random() * 20, k: 0.9, rot: o.shape.spin === 0 ? 0 : (Math.random() - 0.5) * (o.shape.spin || 1.6) || 0.4, flip: o.shape === "petal" };
      var z = Math.random(), layer = z < 0.5 ? 0 : z < 0.87 ? 1 : 2, cr = o.crystals && layer === 1 && Math.random() < 0.28;
      return { x: Math.random() * (W + 80) - 40, y: y, s: cr ? 13 + Math.random() * 6 : [5, 8, 15][layer] * (0.8 + Math.random() * 0.5),
        img: cr ? crys : dots[layer], v: [17, 30, 50][layer] * (0.85 + Math.random() * 0.4), a: [0.75, 0.9, 0.42][layer], ph: Math.random() * 6.28, sw: 6 + Math.random() * 14, k: 0.4 + layer * 0.5, rot: cr ? (Math.random() - 0.5) * 0.7 : 0 };
    }
    function frame(now) {
      if (!o.fill && last && khung < 60) { khung++; if (now - last > 30) cham++; if (khung === 30 && cham > 12) { flakes = []; ctx.clearRect(0, 0, W, H); raf = 0; return; } }
      var dt = Math.min(now - (last || now), 50) / 1000; last = now; t += dt;
      var stop = until && now > until;
      wind = Math.sin(t * 0.21) * 13 + Math.sin(t * 0.083) * 9;
      ctx.clearRect(0, 0, W, H);
      flakes = flakes.filter(function (q) {
        q.y += q.v * dt * len; q.x += wind * q.k * dt;
        if (len > 0 ? q.y > H + 20 : q.y < -20) { if (stop) return false; var nw = make(len > 0 ? -20 : H + 20); for (var k in nw) q[k] = nw[k]; }
        var x = q.x + Math.sin(t * 0.7 + q.ph) * q.sw;
        ctx.globalAlpha = q.a;
        if (q.rot) { ctx.save(); ctx.translate(x, q.y); ctx.rotate(q.ph + t * q.rot); if (q.flip) ctx.scale(1, 0.45 + 0.55 * Math.abs(Math.cos(t * 1.3 + q.ph))); ctx.drawImage(q.img, -q.s / 2, -q.s / 2, q.s, q.s); ctx.restore(); }
        else ctx.drawImage(q.img, x - q.s / 2, q.y - q.s / 2, q.s, q.s);
        return true;
      });
      if (flakes.length && cv.isConnected) raf = requestAnimationFrame(frame); else { raf = 0; ctx.clearRect(0, 0, W, H); }
    }
    this.start = function (ms) {
      if (reduce) return;
      size(); until = ms ? performance.now() + ms : 0; last = 0;
      while (flakes.length < o.count()) flakes.push(make(o.fill ? Math.random() * H : len > 0 ? Math.random() * H * 0.8 - H * 0.45 : H * 0.65 + Math.random() * H * 0.8));
      if (!raf) raf = requestAnimationFrame(frame);
    };
    this.size = size;
    this.stop = function () { cancelAnimationFrame(raf); raf = 0; flakes = []; ctx.clearRect(0, 0, W || 0, H || 0); };
  }

  function Fire(cv, o) { // pháo hoa: vài chùm rồi dừng
    var ctx = cv.getContext("2d"), W, H, ps = [], raf = 0, last = 0, next = 0, until = 0;
    function size() { var dpr = Math.min(devicePixelRatio || 1, 2); W = o.w ? o.w() : innerWidth; H = o.h ? o.h() : innerHeight; cv.width = W * dpr; cv.height = H * dpr; ctx.setTransform(dpr, 0, 0, dpr, 0, 0); }
    function boom() {
      var x = W * (0.12 + Math.random() * 0.76), y = H * (0.12 + Math.random() * 0.24), c = o.colors[Math.floor(Math.random() * o.colors.length)], c2 = o.colors[Math.floor(Math.random() * o.colors.length)], n = W < 640 ? 34 : 54, sp = (W < 640 ? 88 : 135) * (0.75 + Math.random() * 0.5);
      for (var i = 0; i < n; i++) { var a = i / n * 6.283, v = sp * (i % 3 ? 1 : 0.58) * (0.92 + Math.random() * 0.16); ps.push({ x: x, y: y, vx: Math.cos(a) * v, vy: Math.sin(a) * v, c: i % 3 ? c : c2, l: 1 }); }
    }
    function frame(now) {
      var dt = Math.min(now - (last || now), 50) / 1000; last = now;
      if (now >= next && (!until || now < until)) { boom(); next = now + 750 + Math.random() * 700; }
      ctx.clearRect(0, 0, W, H); ctx.lineCap = "round"; ctx.lineWidth = 2;
      ps = ps.filter(function (p) {
        p.l -= dt / 1.9; if (p.l <= 0) return false;
        var q = Math.pow(0.2, dt); p.vx *= q; p.vy = p.vy * q + 26 * dt; p.x += p.vx * dt; p.y += p.vy * dt;
        ctx.globalAlpha = Math.min(1, p.l * 1.6); ctx.strokeStyle = p.c; ctx.beginPath(); ctx.moveTo(p.x, p.y); ctx.lineTo(p.x - p.vx * 0.09, p.y - p.vy * 0.09); ctx.stroke(); return true;
      });
      if ((ps.length || !until || now < until) && cv.isConnected) raf = requestAnimationFrame(frame); else { raf = 0; ctx.clearRect(0, 0, W, H); }
    }
    this.start = function (ms) { if (reduce) return; size(); last = 0; next = 0; until = ms ? performance.now() + Math.min(ms, 9000) : 0; if (!raf) raf = requestAnimationFrame(frame); };
    this.size = size;
    this.stop = function () { cancelAnimationFrame(raf); raf = 0; ps = []; ctx.clearRect(0, 0, W || 0, H || 0); };
  }
  function makeFall(cv, o) {
    if (!ev.fall || ev.fall === "none") return { start: function () {}, stop: function () {}, size: function () {} };
    if (ev.fall === "fire") { o.colors = ev.colors; return new Fire(cv, o); }
    if (ev.fall !== "snow") { o.shape = ev.fall; o.colors = ev.colors; var c = o.count; o.count = function () { return Math.round(c() * 0.55); }; }
    return new Snow(cv, o);
  }

  /* ---------- Quả châu và thiệp ---------- */
  function bauble() {
    return "<svg viewBox='0 0 46 58' aria-hidden='true'><defs><radialGradient id='nb' cx='.36' cy='.32' r='.8'><stop offset='0' stop-color='#f0626a'/><stop offset='.4' stop-color='#bf1f2e'/><stop offset='1' stop-color='#6d0d18'/></radialGradient><clipPath id='nc'><circle cx='23' cy='36' r='19'/></clipPath></defs>" +
      "<path d='M23 9.5c-3.4 0-4-5.6 0-5.6s3.400 5.600 0 5.600' fill='none' stroke='#b98a34' stroke-width='1.7'/><rect x='17.500' y='10' width='11' height='8' rx='1.500' fill='#e2b557'/><path d='M20.500 10v8M23 10v8M25.500 10v8' stroke='#a87a28' stroke-width='.8'/>" +
      "<circle cx='23' cy='36' r='19' fill='url(#nb)'/><g clip-path='url(#nc)'><path d='M2 33q21 9 42 0M2 41q21 9 42 0' fill='none' stroke='#f4cf7c' stroke-width='1.500'/><path d='M4.500 38.200l4 2.700 4.200-1.300 3.900 3 4.300-1 2.100 1.800 2.100-1.800 4.300 1 3.900-3 4.200 1.300 4-2.700' fill='none' stroke='#fff0cd' stroke-width='1.200' stroke-linejoin='round'/></g>" +
      "<ellipse cx='15.500' cy='27.500' rx='4.200' ry='2.600' transform='rotate(-38 15.500 27.500)' fill='#fff' opacity='.55'/></svg>";
  }

  // Nhà thờ Lớn Hà Nội đêm Noel.
  function scene() {
    var rand = rng(1886), stars = "", win = "", lights = "", i;
    for (i = 0; i < 46; i++) stars += "<circle cx='" + f(rand() * 380) + "' cy='" + f(rand() * 170) + "' r='" + f(0.5 + rand() * 0.9) + "' opacity='" + f(0.3 + rand() * 0.6) + "'/>";
    function arch(x, y, w, h, c) { return "<path class='w' style='--p:-" + Math.round(rand() * 4000) + "ms' d='M" + x + " " + (y + h) + "v-" + (h - w * 0.8) + "q0-" + w * 0.55 + " " + w / 2 + "-" + w * 0.8 + "q" + w / 2 + " " + w * 0.25 + " " + w / 2 + " " + w * 0.8 + "v" + (h - w * 0.8) + "z' fill='" + (c || "#ffd27a") + "'/>"; }
    function tower(x) {
      var s = "<path d='M" + x + " 300V118h56v182z' fill='#5d6f74'/><path d='M" + (x + 40) + " 300V118h16v182z' fill='#4a5b61'/>";
      s += "<path d='M" + (x - 4) + " 122h64v-7h-64zM" + (x - 3) + " 168h62v-5h-62zM" + (x - 3) + " 222h62v-5h-62z' fill='#74868a'/>";
      s += "<path d='M" + (x - 2) + " 115v-13h7v13zM" + (x + 51) + " 115v-13h7v13z' fill='#74868a'/><path d='M" + (x + 6) + " 115v-6h44v6z' fill='#5d6f74'/>";
      s += "<path d='M" + (x + 28) + " 109V87M" + (x + 22) + " 94h12' stroke='#d9c48e' stroke-width='2.200'/>";
      s += "<path d='M" + (x - 4) + " 115q8-5 16-2.500t18-1.500 16 1 18 .5v3h-68z' fill='#eef5f8'/>";
      win += arch(x + 9, 130, 15, 30) + arch(x + 31, 130, 15, 30) + arch(x + 9, 178, 15, 34, "#ffc963") + arch(x + 31, 178, 15, 34, "#ffc963") + arch(x + 18, 240, 20, 42, "#ffb950");
      return s;
    }
    var body = "<path d='M160 300V176l30-34 30 34v124z' fill='#67797d'/><path d='M157 178l33-38 33 38-4 3-29-33-29 33z' fill='#eef5f8'/><path d='M190 140v-24M182.500 124h15' stroke='#e6cf95' stroke-width='2.600'/>";
    win += arch(178, 246, 24, 54, "#ffbf57");
    var rose = "<circle cx='190' cy='205' r='15' fill='#46575d'/><circle class='w' cx='190' cy='205' r='12' fill='#ffd98c'/>";
    for (i = 0; i < 8; i++) rose += "<path d='M190 205l" + f(Math.cos(i * 0.785) * 12) + " " + f(Math.sin(i * 0.785) * 12) + "' stroke='#7b5a26' stroke-width='1.100'/>";
    rose += "<circle cx='190' cy='205' r='3.400' fill='#c9303a'/>";
    var cols = ["#ffd27a", "#ff8a6b", "#ffe9b8", "#8fd0a5"];
    for (i = 0; i <= 26; i++) { var t = i / 26, x = t * 380, y = 62 + Math.sin(t * Math.PI * 2 + 0.2) * -9 + 26 * 4 * ((t * 2) % 1) * (1 - (t * 2) % 1); lights += "<circle class='w' style='--p:-" + (i * 377) % 4000 + "ms' cx='" + f(x) + "' cy='" + f(y + 4) + "' r='2.600' fill='" + cols[i % 4] + "'/>"; }
    var wire = "M0 62"; for (i = 1; i <= 60; i++) { var u = i / 60; wire += "L" + f(u * 380) + " " + f(62 + Math.sin(u * Math.PI * 2 + 0.2) * -9 + 26 * 4 * ((u * 2) % 1) * (1 - (u * 2) % 1)); }
    function pine(x, b, h, c1, c2) { var s = ""; for (var k = 0; k < 4; k++) { var w = h * (0.16 + k * 0.075), top = b - h + k * h * 0.2; s += "<path d='M" + x + " " + f(top) + "l" + f(w) + " " + f(h * 0.33) + "q-" + f(w) + " " + f(h * 0.07) + "-" + f(2 * w) + " 0z' fill='" + (k % 2 ? c2 : c1) + "'/>"; } return s; }
    var tree = pine(318, 324, 118, "#1f5b3e", "#174a32"), deco = "", tc = [[318, 236], [309, 254], [327, 262], [303, 277], [320, 281], [337, 284], [296, 302], [313, 305], [331, 307], [344, 303]];
    tc.forEach(function (p, i) { deco += "<circle class='w' style='--p:-" + i * 410 + "ms' cx='" + p[0] + "' cy='" + p[1] + "' r='2.700' fill='" + ["#ffd27a", "#ef5a54", "#ffe9b8"][i % 3] + "'/>"; });
    deco += "<path d='M318 194l3 7.500 8 .6-6.100 5.200 2 7.800-6.900-4.300-6.900 4.300 2-7.800-6.100-5.200 8-.6z' fill='#ffdc86'/>";
    function person(x, y, c, k) { return "<path d='M" + x + " " + y + "c-4 0-6 3-6.500 9l-1 10h15l-1-10c-.5-6-2.500-9-6.500-9z' fill='" + c + "'/><circle cx='" + x + "' cy='" + (y - 3.500) + "' r='4' fill='#e9c6a2'/><path d='M" + (x - 4.500) + " " + (y - 4.500) + "q4.500-7.500 9 0z' fill='" + k + "'/>"; }
    return "<svg viewBox='0 0 380 360' role='img' aria-label='Nhà thờ Lớn Hà Nội sáng đèn trong đêm Giáng sinh'><defs><linearGradient id='sk' x1='0' y1='0' x2='0' y2='1'><stop offset='0' stop-color='#0b2136'/><stop offset='.62' stop-color='#24506a'/><stop offset='1' stop-color='#d99a62'/></linearGradient><radialGradient id='ha'><stop offset='0' stop-color='#ffcf7d' stop-opacity='.55'/><stop offset='1' stop-color='#ffcf7d' stop-opacity='0'/></radialGradient></defs>" +
      "<path d='M0 0h380v360H0z' fill='url(#sk)'/><g fill='#fff4d6'>" + stars + "</g><ellipse cx='190' cy='268' rx='190' ry='120' fill='url(#ha)'/>" +
      "<path d='M0 300v-58h30v-14h34v22h26v50zM290 300v-50h26v-18h30v12h34v56z' fill='#1b3a4b'/><g fill='#f2bd66' opacity='.75'><path d='M10 254h7v9h-7zM40 240h7v9h-7zM40 262h7v9h-7zM70 262h7v9h-7zM324 246h7v9h-7zM354 258h7v9h-7z'/></g>" +
      tower(104) + tower(220) + body + win + rose +
      "<path d='" + wire + "' fill='none' stroke='#0a1a26' stroke-width='1.300'/>" + lights + tree + deco +
      "<path d='M0 304q60-13 120-4t130-2 130-3v65H0z' fill='#dbe9f1'/><path d='M0 324q70-14 150-5t230-7v48H0z' fill='#f7fbfd'/>" +
      person(82, 306, "#a8242f", "#7c1620") + person(98, 311, "#2f6b52", "#e4eef2") + person(150, 316, "#d9983a", "#a8242f") + "</svg>";
  }

  // Dùng phông của chính trang (đã đủ dấu tiếng Việt), để không bị vá chữ từ phông khác.
  function fontOf(q) { var e = null; try { e = document.querySelector(q); } catch (x) {} return getComputedStyle(e || document.body).fontFamily + ",system-ui,-apple-system,'Segoe UI',Roboto,'Noto Sans',Arial,sans-serif"; }
  function openCard() {
    if (card) return;
    lastFocus = document.activeElement;
    var en = /^en/i.test(document.documentElement.lang || "");
    var T = txt(en); T.a = (ev.nut || FALL[ev.fall] || ["", ""])[en ? 1 : 0]; T.b = en ? "Turn decorations off" : "Tắt trang trí"; T.c = en ? "Close" : "Đóng";
    if (opt.greeting) T.p = opt.greeting;
    card = el("div", { "class": "v" }, root);
    var box = el("div", { "class": "c", role: "dialog", "aria-modal": "true", "aria-labelledby": "nh" }, card);
    box.style.setProperty("--fh", ev.font || fontOf("h1,h2")); box.style.setProperty("--fb", ev.fontNho || fontOf("body"));
    box.style.setProperty("--bg", ev.card[0]); box.style.setProperty("--tx", ev.card[1]);
    if (ev.nutMau) { box.style.setProperty("--b", ev.nutMau[0]); box.style.setProperty("--bt", ev.nutMau[1]); }
    box.innerHTML = ev.scene(L) + "<canvas aria-hidden='true'></canvas><div class='t'><h2 id='nh'></h2><p></p><div class='r'><button class='p' type='button'></button><button class='q' type='button'></button></div></div><button class='x' type='button'>×</button>";
    var q = function (s) { return box.querySelector(s); };
    q("h2").textContent = T.h; q("p").textContent = T.p; q(".p").textContent = T.a; q(".q").textContent = T.b; q(".x").setAttribute("aria-label", T.c); if (!T.a) q(".p").remove();
    var cv = q("canvas"), pic = q("svg"); pic.setAttribute("preserveAspectRatio", "xMidYMax slice"); var fall = makeFall(cv, { light: false, crystals: false, fill: true, count: function () { return 46; }, w: function () { return pic.clientWidth || 380; }, h: function () { return pic.clientHeight || 360; } });
    cv.style.height = (pic.getBoundingClientRect().height || 360) + "px";
    fall.start(0);
    if (T.a) q(".p").onclick = function () { closeCard(); snow.start(innerWidth < 640 ? 20000 : 45000); lops.forEach(function (q) { if (q.o.kieu === "bay") bay(q, 300); }); };
    q(".q").onclick = function () { store.set(OFF_KEY, seasonId()); closeCard(); unmount(); };
    q(".x").onclick = closeCard;
    card.onclick = function (e) { if (e.target === card) closeCard(); };
    card.onkeydown = function (e) {
      e.stopPropagation();
      if (e.key === "Escape") return closeCard();
      if (e.key !== "Tab") return;
      var b = box.querySelectorAll("button"), first = b[0], end = b[b.length - 1], cur = root.activeElement;
      if (e.shiftKey && cur === first) { e.preventDefault(); end.focus(); } else if (!e.shiftKey && cur === end) { e.preventDefault(); first.focus(); }
    };
    (q(".p") || q(".q")).focus();
  }
  function closeCard() {
    if (!card) return;
    card.remove(); card = null;
    if (orn && orn.isConnected) orn.focus({ preventScroll: true }); else if (lastFocus && lastFocus.focus) lastFocus.focus({ preventScroll: true });
  }
  function seasonId() { var d = today(); return ev.id + "-" + (ev.id === "noel" && d.m === 1 ? d.y - 1 : d.y); }

  /* ---------- Quả châu tự tránh thanh nút, nút nổi và menu có sẵn ---------- */
  function blocker(r) {
    var pts = [[0.5, 0.5], [0.02, 0.02], [0.5, 0.02], [0.98, 0.02], [0.02, 0.5], [0.98, 0.5], [0.02, 0.98], [0.5, 0.98], [0.98, 0.98]];
    var shell = document.documentElement.scrollHeight <= innerHeight + 2; // trang kiểu ứng dụng: nội dung không cuộn đi được
    for (var i = 0; i < pts.length; i++) {
      var x = r.left + r.width * pts[i][0], y = r.top + r.height * pts[i][1], l = document.elementsFromPoint(x, y);
      for (var j = 0; j < l.length; j++) {
        var e = l[j]; if (e === host || e === document.body || e === document.documentElement) continue;
        var b = e.getBoundingClientRect(), p = getComputedStyle(e).position;
        if (!b.width || !b.height) { var n = e.shadowRoot && e.shadowRoot.elementFromPoint(x, y); if (n && n !== e) return n.getBoundingClientRect(); } // nút nổi nằm trong shadow DOM
        if (b.width > innerWidth * 0.95 && b.height > innerHeight * 0.9) continue;
        if (p === "fixed" || p === "sticky" || shell && e.matches("a,button,input,textarea,select,[role=button],[contenteditable=true]")) return b;
      }
    }
    // Nút đang tắt thường có pointer-events:none nên elementsFromPoint không thấy.
    var off = shell ? document.querySelectorAll("button:disabled,input:disabled,textarea:disabled") : [];
    for (var m = 0; m < off.length; m++) {
      var d = off[m].getBoundingClientRect();
      if (d.width && d.left < r.left + r.width && d.right > r.left && d.top < r.top + r.height && d.bottom > r.top) return d;
    }
    return null;
  }
  function home() { var l = orn.offsetLeft, t = orn.offsetTop, w = orn.offsetWidth, h = orn.offsetHeight; return { left: l, top: t, width: w, height: h }; } // vị trí khi chưa nép
  // Đang nằm trên nút, ô chọn hay liên kết của trang thì nép vào mép; điện thoại thì nép sau vài giây.
  function tuck() {
    var r = home(), busy = innerWidth <= 640 && Date.now() - born > 7000;
    for (var i = 0; i < 6 && !busy; i++) busy = document.elementsFromPoint(r.left + r.width * (i % 2 ? 0.85 : 0.15), r.top + r.height * (0.1 + 0.4 * (i >> 1))).some(function (e) { return e !== host && e.matches("a,button,input,label,select,textarea,summary,[role=button],[role=checkbox],[contenteditable=true]"); });
    if (!busy) busy = !!che(r.left, r.top, r.width, r.height, null);
    orn.classList.toggle("nep", busy);
  }
  function placeOrn() {
    if (!orn || card) return;
    if (!blocker(home())) return tuck();
    var pref = opt.corner === "right" ? "right" : "left", base = innerWidth <= 640 ? 10 : 14;
    var sides = [pref, pref === "left" ? "right" : "left"];
    function put(side, lift) { orn.className = "o " + side; orn.style.bottom = lift + "px"; return blocker(home()); }
    for (var i = 0; i < 2; i++) {
      var b = put(sides[i], base);
      if (!b) return tuck();
      // Thanh ngang ở đáy: đặt ngay phía trên thanh.
      if (b.width > innerWidth * 0.6 && b.height < innerHeight * 0.3 && !put(sides[i], innerHeight - b.top + 8)) return tuck();
    }
    for (var k = 0; k < 2; k++) for (var y = base + 60; y < innerHeight * 0.45; y += 30) if (!put(sides[k], y)) return tuck();
    orn.style.display = "none"; // không còn chỗ trống thì thôi
  }

  /* ---------- Gắn và gỡ ---------- */
  var ticking = false;
  var dung = 0;
  function onMove() {
    if (!host) return; dong = Date.now();
    if (!ticking) { ticking = true; requestAnimationFrame(function () { ticking = false; if (host) placeGarland(); }); }
    clearTimeout(dung); dung = setTimeout(function () { if (host) { placeGarland(true); placeOrn(); } }, 160); // cuộn xong mới dò kỹ
  }
  function onResize() { if (!host) return; if (snow) snow.size(); lops.forEach(function (q) { if (q.o.kieu !== "bay") q.key = ""; }); if (orn) { orn.style.display = orn.style.bottom = ""; orn.className = "o " + (opt.corner === "right" ? "right" : "left"); } onMove(); }

  function mount() {
    if (host) return;
    host = el("div", { id: "le-hoi-root" });
    host.style.cssText = "position:fixed;left:0;top:0;width:0;height:0;z-index:" + (parseInt(opt.z, 10) || 60);
    root = host.attachShadow({ mode: "open" });
    // adoptedStyleSheets không bị CSP style-src chặn.
    try { var sh = new CSSStyleSheet(); sh.replaceSync(CSS + (ev.css || "")); root.adoptedStyleSheets = [sh]; } catch (e) { el("style", {}, root).textContent = CSS + (ev.css || ""); }
    snowCv = el("canvas", { "class": ev.fall && ev.fall.len ? "s len" : "s", "aria-hidden": "true" }, root);
    if (opt.corner !== "none") {
      orn = el("button", { "class": "o " + (opt.corner === "right" ? "right" : "left"), type: "button" }, root);
      orn.innerHTML = (ev.orn || ev.orn0 || bauble)(L);
      var en = /^en/i.test(document.documentElement.lang || ""), name = (en ? "Open card: " + txt(1).h : "Mở thiệp: " + txt(0).h);
      orn.setAttribute("aria-label", name); orn.title = name;
      orn.onclick = openCard; born = Date.now();
    }
    document.body.appendChild(host);
    lastKey = ""; headerEl = null; if (!born) born = Date.now(); buildLops(); placeGarland(true);
    snow = makeFall(snowCv, { light: lightPage(), crystals: true, count: function () { return innerWidth < 640 ? 20 : Math.min(58, Math.round(innerWidth / 25)); } });
    if (!yeu) snow.start(lanDau || force ? (innerWidth < 640 ? 7000 : 15000) : (innerWidth < 640 ? 3000 : 6000));
  }
  function unmount() { trang(false); if (!host) return; closeCard(); if (snow) snow.stop(); host.remove(); host = root = garland = orn = snow = null; lops = []; born = 0; }
  // Sau 25 giây mọi chuyển động dừng hẳn, trang không còn phải vẽ lại vì trang trí.
  function nghi() { if (snowCv) snowCv.style.display = "none"; if (garland) garland.classList.add("yen"); lops.forEach(function (q) { if (q.o.kieu !== "bay") q.n.classList.add("yen"); }); }
  // Trang đứng yên thì gần như không làm gì: chỉ dò lại sau khi người dùng bấm, gõ, cuộn, hoặc mỗi 6 giây.
  var dong = 0, nhip = 0, henHop = 0; function chamVao() { dong = Date.now(); clearTimeout(henHop); henHop = setTimeout(function () { hopThoai(); setTimeout(hopThoai, 350); }, 60); }
  // Trang đang mở hộp thoại thì giấu hết trang trí. Chỉ tính hộp thoại chặn trang; thanh cookie hay ô nổi thường trực không tính.
  function hopThoai() {
    if (!host) return; var mo = false, ds = document.querySelectorAll("dialog[open],[aria-modal=true],[role=dialog][data-state=open],[role=alertdialog]");
    for (var i = 0; i < ds.length && !mo; i++) { var b = ds[i].getBoundingClientRect(); if (b.width > 40 && b.height > 40 && b.bottom > 0 && b.right > 0 && b.top < innerHeight && b.left < innerWidth && getComputedStyle(ds[i]).visibility !== "hidden" && getComputedStyle(ds[i]).opacity !== "0" && !(ds[i].matches("dialog:not(:modal)"))) mo = true; }
    host.style.visibility = mo ? "hidden" : "";
  }
  function sync() {
    if (document.hidden) return; hopThoai();
    if (host && host.isConnected && Date.now() - born > 9000 && Date.now() - dong > 4000 && ++nhip % 5) return;
    var now = pick(); if (now !== ev) { unmount(); ev = now; }
    if (!ev) return;
    var off = store.get(OFF_KEY) === seasonId() && !force;
    if (off || !allowed()) unmount(); else { trang(true); if (!host || !host.isConnected) { host = null; mount(); } else placeGarland(true); placeOrn(); if (host && Date.now() - born > 25000) nghi(); }
  }

  function boot() {
    custom();
    sync();
    addEventListener("scroll", onMove, { passive: true, capture: true });
    addEventListener("resize", onResize);
    ["pointerdown", "keydown", "popstate"].forEach(function (k) { addEventListener(k, chamVao, { passive: true, capture: true }); });
    document.addEventListener("fullscreenchange", sync);
    // Trang SPA đổi đường dẫn hoặc vẽ lại thanh đầu trang mà không tải lại.
    setInterval(sync, 1200);
  }
  // Chờ trang ổn định để không tranh lúc tải và không đụng hydration.
  if (!pick() && !force) return;
  function ready() { (window.requestIdleCallback || function (g) { setTimeout(g, 200); })(boot, { timeout: 1500 }); }
  // Đổi màu sớm để trang không nháy từ màu gốc sang màu lễ.
  function som() { custom(); ev = pick(); if (!ev || (store.get(OFF_KEY) === seasonId() && !force) || !allowed()) return; trang(true); }
  if (document.readyState === "loading") addEventListener("DOMContentLoaded", som); else som();
  if (document.readyState === "complete") ready(); else addEventListener("load", ready);
})();
