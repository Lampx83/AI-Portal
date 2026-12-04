/**
 * Lưu trữ sở thích (ai_portal.user_interests) và tác vụ làm mới.
 *
 * Quy tắc bất biến:
 *  - Dòng người dùng đã `confirmed`/`rejected` hoặc `declared` KHÔNG bị suy luận ghi đè.
 *  - Chủ đề `rejected` (kể cả đã xoá mềm) không bao giờ được đề xuất lại.
 *  - Không xoá cứng: chỉ đặt deleted_at.
 *  - Khi người dùng tắt theo dõi hành vi: không dùng sự kiện để suy luận; sở thích `inferred` chưa xác nhận
 *    không được đưa vào ngữ cảnh cá nhân hoá.
 */
import { query, withTransaction } from "../db"
import { readAppSetting } from "../experiments"
import { isBehaviorTrackingEnabled } from "../events/privacy"
import type { InterestItem } from "../personalization/types"
import { declaredInterests } from "../profile/personal"
import type { DeclaredProfile } from "../profile/types"
import { inferInterests, normalizeTopicKey, type InferEvent, type InferredInterest } from "./infer"
import { isPriority, PRIORITY_WEIGHT } from "./priority"

export const MAX_LABEL_LEN = 80
export const MAX_DECLARED = 60
const EVENT_LOOKBACK_DAYS = 180
const EVENT_LIMIT = 3000
const ADVISORY_LOCK_KEY = 2026113001
const JOB_INTERVAL_MS = 24 * 60 * 60 * 1000

export interface InterestRow {
  id: string
  topicKey: string
  label: string
  weight: number
  source: "declared" | "inferred"
  status: "active" | "confirmed" | "rejected"
  evidence: string[]
  updatedAt: string
}

function mapRow(r: any): InterestRow {
  return {
    id: r.id,
    topicKey: r.topic_key,
    label: r.label,
    weight: Number(r.weight),
    source: r.source,
    status: r.status,
    evidence: Array.isArray(r.evidence) ? r.evidence.filter((x: unknown) => typeof x === "string") : [],
    updatedAt: r.updated_at instanceof Date ? r.updated_at.toISOString() : String(r.updated_at),
  }
}

/** Làm sạch nhãn người dùng nhập: bỏ ký tự điều khiển, gộp khoảng trắng, cắt độ dài. */
export function cleanLabel(v: unknown): string {
  if (typeof v !== "string") return ""
  // eslint-disable-next-line no-control-regex
  return v.replace(/[\u0000-\u001F\u007F]/g, " ").replace(/\s+/g, " ").trim().slice(0, MAX_LABEL_LEN)
}

/** Chủ đề tự khai trong hồ sơ nghiên cứu (mảng P): dùng declaredInterests() của lib/profile (chủ đề tự do + lĩnh vực chọn sẵn). */
export function extractDeclaredFromProfile(declared: unknown): string[] {
  if (!declared || typeof declared !== "object" || Array.isArray(declared)) return []
  const out: string[] = []
  for (const it of declaredInterests(declared as DeclaredProfile)) {
    const label = cleanLabel(it.label)
    if (label.length >= 2) out.push(label)
  }
  return [...new Set(out)].slice(0, 30)
}

export async function listInterests(userId: string): Promise<InterestRow[]> {
  const r = await query(
    `SELECT id, topic_key, label, weight, source, status, evidence, updated_at
       FROM ai_portal.user_interests
      WHERE user_id = $1::uuid AND deleted_at IS NULL
      ORDER BY (status = 'rejected'), (status = 'confirmed') DESC, weight DESC, label
      LIMIT 200`,
    [userId]
  )
  return r.rows.map(mapRow)
}

export async function addDeclaredInterest(userId: string, rawLabel: unknown): Promise<InterestRow | { error: string }> {
  const label = cleanLabel(rawLabel)
  const key = normalizeTopicKey(label)
  if (label.length < 2 || !key) return { error: "Nhãn chủ đề không hợp lệ (cần ít nhất 2 ký tự chữ/số)" }
  const cnt = await query<{ n: string }>(
    `SELECT count(*)::text AS n FROM ai_portal.user_interests WHERE user_id = $1::uuid AND deleted_at IS NULL AND source = 'declared'`,
    [userId]
  )
  if (Number(cnt.rows[0]?.n ?? 0) >= MAX_DECLARED) return { error: `Tối đa ${MAX_DECLARED} chủ đề tự khai` }
  const r = await query(
    `INSERT INTO ai_portal.user_interests (user_id, topic_key, label, weight, source, status, evidence)
     VALUES ($1::uuid, $2, $3, 0.9, 'declared', 'confirmed', '["bạn tự khai"]'::jsonb)
     ON CONFLICT (user_id, topic_key) DO UPDATE
       SET label = EXCLUDED.label, weight = GREATEST(ai_portal.user_interests.weight, 0.9), source = 'declared',
           status = 'confirmed', evidence = '["bạn tự khai"]'::jsonb, deleted_at = NULL, updated_at = now()
     RETURNING id, topic_key, label, weight, source, status, evidence, updated_at`,
    [userId, key, label]
  )
  return mapRow(r.rows[0])
}

