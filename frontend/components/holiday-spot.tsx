/**
 * Khoảng trống góc trên phải để bộ hình ngày lễ gắn hình vào (public/le-hoi-rieng). Ngoài dịp lễ thì không hiện gì.
 * Đặt cuối một khung có `relative`, sau nội dung, để le-hoi.js nhận ra chỗ này không bị vướng.
 * `wideOnly`: chỉ từ 1024px, dùng khi trên màn hẹp góc đó có chữ hoặc nút.
 */
export function HolidaySpot({ wideOnly = false }: { wideOnly?: boolean }) {
  return <span aria-hidden data-holiday-spot className={`absolute right-2 top-1 h-[92px] w-[84px] xl:right-5 xl:top-3 xl:h-44 xl:w-40 ${wideOnly ? "hidden lg:block" : "block"}`} />
}
