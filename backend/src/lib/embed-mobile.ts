/**
 * iPhone tự phóng to trang khi chạm vào ô nhập có chữ nhỏ hơn 16px, và không thu lại. Nhiều ứng dụng nhúng dùng chữ 12-14px,
 * nên Portal chèn một quy tắc chung vào HTML của chúng thay vì sửa từng ứng dụng. Chỉ áp cho màn cảm ứng hẹp.
 */
const MOBILE_FIELD_STYLE =
  "<style data-portal-mobile>@media (max-width:767px) and (pointer:coarse){" +
  "input:not([type=checkbox]):not([type=radio]):not([type=range]):not([type=color]),select,textarea{font-size:16px!important}}</style>"

export function injectMobileFieldStyle(html: string): string {
  if (html.includes("data-portal-mobile") || !html.includes("</head>")) return html
  return html.replace("</head>", () => MOBILE_FIELD_STYLE + "</head>")
}