export type InterestPatch = { label?: unknown; status?: unknown; priority?: unknown }

/** Sửa nhãn, trạng thái và/hoặc mức độ quan tâm. Trả null nếu không tìm thấy (hoặc không phải của người này). */
export async function patchInterest(
  userId: string,
  id: string,
  patch: InterestPatch
): Promise<{ row: InterestRow; action: string } | { error: string; code: number } | null> {
  const cur = await query(
    `SELECT id, topic_key, label, weight, source, status, evidence, updated_at
       FROM ai_portal.user_interests WHERE id = $1::uuid AND user_id = $2::uuid AND deleted_at IS NULL LIMIT 1`,
    [id, userId]
  )
  const row = cur.rows[0]
  if (!row) return null
  const sets: string[] = []
  const vals: unknown[] = []
  let action = "update"
  if (patch.status !== undefined) {
    if (patch.status !== "confirmed" && patch.status !== "rejected" && patch.status !== "active")
      return { error: "status phải là confirmed | rejected | active", code: 400 }
    if (row.source === "declared" && patch.status !== "confirmed")
      return { error: "Chủ đề tự khai: dùng xoá thay vì bỏ", code: 400 }
    sets.push(`status = $${vals.length + 3}`)
    vals.push(patch.status)
    action = patch.status === "confirmed" ? "confirm" : patch.status === "rejected" ? "reject" : "restore"
  }
  let newKey: string | null = null
  if (patch.label !== undefined) {
    const label = cleanLabel(patch.label)
    const key = normalizeTopicKey(label)
    if (label.length < 2 || !key) return { error: "Nhãn chủ đề không hợp lệ", code: 400 }
    if (label !== row.label) {
      sets.push(`label = $${vals.length + 3}`)
      vals.push(label)
      action = "rename"
      if (key !== row.topic_key) {
        const clash = await query(
          `SELECT 1 FROM ai_portal.user_interests WHERE user_id = $1::uuid AND topic_key = $2 AND deleted_at IS NULL LIMIT 1`,
          [userId, key]
        )
        if (clash.rows[0]) return { error: "Đã có chủ đề trùng nhãn này", code: 409 }
        newKey = key
      }
      // Người dùng tự đặt nhãn ⇒ coi là tự khai và đã xác nhận.
      if (row.source !== "declared") sets.push(`source = 'declared'`)
      if (patch.status === undefined) {
        sets.push(`status = 'confirmed'`)
      }
    }
  }
  if (patch.priority !== undefined) {
    if (!isPriority(patch.priority)) return { error: "priority phải là high | medium | low", code: 400 }
    sets.push(`weight = $${vals.length + 3}`)
    vals.push(PRIORITY_WEIGHT[patch.priority])
    // Đặt mức độ là lời khai của người dùng: thành chủ đề tự khai, lần làm mới sau không ghi đè.
    if (row.source !== "declared" && !sets.includes(`source = 'declared'`)) sets.push(`source = 'declared'`)
    if (patch.status === undefined && !sets.includes(`status = 'confirmed'`)) sets.push(`status = 'confirmed'`)
    if (action === "update") action = "priority"
  }
  if (!sets.length) return { row: mapRow(row), action: "noop" }

  const out = await withTransaction(async (client) => {
    if (newKey) {
      // Dòng cũ đã xoá mềm tại khoá mới (nếu có) chiếm UNIQUE: nhường chỗ bằng cách đổi khoá của nó.
      await client.query(
        `UPDATE ai_portal.user_interests SET topic_key = topic_key || '~' || substr(id::text, 1, 8)
          WHERE user_id = $1::uuid AND topic_key = $2 AND deleted_at IS NOT NULL AND id <> $3::uuid AND status <> 'rejected'`,
        [userId, newKey, id]
      )
      sets.push(`topic_key = $${vals.length + 3}`)
      vals.push(newKey)
      // Dấu vết «đã bỏ» ở khoá cũ để suy luận không đề xuất lại chủ đề cũ.
      if (row.source === "inferred") {
        await client.query(
          `INSERT INTO ai_portal.user_interests (user_id, topic_key, label, weight, source, status, deleted_at)
           VALUES ($1::uuid, $2, $3, 0, 'inferred', 'rejected', now())
           ON CONFLICT (user_id, topic_key) DO NOTHING`,
          [userId, row.topic_key, row.label]
        )
      }
    }
    const upd = await client.query(
      `UPDATE ai_portal.user_interests SET ${sets.join(", ")}, updated_at = now()
        WHERE id = $1::uuid AND user_id = $2::uuid
        RETURNING id, topic_key, label, weight, source, status, evidence, updated_at`,
      [id, userId, ...vals]
    )
    return upd.rows[0]
  })
  return { row: mapRow(out), action }
}

