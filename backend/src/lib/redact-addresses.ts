import type { Response } from "express"

/** Địa chỉ IP mạng nội bộ (RFC1918) kèm cổng tuỳ chọn — không được lộ cho người dùng không phải quản trị viên. */
const PRIVATE_IP_RE = /\b(?:10\.\d{1,3}|192\.168|172\.(?:1[6-9]|2\d|3[01]))\.\d{1,3}\.\d{1,3}(?::\d{2,5})?\b/g

/** Bọc res.json: che IP nội bộ trong phản hồi JSON cho người không phải quản trị viên (health / upstream-health / lỗi proxy…). */
export function redactInternalAddresses(res: Response): void {
  const origJson = res.json.bind(res)
  res.json = ((body?: unknown) => {
    try {
      const text = JSON.stringify(body)
      if (typeof text === "string" && PRIVATE_IP_RE.test(text)) {
        PRIVATE_IP_RE.lastIndex = 0
        return origJson(JSON.parse(text.replace(PRIVATE_IP_RE, "[internal]")))
      }
      PRIVATE_IP_RE.lastIndex = 0
    } catch {
      PRIVATE_IP_RE.lastIndex = 0
    }
    return origJson(body)
  }) as Response["json"]
}
