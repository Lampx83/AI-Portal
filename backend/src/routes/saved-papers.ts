/**
 * Bài báo đã lưu. Mount: /api/saved-papers. Bài gắn vào dự án thì chủ và thành viên dự án cùng xem; chỉ người lưu được sửa/xoá.
 *
 *   GET    /?projectId=&q=&limit=&offset=   danh sách (bài của mình + bài thành viên lưu vào dự án chung)
 *   POST   /   { paper: PaperRef, abstract?, source?, note?, tags?, projectId? }   lưu (upsert theo khoá bài)
 *   PATCH  /:id  { note?, tags?, projectId? }
 *   DELETE /:id  xoá mềm
 *   POST   /check  { keys: string[] }  → { saved: string[], ids: { [key]: id } }   (để giao diện tô nút «Đã lưu»)
 *
 * Ghi sự kiện paper_save (chỉ khi lưu mới) / paper_unsave.
 */
import { Router, Request, Response } from "express"
import { query } from "../lib/db"
import { getCaller } from "../lib/chat/access"
import { recordEvent, isSharedUserId } from "../lib/events/record"
import { getProjectAccess } from "../lib/project-access"

const router = Router()
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

export const LIMITS = { key: 300, title: 500, author: 120, authors: 50, venue: 300, url: 1000, abstract: 8000, note: 2000, tag: 40, tags: 20, source: 40, checkKeys: 100 }

async function requireUser(req: Request, res: Response): Promise<{ id: string; email: string | null } | null> {
  const caller = await getCaller(req)
  if (!caller.id || isSharedUserId(caller.id)) {
    res.status(401).json({ error: "Cần đăng nhập" })
    return null
  }
  return { id: caller.id, email: caller.email }
}

function fail(res: Response, where: string, e: unknown) {
  console.error(`[saved-papers] ${where}:`, (e as Error)?.message || e)
  res.status(500).json({ error: "Internal Server Error" })
}

function clean(v: unknown, max: number): string | null {
  if (typeof v !== "string") return null
  // eslint-disable-next-line no-control-regex
  const s = v.replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, "").trim().slice(0, max)
  return s || null
}