/** Xoá mềm. Chủ đề suy luận bị xoá được đánh dấu `rejected` để không đề xuất lại. */
export async function deleteInterest(userId: string, id: string): Promise<{ topicKey: string } | null> {
  const r = await query(
    `UPDATE ai_portal.user_interests
        SET deleted_at = now(), updated_at = now(),
            status = CASE WHEN source = 'inferred' THEN 'rejected' ELSE status END
      WHERE id = $1::uuid AND user_id = $2::uuid AND deleted_at IS NULL
      RETURNING topic_key`,
    [id, userId]
  )
  return r.rows[0] ? { topicKey: r.rows[0].topic_key } : null
}

/** Ngữ cảnh cho xếp hạng/gợi ý: bỏ `rejected`, ưu tiên confirmed, rồi theo trọng số. */
export async function getInterestsForContext(userId: string, limit = 12): Promise<InterestItem[]> {
  try {
    const tracking = await isBehaviorTrackingEnabled(userId)
    const r = await query(
      `SELECT topic_key, label, weight, source
         FROM ai_portal.user_interests
        WHERE user_id = $1::uuid AND deleted_at IS NULL AND status <> 'rejected'
          AND ($3::boolean OR source = 'declared' OR status = 'confirmed')
        ORDER BY (status = 'confirmed') DESC, weight DESC, label
        LIMIT $2`,
      [userId, Math.max(1, Math.min(50, limit)), tracking]
    )
    return r.rows.map((x: any) => ({ key: x.topic_key, label: x.label, weight: Number(x.weight), source: x.source }))
  } catch {
    return []
  }
}

