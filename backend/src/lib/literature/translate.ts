/**
 * Truy vấn tiếng Việt → từ khoá tiếng Anh (bằng LLM đang cấu hình của hệ thống: Admin → Central).
 * Không có LLM hoặc lỗi → trả null (dùng nguyên truy vấn). Bản dịch được cache 30 ngày.
 * Chỉ gửi CHÍNH truy vấn tìm kiếm tới LLM (không gửi thông tin người dùng).
 */
import OpenAI from "openai"
import { getCentralLlmCredentials, llmExtraBody } from "../central-agent-config"
import { hasCjk, stripCjk } from "../llm-guard"
import { makeCacheKey, normalizeQueryForCache, pgCache, TRANSLATE_TTL_MS, type LitCache } from "./cache"
import { foldText } from "./normalize"

const VI_DIACRITICS = /[ăâđêôơưàáạảãằắặẳẵầấậẩẫèéẹẻẽềếệểễìíịỉĩòóọỏõồốộổỗờớợởỡùúụủũừứựửữỳýỵỷỹ]/i
// Từ tiếng Việt không dấu thường gặp trong truy vấn gõ nhanh ("anh huong cua ...").
const VI_PLAIN_WORDS = /\b(anh huong|cua|nghien cuu|tong quan|phuong phap|giao duc|sinh vien|doanh nghiep|kinh te|thuc nghiem|mo hinh|cac yeu to|thai do|hanh vi)\b/

export function looksVietnamese(q: string): boolean {
  if (!q) return false
  if (VI_DIACRITICS.test(q)) return true
  return VI_PLAIN_WORDS.test(foldText(q))
}

export const TRANSLATE_SYSTEM =
  "Bạn là công cụ chuyển truy vấn tìm kiếm học thuật tiếng Việt sang từ khoá tiếng Anh dùng để tìm bài báo khoa học. " +
  "Chỉ trả về MỘT dòng gồm 3-10 từ khoá tiếng Anh (thuật ngữ học thuật chuẩn), không giải thích, không dấu ngoặc kép, không đánh số."

export function cleanTranslation(raw: string, original: string): string | null {
  let s = (raw || "").replace(/<think>[\s\S]*?<\/think>/gi, " ")
  if (hasCjk(s) && !hasCjk(original)) s = stripCjk(s)
  s = s.split(/\r?\n/).map((l) => l.trim()).find(Boolean) ?? ""
  s = s.replace(/^(?:keywords?|translation|english|dịch|từ khoá)\s*[:：-]\s*/i, "").replace(/^["'“”`*\s]+|["'“”`*\s]+$/g, "").replace(/\s+/g, " ")
  if (s.length < 2 || s.length > 200) return null
  if (VI_DIACRITICS.test(s)) return null // vẫn còn tiếng Việt → coi như dịch không thành công
  if (normalizeQueryForCache(s) === normalizeQueryForCache(original)) return null
  return s
}

export type CompleteFn = (system: string, user: string) => Promise<string | null>

/** Gọi LLM đang cấu hình (cùng cơ chế /api/ai/complete). null nếu chưa cấu hình. */
export const completeWith = (opts: { maxTokens: number; timeoutMs: number }): CompleteFn => async (system, user) => {
  const cred = await getCentralLlmCredentials()
  if (!cred) return null
  const client = new OpenAI({
    apiKey: cred.apiKey,
    ...(cred.baseUrl ? { baseURL: cred.baseUrl } : {}),
    ...(cred.extraHeaders && Object.keys(cred.extraHeaders).length ? { defaultHeaders: cred.extraHeaders } : {}),
    timeout: opts.timeoutMs,
    maxRetries: 0,
  })
  const completion = await client.chat.completions.create({
    model: cred.model || "gpt-4o-mini",
    messages: [
      { role: "system", content: system },
      { role: "user", content: user },
    ],
    max_tokens: opts.maxTokens,
    temperature: 0,
    ...llmExtraBody(cred),
  } as any)
  return completion.choices?.[0]?.message?.content ?? null
}

export const defaultComplete: CompleteFn = completeWith({ maxTokens: 80, timeoutMs: 8000 })

export async function translateQuery(q: string, deps: { complete?: CompleteFn; cache?: LitCache } = {}): Promise<string | null> {
  const query = (q || "").trim()
  if (!looksVietnamese(query)) return null
  const cache = deps.cache ?? pgCache
  const key = makeCacheKey("translate", { q: normalizeQueryForCache(query) })
  const hit = await cache.get<{ t: string | null }>(key)
  if (hit) return hit.t
  try {
    const raw = await (deps.complete ?? defaultComplete)(TRANSLATE_SYSTEM, query)
    if (raw === null) return null // chưa cấu hình LLM: không cache để lần sau dùng được khi đã cấu hình
    const t = cleanTranslation(raw, query)
    await cache.set(key, "translate", { q: normalizeQueryForCache(query) }, { t }, t ? TRANSLATE_TTL_MS : 60 * 60 * 1000)
    return t
  } catch {
    return null
  }
}
