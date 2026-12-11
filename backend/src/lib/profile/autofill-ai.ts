/**
 * Chạy phần AI gợi ý của việc tự điền hồ sơ (dùng mô hình đang cấu hình ở Admin → Central) và lưu vào cột autofill.
 * Chỉ hỏi lại khi danh sách công trình đổi. Bỏ qua người đã tắt cá nhân hoá hoặc tắt mức 1.
 */
import OpenAI from "openai"
import { getCentralLlmCredentials, llmExtraBody } from "../central-agent-config"
import { query } from "../db"
import { suggestTopics, topicsHash, type TopicComplete } from "./autofill"
import type { ImportedProfile } from "./types"

const CONCURRENCY = 3
const MAX_CONSECUTIVE_ERRORS = 5
const TIMEOUT_MS = 45_000

export const defaultTopicComplete: TopicComplete = async (system, user) => {
  const cred = await getCentralLlmCredentials()
  if (!cred) return null
  const client = new OpenAI({
    apiKey: cred.apiKey,
    ...(cred.baseUrl ? { baseURL: cred.baseUrl } : {}),
    ...(cred.extraHeaders && Object.keys(cred.extraHeaders).length ? { defaultHeaders: cred.extraHeaders } : {}),
    timeout: TIMEOUT_MS,
    maxRetries: 1,
  })
  const completion = await client.chat.completions.create({
    model: cred.model || "gpt-4o-mini",
    messages: [
      { role: "system", content: system },
      { role: "user", content: user },
    ],
    max_tokens: 500,
    temperature: 0.1,
    ...llmExtraBody(cred),
  } as any)
  return completion.choices?.[0]?.message?.content ?? null
}

export interface TopicRefreshStats {
  asked: number
  saved: number
  errors: number
}

/** Cập nhật gợi ý cho giảng viên (tất cả, hoặc những người trong userIds). */
export async function refreshTopicSuggestions(userIds?: string[], complete: TopicComplete = defaultTopicComplete): Promise<TopicRefreshStats> {
  const stats: TopicRefreshStats = { asked: 0, saved: 0, errors: 0 }
  const r = await query<{ id: string; imported: ImportedProfile; hash: string | null }>(
    `SELECT p.user_id::text AS id, p.imported, p.autofill->>'hash' AS hash
       FROM ai_portal.user_research_profiles p
       JOIN ai_portal.users u ON u.id = p.user_id
      WHERE p.imported->>'role' = 'lecturer'
        AND ($1::uuid[] IS NULL OR p.user_id = ANY($1::uuid[]))
        AND COALESCE(u.settings_json->'ai'->>'personalization', 'true') <> 'false'
        AND COALESCE(u.settings_json->'personalization'->'levels'->>'identity', 'true') <> 'false'`,
    [userIds ?? null]
  )
  const todo = r.rows
    .map((x) => ({ ...x, next: topicsHash(x.imported) }))
    .filter((x) => x.next && x.next !== x.hash)
  let i = 0
  let consecutive = 0
  const worker = async () => {
    while (i < todo.length && consecutive < MAX_CONSECUTIVE_ERRORS) {
      const row = todo[i++]
      try {
        stats.asked++
        const values = await suggestTopics(row.imported, complete)
        consecutive = 0
        if (!values) continue
        await query(`UPDATE ai_portal.user_research_profiles SET autofill = $2::jsonb, updated_at = now() WHERE user_id = $1::uuid`, [
          row.id,
          JSON.stringify({ hash: row.next, values }),
        ])
        stats.saved++
      } catch (e) {
        stats.errors++
        consecutive++
        console.warn("[profile-autofill] gợi ý chủ đề lỗi:", (e as { code?: string })?.code || (e as Error)?.name || "unknown")
      }
    }
  }
  await Promise.all(Array.from({ length: CONCURRENCY }, worker))
  return stats
}

let running = false

/** Gọi không chặn (đồng bộ, đăng nhập). */
export function refreshTopicSuggestionsInBackground(userIds?: string[]): void {
  if (!userIds && running) return
  if (!userIds) running = true
  void refreshTopicSuggestions(userIds)
    .then((s) => {
      if (s.asked) console.log(`[profile-autofill] hỏi AI ${s.asked} hồ sơ, lưu ${s.saved}, lỗi ${s.errors}`)
    })
    .catch((e) => console.warn("[profile-autofill] lỗi:", (e as { code?: string })?.code || "unknown"))
    .finally(() => {
      if (!userIds) running = false
    })
}
