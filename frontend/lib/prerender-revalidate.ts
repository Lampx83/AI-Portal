/**
 * Lúc build image không có backend, nên trang tĩnh dựng khi đó chỉ có nội dung mặc định. Cho bản đó hết hạn sau 1 giây:
 * lượt truy cập đầu tiên sau khi triển khai (thường là healthcheck) sẽ dựng lại với dữ liệu thật, thay vì chờ hết hạn thường.
 */
export function prerenderRevalidate(seconds: number, phase: string | undefined = process.env.NEXT_PHASE): number {
  return phase === "phase-production-build" ? 1 : seconds
}

/** Trang dựng lúc backend chưa sẵn sàng chỉ được giữ chừng này giây. */
const RETRY_REVALIDATE = 5
const RETRY_TIMEOUT_MS = 500

type RenderFetch = (url: string, init: { next: { revalidate: number }; signal: AbortSignal }) => Promise<Response>

/**
 * GET từ backend khi dựng trang. Trả null khi backend lỗi hoặc không có dữ liệu.
 * Không kết nối được hoặc 5xx thì gọi lại một lần với thời gian giữ ngắn: Next lấy thời gian ngắn nhất trong các fetch
 * làm hạn của trang, nên trang dựng dở lúc backend đang khởi động sẽ được dựng lại sau vài giây chứ không giữ 5-10 phút.
 */
export async function fetchForRender(
  url: string,
  seconds: number,
  timeoutMs = 3000,
  doFetch: RenderFetch = (u, init) => fetch(u, init),
): Promise<Response | null> {
  const get = (revalidate: number, timeout: number) =>
    doFetch(url, { next: { revalidate: prerenderRevalidate(revalidate) }, signal: AbortSignal.timeout(timeout) }).catch(() => null)
  let res = await get(seconds, timeoutMs)
  if (!res || res.status >= 500) res = await get(RETRY_REVALIDATE, RETRY_TIMEOUT_MS)
  return res?.ok ? res : null
}
