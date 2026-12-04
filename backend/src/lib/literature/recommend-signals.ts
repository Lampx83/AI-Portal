/**
 * Đọc dữ liệu làm tín hiệu cho «Gợi ý cho bạn» (xem recommend.ts). Chỉ đọc, chỉ dữ liệu nghiên cứu của chính người dùng:
 * dự án mình tham gia, bài đang viết, chủ đề trắc lượng, lịch sử tìm kiếm bài báo, bài đã lưu, sở thích, công trình.
 * Người tắt theo dõi hành vi: không đọc lịch sử tìm kiếm. Mỗi nguồn lỗi hoặc chưa cài (ứng dụng nhúng) thì bỏ qua.
 */
import { query } from "../db"
import { isBehaviorTrackingEnabled } from "../events/privacy"
import type { InterestItem, ResearchContext } from "../personalization/types"
import { getResearchProfile } from "../profile"
import { projectKeywordsOf, stageFromLifecycle } from "./context"
import { SEARCH_WINDOW_DAYS, type RecommendInput } from "./recommend"

type Row = Record<string, any>

async function rows(sql: string, params: unknown[]): Promise<Row[]> {
  try {
    return (await query(sql, params)).rows as Row[]
  } catch {
    return []
  }
}

/** Bảng của ứng dụng nhúng chỉ có khi instance cài ứng dụng đó. */
async function appRows(table: string, sql: string, params: unknown[]): Promise<Row[]> {
  const found = await rows(`SELECT to_regclass($1) IS NOT NULL AS ok`, [table])
  return found[0]?.ok ? rows(sql, params) : []
}

export async function loadRecommendInput(
  userId: string,
  email: string | null,
  opts: { projectId?: string; interests: InterestItem[] }
): Promise<{ input: RecommendInput; exclude: { keys: string[]; titles: string[] } }> {
  const tracking = await isBehaviorTrackingEnabled(userId)
  const [projects, writings, maps, searches, saved, disliked, profile] = await Promise.all([
    // opts.projectId đã được nơi gọi kiểm quyền.
    rows(
      `SELECT id, name, tags, research_context, lifecycle, updated_at FROM ai_portal.projects
        WHERE user_id = $1::uuid OR id = $3::uuid
           OR (jsonb_typeof(to_jsonb(team_members)) = 'array' AND to_jsonb(team_members) ? $2)
        ORDER BY (id = $3::uuid) DESC NULLS LAST, updated_at DESC LIMIT 12`,
      [userId, (email ?? "").trim().toLowerCase(), opts.projectId ?? null]
    ),
    // Tiêu đề trùng ở nhiều người là bài mẫu, bỏ.
    appRows(
      "writium.write_articles",
      `SELECT title, updated_at FROM writium.write_articles
        WHERE user_id::text = $1
          AND title NOT IN (SELECT title FROM writium.write_articles GROUP BY title HAVING count(DISTINCT user_id) >= 4)
        ORDER BY updated_at DESC LIMIT 5`,
      [userId]
    ),
    appRows(
      "bibliomap.projects",
      `SELECT coalesce(nullif(topic, ''), name) AS topic, updated_at FROM bibliomap.projects
        WHERE user_id::text = $1 AND id NOT LIKE 'sample%' ORDER BY updated_at DESC LIMIT 5`,
      [userId]
    ),
    tracking
      ? rows(
          `SELECT payload->>'query' AS query, created_at FROM ai_portal.user_events
            WHERE user_id = $1::uuid AND deleted_at IS NULL AND type = 'search' AND object_type = 'literature'
              AND coalesce(payload->>'resultCount', '') <> '0'
              AND created_at > now() - ($2::int * interval '1 day')
            ORDER BY created_at DESC LIMIT 100`,
          [userId, SEARCH_WINDOW_DAYS]
        )
      : Promise.resolve([] as Row[]),
    rows(`SELECT title, paper_key, created_at FROM ai_portal.saved_papers WHERE user_id = $1::uuid AND deleted_at IS NULL ORDER BY created_at DESC LIMIT 200`, [userId]),
    rows(
      `SELECT object_id FROM ai_portal.user_events
        WHERE user_id = $1::uuid AND deleted_at IS NULL AND type IN ('paper_feedback', 'suggestion_feedback')
          AND payload->>'value' = '-1' AND object_id IS NOT NULL
        ORDER BY created_at DESC LIMIT 200`,
      [userId]
    ),
    getResearchProfile(userId).catch(() => null),
  ])
  const works = profile?.imported?.works ?? []

  const input: RecommendInput = {
    currentProjectId: opts.projectId,
    projects: projects.map((p) => {
      const rc = (p.research_context && typeof p.research_context === "object" ? p.research_context : null) as ResearchContext | null
      return {
        id: String(p.id),
        name: String(p.name ?? ""),
        keywords: projectKeywordsOf(rc, Array.isArray(p.tags) ? p.tags : null),
        question: rc?.researchQuestion?.slice(0, 300),
        stage: stageFromLifecycle(p.lifecycle),
        updatedAt: p.updated_at,
      }
    }),
    writings: writings.map((w) => ({ title: String(w.title ?? ""), updatedAt: w.updated_at })),
    searches: searches.map((s) => ({ query: String(s.query ?? ""), createdAt: s.created_at })),
    saved: saved.slice(0, 10).map((s) => ({ title: String(s.title ?? ""), createdAt: s.created_at })),
    interests: opts.interests.slice(0, 10),
    maps: maps.map((m) => ({ topic: String(m.topic ?? ""), updatedAt: m.updated_at })),
    works: works.slice(0, 6).map((w) => ({ title: w.title, year: w.year })),
  }
  return {
    input,
    exclude: {
      keys: [...saved.map((s) => String(s.paper_key)), ...disliked.map((d) => String(d.object_id))],
      titles: [...saved.map((s) => String(s.title ?? "")), ...works.map((w) => w.title)],
    },
  }
}