/** DOI chuẩn hoá: bỏ tiền tố URL/«doi:», chữ thường. */
export function normalizeDoi(v: unknown): string | null {
  const s = clean(v, 200)
  if (!s) return null
  const m = s
    .replace(/^doi:\s*/i, "")
    .replace(/^https?:\/\/(dx\.)?doi\.org\//i, "")
    .trim()
    .toLowerCase()
  return /^10\.\d{4,9}\/\S+$/.test(m) ? m : null
}

/** Khoá bài ổn định: «doi:<doi>» nếu có DOI, ngược lại khoá nguồn đã cho (cắt độ dài). */
export function paperKeyOf(paper: { key?: unknown; doi?: unknown }): string | null {
  const doi = normalizeDoi(paper.doi) ?? (typeof paper.key === "string" && /^doi:/i.test(paper.key) ? normalizeDoi(paper.key) : null)
  if (doi) return `doi:${doi}`
  return clean(paper.key, LIMITS.key)
}

function httpUrl(v: unknown): string | null {
  const s = clean(v, LIMITS.url)
  if (!s) return null
  try {
    const u = new URL(s)
    return u.protocol === "http:" || u.protocol === "https:" ? s : null
  } catch {
    return null
  }
}

export function cleanTags(v: unknown): string[] {
  if (!Array.isArray(v)) return []
  const out: string[] = []
  for (const t of v) {
    const s = clean(t, LIMITS.tag)
    if (s && !out.some((x) => x.toLowerCase() === s.toLowerCase())) out.push(s)
    if (out.length >= LIMITS.tags) break
  }
  return out
}

function cleanAuthors(v: unknown): string[] {
  if (!Array.isArray(v)) return []
  return v.map((a) => clean(typeof a === "string" ? a : (a as any)?.name, LIMITS.author)).filter((x): x is string => !!x).slice(0, LIMITS.authors)
}

function mapRow(r: any) {
  return {
    id: r.id as string,
    key: r.paper_key as string,
    doi: (r.doi as string | null) ?? undefined,
    title: r.title as string,
    authors: Array.isArray(r.authors) ? (r.authors as string[]) : [],
    year: r.year ?? undefined,
    venue: r.venue ?? undefined,
    url: r.url ?? undefined,
    oaUrl: r.oa_url ?? undefined,
    abstract: r.abstract ?? undefined,
    source: r.source ?? undefined,
    projectId: r.project_id ?? undefined,
    note: r.note ?? undefined,
    tags: Array.isArray(r.tags) ? (r.tags as string[]) : [],
    isMine: r.is_mine !== false,
    savedBy: r.saved_by ?? undefined,
    createdAt: r.created_at instanceof Date ? r.created_at.toISOString() : String(r.created_at),
    updatedAt: r.updated_at instanceof Date ? r.updated_at.toISOString() : String(r.updated_at),
  }
}

const COLS = `id, paper_key, doi, title, authors, year, venue, url, oa_url, abstract, source, project_id, note, tags, created_at, updated_at`

router.get("/", async (req, res) => {
  try {
    const u = await requireUser(req, res)
    if (!u) return
    const projectId = typeof req.query.projectId === "string" ? req.query.projectId : ""
    if (projectId && !UUID_RE.test(projectId)) return res.status(400).json({ error: "projectId không hợp lệ" })
    const q = typeof req.query.q === "string" ? req.query.q.trim().slice(0, 100) : ""
    const limit = Math.max(1, Math.min(200, Number(req.query.limit) || 100))
    const offset = Math.max(0, Math.min(100_000, Number(req.query.offset) || 0))
    const like = q ? `%${q.replace(/[\\%_]/g, (c) => "\\" + c)}%` : null
    const r = await query(
      `SELECT ${COLS}, count(*) OVER () AS total, (sp.user_id = $1::uuid) AS is_mine,
              (SELECT COALESCE(NULLIF(au.full_name, ''), NULLIF(au.display_name, ''), split_part(au.email::text, '@', 1))
                 FROM ai_portal.users au WHERE au.id = sp.user_id) AS saved_by
         FROM ai_portal.saved_papers sp
        WHERE deleted_at IS NULL
          AND (sp.user_id = $1::uuid
               -- bài thành viên khác lưu vào dự án mà người gọi tham gia; người lưu phải còn thuộc dự án đó
               OR EXISTS (SELECT 1 FROM ai_portal.projects p JOIN ai_portal.users su ON su.id = sp.user_id
                           WHERE p.id = sp.project_id
                             AND (p.user_id = $1::uuid OR COALESCE(p.team_members, '[]'::jsonb) ? $6::text)
                             AND (p.user_id = sp.user_id OR COALESCE(p.team_members, '[]'::jsonb) ? lower(su.email::text))))
          AND ($2::uuid IS NULL OR project_id = $2::uuid)
          AND ($3::text IS NULL OR title ILIKE $3 OR COALESCE(abstract,'') ILIKE $3 OR COALESCE(note,'') ILIKE $3 OR COALESCE(venue,'') ILIKE $3)
        ORDER BY created_at DESC
        LIMIT $4 OFFSET $5`,
      [u.id, projectId || null, like, limit, offset, u.email ? u.email.trim().toLowerCase() : null]
    )
    res.json({ items: r.rows.map(mapRow), total: r.rows[0] ? Number(r.rows[0].total) : 0 })
  } catch (e) {
    fail(res, "GET /", e)
  }
})

router.post("/check", async (req, res) => {
  try {
    const u = await requireUser(req, res)
    if (!u) return
    const raw = Array.isArray(req.body?.keys) ? (req.body.keys as unknown[]).slice(0, LIMITS.checkKeys) : []
    const byNorm = new Map<string, string[]>()
    for (const k of raw) {
      const nk = paperKeyOf({ key: k })
      if (!nk || typeof k !== "string") continue
      byNorm.set(nk, [...(byNorm.get(nk) ?? []), k])
    }
    if (!byNorm.size) return res.json({ saved: [], ids: {} })
    const r = await query<{ id: string; paper_key: string }>(
      `SELECT id, paper_key FROM ai_portal.saved_papers
        WHERE user_id = $1::uuid AND deleted_at IS NULL AND paper_key = ANY($2::text[])`,
      [u.id, [...byNorm.keys()]]
    )
    const saved: string[] = []
    const ids: Record<string, string> = {}
    for (const row of r.rows) for (const orig of byNorm.get(row.paper_key) ?? []) {
      saved.push(orig)
      ids[orig] = row.id
    }
    res.json({ saved, ids })
  } catch (e) {
    fail(res, "POST /check", e)
  }
})

router.post("/", async (req, res) => {
  try {
    const u = await requireUser(req, res)
    if (!u) return
    const body = (req.body ?? {}) as Record<string, any>
    const p = (body.paper && typeof body.paper === "object" ? body.paper : body) as Record<string, any>
    const key = paperKeyOf(p)
    const title = clean(p.title, LIMITS.title)
    if (!key || !title) return res.status(400).json({ error: "Thiếu khoá bài hoặc tiêu đề" })
    const doi = normalizeDoi(p.doi) ?? (key.startsWith("doi:") ? key.slice(4) : null)
    const yearN = Number(p.year)
    const year = Number.isInteger(yearN) && yearN >= 1000 && yearN <= 2100 ? yearN : null
    let projectId: string | null = null
    if (body.projectId) {
      if (typeof body.projectId !== "string" || !UUID_RE.test(body.projectId)) return res.status(400).json({ error: "projectId không hợp lệ" })
      const acc = await getProjectAccess(body.projectId, u.id, u.email)
      if (!acc) return res.status(403).json({ error: "Không có quyền với dự án này" })
      projectId = body.projectId
    }
    const tagsGiven = Array.isArray(body.tags)
    const r = await query(
      `INSERT INTO ai_portal.saved_papers
         (user_id, paper_key, doi, title, authors, year, venue, url, oa_url, abstract, source, project_id, note, tags)
       VALUES ($1::uuid, $2, $3, $4, $5::jsonb, $6, $7, $8, $9, $10, $11, $12::uuid, $13, $14::jsonb)
       ON CONFLICT (user_id, paper_key) WHERE deleted_at IS NULL DO UPDATE SET
         title = EXCLUDED.title,
         authors = CASE WHEN jsonb_array_length(EXCLUDED.authors) > 0 THEN EXCLUDED.authors ELSE ai_portal.saved_papers.authors END,
         year = COALESCE(EXCLUDED.year, ai_portal.saved_papers.year),
         venue = COALESCE(EXCLUDED.venue, ai_portal.saved_papers.venue),
         url = COALESCE(EXCLUDED.url, ai_portal.saved_papers.url),
         oa_url = COALESCE(EXCLUDED.oa_url, ai_portal.saved_papers.oa_url),
         abstract = COALESCE(EXCLUDED.abstract, ai_portal.saved_papers.abstract),
         source = COALESCE(EXCLUDED.source, ai_portal.saved_papers.source),
         project_id = COALESCE(EXCLUDED.project_id, ai_portal.saved_papers.project_id),
         note = COALESCE(EXCLUDED.note, ai_portal.saved_papers.note),
         tags = CASE WHEN $15::boolean THEN EXCLUDED.tags ELSE ai_portal.saved_papers.tags END,
         updated_at = now()
       RETURNING ${COLS}, (xmax = 0) AS inserted`,
      [
        u.id,
        key,
        doi,
        title,
        JSON.stringify(cleanAuthors(p.authors)),
        year,
        clean(p.venue, LIMITS.venue),
        httpUrl(p.url),
        httpUrl(p.oaUrl ?? p.oa_url),
        clean(body.abstract ?? p.abstract, LIMITS.abstract),
        clean(body.source ?? p.source, LIMITS.source),
        projectId,
        clean(body.note, LIMITS.note),
        JSON.stringify(tagsGiven ? cleanTags(body.tags) : []),
        tagsGiven,
      ]
    )
    const row = r.rows[0]
    if (row.inserted) {
      void recordEvent({
        userId: u.id,
        type: "paper_save",
        objectType: "paper",
        objectId: key,
        payload: { title: title.slice(0, 200), source: clean(body.source ?? p.source, LIMITS.source) ?? undefined, projectId: projectId ?? undefined },
      })
    }
    res.status(row.inserted ? 201 : 200).json({ item: mapRow(row) })
  } catch (e) {
    fail(res, "POST /", e)
  }
})

router.patch("/:id", async (req, res) => {
  try {
    const u = await requireUser(req, res)
    if (!u) return
    if (!UUID_RE.test(req.params.id)) return res.status(400).json({ error: "id không hợp lệ" })
    const body = (req.body ?? {}) as Record<string, any>
    const sets: string[] = []
    const vals: unknown[] = []
    const push = (frag: (n: number) => string, v: unknown) => {
      vals.push(v)
      sets.push(frag(vals.length + 2))
    }
    if (body.note !== undefined) push((n) => `note = $${n}`, body.note === null ? null : clean(body.note, LIMITS.note))
    if (body.tags !== undefined) push((n) => `tags = $${n}::jsonb`, JSON.stringify(cleanTags(body.tags)))
    if (body.projectId !== undefined) {
      if (body.projectId === null) push((n) => `project_id = $${n}::uuid`, null)
      else {
        if (typeof body.projectId !== "string" || !UUID_RE.test(body.projectId)) return res.status(400).json({ error: "projectId không hợp lệ" })
        const acc = await getProjectAccess(body.projectId, u.id, u.email)
        if (!acc) return res.status(403).json({ error: "Không có quyền với dự án này" })
        push((n) => `project_id = $${n}::uuid`, body.projectId)
      }
    }
    if (!sets.length) return res.status(400).json({ error: "Không có trường nào để cập nhật" })
    const r = await query(
      `UPDATE ai_portal.saved_papers SET ${sets.join(", ")}, updated_at = now()
        WHERE id = $1::uuid AND user_id = $2::uuid AND deleted_at IS NULL
        RETURNING ${COLS}`,
      [req.params.id, u.id, ...vals]
    )
    if (!r.rows[0]) return res.status(404).json({ error: "Không tìm thấy" })
    res.json({ item: mapRow(r.rows[0]) })
  } catch (e) {
    fail(res, "PATCH /:id", e)
  }
})

router.delete("/:id", async (req, res) => {
  try {
    const u = await requireUser(req, res)
    if (!u) return
    if (!UUID_RE.test(req.params.id)) return res.status(400).json({ error: "id không hợp lệ" })
    const r = await query<{ paper_key: string }>(
      `UPDATE ai_portal.saved_papers SET deleted_at = now(), updated_at = now()
        WHERE id = $1::uuid AND user_id = $2::uuid AND deleted_at IS NULL RETURNING paper_key`,
      [req.params.id, u.id]
    )
    if (!r.rows[0]) return res.status(404).json({ error: "Không tìm thấy" })
    void recordEvent({ userId: u.id, type: "paper_unsave", objectType: "paper", objectId: r.rows[0].paper_key })
    res.json({ ok: true })
  } catch (e) {
    fail(res, "DELETE /:id", e)
  }
})

export default router
