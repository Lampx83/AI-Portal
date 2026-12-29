/**
 * Trang trí ngày lễ: public/le-hoi.js tự bật và tự tắt theo ngày, người dùng tắt được trên thiệp.
 * Mỗi nơi triển khai chọn bộ hình riêng bằng PORTAL_HOLIDAY_SET (tên tệp trong public/le-hoi-rieng/, không có đuôi).
 * Để trống thì dùng bộ hình mặc định; "off" là tắt hẳn.
 */

/** Không trang trí trang quản trị, cài đặt, trang nhúng và công cụ cần tập trung (học bài, trắc nghiệm, nhập điểm). */
export const HOLIDAY_SKIP = "(^|/)(admin|setup|embed|assistant-embed|widget-embed|tools/hoclieu|tools/mbti-career-neu|tools/quy-doi)(/|$)"

export function holidayScripts(set: string | undefined = process.env.PORTAL_HOLIDAY_SET): string[] {
  const name = (set || "").trim().toLowerCase()
  if (name === "off") return []
  return /^[a-z0-9-]+$/.test(name) ? [`/le-hoi-rieng/${name}.js`, "/le-hoi.js"] : ["/le-hoi.js"]
}

/**
 * Màu trang theo dịp, gắn ngay trong <head> để lần vẽ đầu đã đúng màu lễ (le-hoi.js nạp sau, tự nó đổi màu thì trang nháy từ màu gốc).
 * Phải trùng khóa `trang` trong public/le-hoi-rieng/<bộ>.js; tests/holiday-early.test.ts chạy cả hai và báo lỗi nếu lệch.
 */
const HOLIDAY_COLORS: Record<string, Partial<Record<HolidayId, string>>> = {
  research: {
    noel: [
      ":root{--brand:#8a1a2b!important;--primary:351 68% 32%!important;--destructive:29 100% 27%}",
      ".dark{--brand:#a32a3c!important;--primary:351 59% 40%!important;--destructive:29 100% 30%}",
      "header.bg-brand{background-color:#6d1122}",
      ".dark .text-brand,.dark .text-primary{color:#f2a0aa}",
      ".text-red-600{color:#8a4300}",
      ".bg-red-600{background-color:#8a4300}",
      ".bg-red-600:hover{background-color:#6f3600}",
      ".dark .text-red-400,.dark .text-destructive{color:#f0a860}",
    ].join(""),
  },
  library: {
    noel: [
      ":root{--brand:#9c3226!important;--primary:6 61% 38%!important;--destructive:29 100% 27%}",
      ".dark{--brand:#8f2f25!important;--primary:10 53% 48%!important}",
      ".bg-red-600,.bg-red-700{background-color:#8a4300!important}",
      ":root:not(.dark) .text-red-500,:root:not(.dark) .text-red-600{color:#8a4300!important}",
      ".dark .text-red-400,.dark .text-red-500{color:#f0a45d!important}",
    ].join(""),
  },
  admissions: {
    noel: [
      ":root{--brand:#bb1e2d!important;--primary:354 72% 43%!important;--destructive:29 100% 27%}",
      ".dark{--brand:#b8323f!important;--primary:354 57% 46%!important;--destructive:29 100% 30%}",
      ".dark .text-brand,.dark .text-primary{color:#f5a3a8}",
      ".text-red-600{color:#8a4300}",
      ".bg-red-600{background-color:#8a4300}",
      ".bg-red-600:hover{background-color:#6f3600}",
      ".dark .text-red-400,.dark .text-destructive{color:#f0a860}",
    ].join(""),
  },
}

/** Lịch của le-hoi.js: khoảng cố định dạng tháng*100+ngày, hoặc số ngày quanh một ngày âm lịch. */
type HolidayId = "noel" | "tet" | "8-3" | "2-9" | "trung-thu" | "20-11"
const TET = ["2027-02-06", "2028-01-26", "2029-02-13", "2030-02-02", "2031-01-23", "2032-02-11", "2033-01-31", "2034-02-19", "2035-02-08", "2036-01-28"]
const RAM8 = ["2027-09-15", "2028-10-03", "2029-09-22", "2030-09-12", "2031-10-01", "2032-09-19", "2033-09-08", "2034-09-26", "2035-09-16", "2036-10-04"]
const HOLIDAY_DAYS: Record<HolidayId, [number, number, string[]?]> = {
  noel: [1215, 101],
  tet: [-7, 6, TET],
  "8-3": [304, 308],
  "2-9": [829, 902],
  "trung-thu": [-7, 0, RAM8],
  "20-11": [1114, 1120],
}

/** Danh sách trang bỏ qua mặc định của le-hoi.js. */
const SKIP_DEFAULT = "(^|/)(exams?|thi|vao-thi|phong-thi|lam-bai|quiz(zes)?|tests?|practice|luyen-tap|luyen-de|contests?|proctor(ing)?|embed|print|present|player|checkout|thanh-toan)(/|$)"

/** Đoạn mã nội tuyến đặt trong <head>; "" khi bộ hình không đổi màu. Điều kiện bật khớp le-hoi.js, sau đó nhường cho nó. */
export function holidayEarlyScript(set: string | undefined = process.env.PORTAL_HOLIDAY_SET, basePath = ""): string {
  const colors = HOLIDAY_COLORS[(set || "").trim().toLowerCase()]
  if (!colors) return ""
  const events = (Object.keys(HOLIDAY_DAYS) as HolidayId[]).filter((id) => colors[id]).map((id) => [id, colors[id], ...HOLIDAY_DAYS[id]])
  const v = (x: unknown) => JSON.stringify(x).replace(/</g, "\\u003c")
  return `(function(){try{
if(window.self!==window.top)return;
var p=location.pathname,q=(location.search.match(/[?&]le=([\\w-]+)/)||[])[1];
if(q==="0"||new RegExp(${v(SKIP_DEFAULT)},"i").test(p)||new RegExp(${v(HOLIDAY_SKIP)},"i").test(p))return;
var t=new Date(Date.now()+252e5),y=t.getUTCFullYear(),m=t.getUTCMonth()+1,k=m*100+t.getUTCDate(),n=Math.floor(t/864e5);
var e=${v(events)}.filter(function(e){var a=e[2],b=e[3];return q?e[0]===q:e[4]?e[4].some(function(s){var d=n-Date.parse(s)/864e5;return d>=a&&d<=b}):a<=b?k>=a&&k<=b:k>=a||k<=b})[0];
if(!e)return;
if(!q){var off=null;try{off=localStorage.getItem(${v(`le-hoi-off:${basePath}/`)})}catch(x){}if(off===e[0]+"-"+(e[0]==="noel"&&m===1?y-1:y))return}
var s=new CSSStyleSheet();s.replaceSync("@media screen{"+e[1]+"}");document.adoptedStyleSheets=[].concat.call([],[].slice.call(document.adoptedStyleSheets),[s]);
document.addEventListener("DOMContentLoaded",function(){setTimeout(function(){if(window.__leHoi)document.adoptedStyleSheets=[].filter.call(document.adoptedStyleSheets,function(x){return x!==s})},0)});
}catch(x){}})()`
}