/** Làm mới sở thích suy luận cho một người. Trả số chủ đề suy luận đang hiện. Không ném lỗi ra ngoài tác vụ nền. */
export async function refreshInterests(userId: string): Promise<{ inferred: number }> {
  const tracking = await isBehaviorTrackingEnabled(userId)

  const [evR, spR, kwR, ownR, blkR, profR] = await Promise.all([
    tracking
      ? query(
          `SELECT type, payload, created_at FROM ai_portal.user_events
            WHERE user_id = $1::uuid AND deleted_at IS NULL
              AND type IN ('search','paper_view','paper_open','paper_download','paper_feedback','read_time')
              AND created_at > now() - ($2::int * interval '1 day')
            ORDER BY created_at DESC LIMIT $3`,
          [userId, EVENT_LOOKBACK_DAYS, EVENT_LIMIT]
        )
      : Promise.resolve({ rows: [] as any[] }),
    query(
      `SELECT title, tags, created_at FROM ai_portal.saved_papers
        WHERE user_id = $1::uuid AND deleted_at IS NULL ORDER BY created_at DESC LIMIT 200`,
      [userId]
    ),
    query(
      `SELECT p.research_context->'keywords' AS kw, p.tags
         FROM ai_portal.projects p WHERE p.user_id = $1::uuid ORDER BY p.updated_at DESC LIMIT 20`,
      [userId]
    ),
    query(
      `SELECT label FROM ai_portal.user_interests
        WHERE user_id = $1::uuid AND source = 'declared' AND deleted_at IS NULL AND status <> 'rejected'`,
      [userId]
    ),
    query(`SELECT topic_key FROM ai_portal.user_interests WHERE user_id = $1::uuid AND status = 'rejected'`, [userId]),
    // Bảng do mảng P tạo: có thể chưa tồn tại.
    query(`SELECT declared FROM ai_portal.user_research_profiles WHERE user_id = $1::uuid LIMIT 1`, [userId]).catch(
      () => ({ rows: [] as any[] })
    ),
  ])

  const events: InferEvent[] = evR.rows.map((e: any) => ({ type: e.type, payload: e.payload, createdAt: e.created_at }))
  const savedPapers = spR.rows.map((s: any) => ({
    title: String(s.title ?? ""),
    tags: Array.isArray(s.tags) ? s.tags.filter((x: unknown) => typeof x === "string") : [],
    createdAt: s.created_at,
  }))
  const projectKeywords: string[] = []
  for (const p of kwR.rows as any[]) {
    if (Array.isArray(p.kw)) for (const k of p.kw) if (typeof k === "string") projectKeywords.push(k)
    if (Array.isArray(p.tags)) for (const k of p.tags) if (typeof k === "string") projectKeywords.push(k)
  }
  const profileDeclared = extractDeclaredFromProfile(profR.rows[0]?.declared)
  const declared = [...ownR.rows.map((r: any) => String(r.label)), ...profileDeclared]
  const blocked = blkR.rows.map((r: any) => String(r.topic_key))

  const inferred = inferInterests({ events, savedPapers, projectKeywords, declared, blockedKeys: blocked })
  const textInferred = inferred.filter((i) => i.source === "inferred")

  await withTransaction(async (client) => {
    await client.query(`SELECT pg_advisory_xact_lock(hashtext($1))`, [`interests:${userId}`])
    const keys: string[] = []
    for (const it of textInferred) {
      keys.push(it.key)
      await client.query(
        `INSERT INTO ai_portal.user_interests (user_id, topic_key, label, weight, source, status, evidence)
         VALUES ($1::uuid, $2, $3, $4, 'inferred', 'active', $5::jsonb)
         ON CONFLICT (user_id, topic_key) DO UPDATE
           SET label = EXCLUDED.label, weight = EXCLUDED.weight, evidence = EXCLUDED.evidence, deleted_at = NULL, updated_at = now()
         WHERE ai_portal.user_interests.source = 'inferred' AND ai_portal.user_interests.status = 'active'`,
        [userId, it.key, it.label, it.weight, JSON.stringify(it.evidence)]
      )
    }
    // Chủ đề tự khai trong hồ sơ nghiên cứu: thêm nếu chưa có dòng nào (kể cả đã xoá: người dùng đã bỏ thì tôn trọng).
    for (const label of profileDeclared) {
      const key = normalizeTopicKey(label)
      if (!key) continue
      await client.query(
        `INSERT INTO ai_portal.user_interests (user_id, topic_key, label, weight, source, status, evidence)
         VALUES ($1::uuid, $2, $3, 0.9, 'declared', 'confirmed', '["khai trong hồ sơ nghiên cứu"]'::jsonb)
         ON CONFLICT (user_id, topic_key) DO NOTHING`,
        [userId, key, label]
      )
    }
    // Dòng suy luận cũ không còn được ủng hộ: xoá mềm (không đụng confirmed/rejected/declared).
    await client.query(
      `UPDATE ai_portal.user_interests SET deleted_at = now(), updated_at = now()
        WHERE user_id = $1::uuid AND source = 'inferred' AND status = 'active' AND deleted_at IS NULL
          AND NOT (topic_key = ANY($2::text[]))`,
      [userId, keys]
    )
  })
  return { inferred: textInferred.length }
}

export type { InferredInterest }

/** Chạy làm mới cho người có hoạt động trong 25 giờ qua. Trả số người đã xử lý (hoặc null nếu bỏ qua). */
export async function runInterestJob(): Promise<number | null> {
  if ((await readAppSetting("interest_job_enabled")).toLowerCase() === "false") return null
  const got = await withTransaction(async (client) => {
    const lock: { rows: { ok: boolean }[] } = await client.query(`SELECT pg_try_advisory_xact_lock($1) AS ok`, [ADVISORY_LOCK_KEY])
    if (!lock.rows[0]?.ok) return null
    // Giữ khoá giao dịch suốt lượt chạy: các bản sao backend khác bỏ qua.
    const users: { rows: { user_id: string }[] } = await client.query(
      `SELECT DISTINCT user_id::text AS user_id FROM ai_portal.user_events
        WHERE deleted_at IS NULL AND created_at > now() - interval '25 hours'
          AND type IN ('search','paper_view','paper_open','paper_download','paper_feedback','paper_save')
        LIMIT 2000`
    )
    let n = 0
    for (const u of users.rows) {
      try {
        await refreshInterests(u.user_id)
        n++
      } catch (e) {
        console.warn("[interests] refresh lỗi một người dùng:", (e as Error)?.message || e)
      }
    }
    return n
  })
  if (got) console.log(`[interests] đã làm mới sở thích cho ${got} người dùng`)
  return got
}

let timer: ReturnType<typeof setInterval> | null = null

/** Khởi động tác vụ nền hằng ngày (gọi một lần khi server lắng nghe). Tắt: app_settings.interest_job_enabled = 'false'. */
export function startInterestJob(): void {
  if (timer) return
  const tick = () => {
    runInterestJob().catch((e) => console.warn("[interests] job lỗi:", e?.message ?? e))
  }
  const first = setTimeout(tick, 5 * 60_000)
  first.unref?.()
  timer = setInterval(tick, JOB_INTERVAL_MS)
  timer.unref?.()
}
