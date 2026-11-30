/**
 * Cache tra cứu trong Postgres (ai_portal.literature_cache, migration 030). Mọi lỗi cache đều được nuốt: cache chỉ là tối ưu.
 * Khoá = băm sha256 của yêu cầu chuẩn hoá (truy vấn + nguồn + bộ lọc) → ổn định, không phụ thuộc thứ tự khoá JSON.
 */
import crypto from "crypto"
import { query } from "../db"

export const SEARCH_TTL_MS = 12 * 60 * 60 * 1000
export const TRANSLATE_TTL_MS = 30 * 24 * 60 * 60 * 1000
export const RECOMMEND_TTL_MS = 6 * 60 * 60 * 1000

export type CacheKind = "search" | "translate" | "recommend"

/** JSON ổn định: khoá đối tượng được sắp xếp, bỏ undefined. */
export function stableStringify(v: unknown): string {
  if (v === null || typeof v !== "object") return JSON.stringify(v === undefined ? null : v)
  if (Array.isArray(v)) return `[${v.map(stableStringify).join(",")}]`
  const o = v as Record<string, unknown>
  return `{${Object.keys(o)
    .filter((k) => o[k] !== undefined)
    .sort()
    .map((k) => `${JSON.stringify(k)}:${stableStringify(o[k])}`)
    .join(",")}}`
}

export function normalizeQueryForCache(q: string): string {
  return (q || "").normalize("NFC").trim().toLowerCase().replace(/\s+/g, " ")
}

export function makeCacheKey(kind: CacheKind, parts: unknown): string {
  return `${kind}:${crypto.createHash("sha256").update(stableStringify(parts)).digest("hex")}`
}

export interface LitCache {
  get<T = unknown>(key: string): Promise<T | null>
  set(key: string, kind: CacheKind, request: unknown, response: unknown, ttlMs: number): Promise<void>
}

export const pgCache: LitCache = {
  async get<T>(key: string): Promise<T | null> {
    try {
      const r = await query<{ response: T }>(`SELECT response FROM ai_portal.literature_cache WHERE cache_key = $1 AND expires_at > now() LIMIT 1`, [key])
      return r.rows[0]?.response ?? null
    } catch {
      return null
    }
  },
  async set(key, kind, request, response, ttlMs) {
    try {
      await query(
        `INSERT INTO ai_portal.literature_cache (cache_key, kind, request, response, fetched_at, expires_at)
         VALUES ($1, $2, $3::jsonb, $4::jsonb, now(), now() + ($5::bigint * interval '1 millisecond'))
         ON CONFLICT (cache_key) DO UPDATE
           SET kind = EXCLUDED.kind, request = EXCLUDED.request, response = EXCLUDED.response,
               fetched_at = now(), expires_at = EXCLUDED.expires_at`,
        [key, kind, JSON.stringify(request ?? {}), JSON.stringify(response ?? {}), Math.round(ttlMs)]
      )
    } catch {
      /* cache là tuỳ chọn */
    }
  },
}

export function memoryCache(): LitCache & { size(): number } {
  const m = new Map<string, { v: unknown; exp: number }>()
  return {
    async get<T>(key: string) {
      const h = m.get(key)
      return h && h.exp > Date.now() ? (h.v as T) : null
    },
    async set(key, _kind, _req, response, ttlMs) {
      m.set(key, { v: JSON.parse(JSON.stringify(response)), exp: Date.now() + ttlMs })
    },
    size: () => m.size,
  }
}

/** Dọn dòng hết hạn (không phải dữ liệu người dùng; gọi thỉnh thoảng). Trả số dòng đã bỏ. */
export async function purgeExpiredCache(): Promise<number> {
  try {
    const r = await query(`DELETE FROM ai_portal.literature_cache WHERE expires_at < now() - interval '1 day'`)
    return r.rowCount ?? 0
  } catch {
    return 0
  }
}

export async function cacheStats(): Promise<{ total: number; expired: number; byKind: Record<string, number> }> {
  try {
    const r = await query<{ kind: string; n: string; expired: string }>(
      `SELECT kind, count(*) AS n, count(*) FILTER (WHERE expires_at <= now()) AS expired FROM ai_portal.literature_cache GROUP BY kind`
    )
    const byKind: Record<string, number> = {}
    let total = 0
    let expired = 0
    for (const row of r.rows) {
      byKind[row.kind] = Number(row.n)
      total += Number(row.n)
      expired += Number(row.expired)
    }
    return { total, expired, byKind }
  } catch {
    return { total: 0, expired: 0, byKind: {} }
  }
}
