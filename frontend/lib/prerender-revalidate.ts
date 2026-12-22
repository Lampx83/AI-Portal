/**
 * Lúc build image không có backend, nên trang tĩnh dựng khi đó chỉ có nội dung mặc định. Cho bản đó hết hạn sau 1 giây:
 * lượt truy cập đầu tiên sau khi triển khai (thường là healthcheck) sẽ dựng lại với dữ liệu thật, thay vì chờ hết hạn thường.
 */
export function prerenderRevalidate(seconds: number, phase: string | undefined = process.env.NEXT_PHASE): number {
  return phase === "phase-production-build" ? 1 : seconds
}
