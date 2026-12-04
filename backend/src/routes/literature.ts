/**
 * Tra cứu bài báo nhiều nguồn (mount /api/literature):
 *   POST /search     { query, stage?, projectId?, oaOnly?, yearFrom?, yearTo?, types?, sources?, page?, pageSize? }
 *   POST /export     như /search nhưng trả trọn kết quả (tối đa 500) để chuyển sang công cụ phân tích; không ghi hành vi
 *   GET  /recommend  ?projectId=  gợi ý từ dự án, bài đang viết, lịch sử tìm, bài đã lưu, sở thích, công trình (tối đa 10 bài)
 *   GET  /stage-reading ?projectId=&stage=  nên đọc gì ở từng giai đoạn dự án: câu hỏi, nhóm bài, tài liệu hướng dẫn, công cụ
 *   GET  /store      ?page=&pageSize=  danh mục kho bài báo của hệ thống (bài mới nhất trước)
 *   GET  /sources    trạng thái cấu hình từng nguồn (KHÔNG lộ khoá)
 * Yêu cầu đăng nhập (khách dùng chung không tra cứu). Giới hạn 20 truy vấn/phút/người.
 */
import { Router, Request, Response } from "express"
import { getCaller } from "../lib/chat/access"
import { GUEST_USER_ID, SYSTEM_USER_ID } from "../lib/chat/constants"
import { query as dbQuery } from "../lib/db"
import { recordEvent } from "../lib/events/record"
import { getProjectAccess } from "../lib/project-access"
import { isStageId, type ExperimentArm, type StageId } from "../lib/personalization/types"
import { searchLiterature } from "../lib/literature/aggregate"
import { makeCacheKey, pgCache, RECOMMEND_TTL_MS } from "../lib/literature/cache"
import { getPersonalContextForSearch, projectKeywordsOf, stageFromLifecycle } from "../lib/literature/context"
import { readAppSetting } from "../lib/experiments"
import { getAdviceForProject } from "../lib/project-advisor/rules"
import { METHOD_CATALOG, normalizeResearchContext } from "../lib/project-context"
import { mergeGroups, parseInstanceResources, projectTopic, readingPlan } from "../lib/literature/stage-reading"
import { breakerSnapshot } from "../lib/literature/circuit"
import { enabledSources } from "../lib/literature/disabled"
import { createLimiter } from "../lib/literature/ratelimit"
import { applyLevelsToRecommendInput } from "../lib/personalization/levels"
import { buildSignals, mergeRecommendations, pickQueries, type Because, type Recommended } from "../lib/literature/recommend"
import { loadRecommendInput } from "../lib/literature/recommend-signals"
import { ALL_SOURCES } from "../lib/literature/sources"
import { browseStore } from "../lib/literature/sources/store"
import { isLitSourceId, isLitType, LIT_SOURCE_IDS, type LitSourceId, type LitType, type SearchFilters } from "../lib/literature/types"

const router = Router()

const MAX_QUERY_LEN = 300
const searchLimiter = createLimiter(20, 60_000)
const recommendLimiter = createLimiter(6, 60_000)
const exportLimiter = createLimiter(6, 60_000)
const stageReadingLimiter = createLimiter(10, 60_000)

function targetVenueOf(researchContext: unknown): string | undefined {
  const rc = (researchContext && typeof researchContext === "object" ? researchContext : {}) as { targetVenue?: unknown; targetJournal?: unknown }
  const v = rc.targetVenue ?? rc.targetJournal
  return typeof v === "string" && v.trim() ? v.trim().slice(0, 200) : undefined
}
export const EXPERIMENT_KEY = "personalized_search"

function paramInt(v: unknown, min: number, max: number): number | undefined {
  const n = typeof v === "number" ? v : typeof v === "string" && v.trim() ? Number(v) : NaN
  return Number.isInteger(n) && n >= min && n <= max ? n : undefined
}

export interface ParsedSearchBody {
  query: string
  stage?: StageId
  projectId?: string
  filters: SearchFilters
  sources?: LitSourceId[]
  page: number
  pageSize: number
}

/** Kiểm tra và chuẩn hoá body /search. Trả { error } nếu không hợp lệ. */
export function parseSearchBody(body: unknown): ParsedSearchBody | { error: string } {
  const b = (body ?? {}) as Record<string, unknown>
  const query = typeof b.query === "string" ? b.query.replace(/\s+/g, " ").trim() : ""
  if (query.length < 2) return { error: "Truy vấn quá ngắn (tối thiểu 2 ký tự)" }
  if (query.length > MAX_QUERY_LEN) return { error: `Truy vấn quá dài (tối đa ${MAX_QUERY_LEN} ký tự)` }
  // eslint-disable-next-line no-control-regex
  if (/[\u0000-\u001F\u007F]/.test(query)) return { error: "Truy vấn chứa ký tự không hợp lệ" }
  const yearFrom = paramInt(b.yearFrom, 1900, 2100)
  const yearTo = paramInt(b.yearTo, 1900, 2100)
  if (yearFrom && yearTo && yearFrom > yearTo) return { error: "Khoảng năm không hợp lệ" }
  const types = Array.isArray(b.types) ? (b.types.filter(isLitType) as LitType[]).slice(0, 6) : undefined
  const sources = Array.isArray(b.sources) ? (b.sources.filter(isLitSourceId) as LitSourceId[]).slice(0, LIT_SOURCE_IDS.length) : undefined
  const projectId = typeof b.projectId === "string" && /^[0-9a-f-]{36}$/i.test(b.projectId) ? b.projectId : undefined
  if (typeof b.projectId === "string" && b.projectId && !projectId) return { error: "projectId không hợp lệ" }
  return {
    query,
    stage: isStageId(b.stage) ? b.stage : undefined,
    projectId,
    filters: { oaOnly: b.oaOnly === true, yearFrom, yearTo, ...(types && types.length ? { types } : {}) },
    sources: sources && sources.length ? sources : undefined,
    page: paramInt(b.page, 1, 10) ?? 1,
    pageSize: paramInt(b.pageSize, 1, 50) ?? 20,
  }
}

async function requireUser(req: Request, res: Response): Promise<{ id: string; email: string | null } | null> {
  const caller = await getCaller(req)
  if (!caller.id || caller.id === GUEST_USER_ID || caller.id === SYSTEM_USER_ID) {
    res.status(401).json({ error: "Cần đăng nhập để tra cứu bài báo" })
    return null
  }
  return { id: caller.id, email: caller.email }
}

/** Nhánh thử nghiệm (đọc qua import động để không phụ thuộc cứng). Người tắt cá nhân hoá luôn ở nhánh control. */
async function resolveArm(userId: string, personalizationOff: boolean): Promise<{ arm: ExperimentArm; experimentOn: boolean }> {
  if (personalizationOff) return { arm: "control", experimentOn: false }
  try {
    const mod = await import("../lib/experiments")
    const arm = (await mod.getExperimentArm(userId, EXPERIMENT_KEY)) as ExperimentArm
    let on = false
    try {
      on = !!(await mod.getExperimentConfig()).enabled
    } catch {
      /* bỏ qua */
    }
    return { arm: arm === "control" ? "control" : "personalized", experimentOn: on }
  } catch {
    return { arm: "personalized", experimentOn: false }
  }
}

router.post("/search", async (req: Request, res: Response) => {
  try {
    const user = await requireUser(req, res)
    if (!user) return
    if (!searchLimiter.take(user.id)) return res.status(429).json({ error: "Bạn tra cứu quá nhanh, vui lòng thử lại sau một phút" })
    const p = parseSearchBody(req.body)
    if ("error" in p) return res.status(400).json({ error: p.error })

    // Dự án: chỉ chủ/thành viên mới được dùng bối cảnh của dự án
    let projectRow: { lifecycle?: unknown; research_context?: unknown; tags?: unknown } | null = null
    if (p.projectId) {
      const access = await getProjectAccess(p.projectId, user.id, user.email)
      if (!access) return res.status(404).json({ error: "Không tìm thấy dự án" })
      const r = await dbQuery(`SELECT lifecycle, research_context, tags FROM ai_portal.projects WHERE id = $1::uuid`, [p.projectId])
      projectRow = (r.rows[0] as typeof projectRow) ?? null
    }

    const ctxRes = await getPersonalContextForSearch(user.id, { stage: p.stage, projectRow })
    const { arm, experimentOn } = await resolveArm(user.id, ctxRes.personalizationOff)
    ctxRes.ctx.arm = arm

    const out = await searchLiterature({
      query: p.query,
      filters: p.filters,
      sources: p.sources,
      page: p.page,
      pageSize: p.pageSize,
      arm,
      stage: ctxRes.ctx.stage,
      personal: ctxRes.ctx,
      targetVenue: ctxRes.targetVenue,
    })

    if (p.page === 1) {
      void recordEvent({
        userId: user.id,
        type: "search",
        arm,
        objectType: "literature",
        payload: {
          query: p.query.slice(0, 200),
          stage: ctxRes.ctx.stage ?? null,
          filters: { ...p.filters, sources: p.sources ?? null },
          resultCount: out.total,
          translated: !!out.translatedQuery,
          projectId: p.projectId ?? null,
        },
      })
      if (experimentOn) void recordEvent({ userId: user.id, type: "experiment_exposure", arm, payload: { experiment: EXPERIMENT_KEY, arm, surface: "literature" } })
    }
    res.json({ ...out, stage: ctxRes.ctx.stage ?? null })
  } catch (e) {
    console.error("[literature] search lỗi:", (e as Error)?.message || e)
    res.status(500).json({ error: "Không tra cứu được, vui lòng thử lại" })
  }
})

// Lấy trọn kết quả của câu vừa tìm. Đây không phải một lượt tìm mới nên không ghi sự kiện hành vi.
router.post("/export", async (req: Request, res: Response) => {
  try {
    const user = await requireUser(req, res)
    if (!user) return
    if (!exportLimiter.take(user.id)) return res.status(429).json({ error: "Quá nhiều yêu cầu, vui lòng thử lại sau một phút" })
    const p = parseSearchBody(req.body)
    if ("error" in p) return res.status(400).json({ error: p.error })
    const out = await searchLiterature({ query: p.query, filters: p.filters, sources: p.sources, page: 1, pageSize: 1, everything: true, arm: "control" })
    res.json({ items: out.items, total: out.total })
  } catch (e) {
    console.error("[literature] export lỗi:", (e as Error)?.message || e)
    res.status(500).json({ error: "Không lấy được kết quả, vui lòng thử lại" })
  }
})

router.get("/recommend", async (req: Request, res: Response) => {
  try {
    const user = await requireUser(req, res)
    if (!user) return
    const projectId = typeof req.query.projectId === "string" && /^[0-9a-f-]{36}$/i.test(req.query.projectId) ? req.query.projectId : undefined
    let projectRow: { lifecycle?: unknown; research_context?: unknown; tags?: unknown } | null = null
    if (projectId) {
      const access = await getProjectAccess(projectId, user.id, user.email)
      if (!access) return res.status(404).json({ error: "Không tìm thấy dự án" })
      const r = await dbQuery(`SELECT lifecycle, research_context, tags FROM ai_portal.projects WHERE id = $1::uuid`, [projectId])
      projectRow = (r.rows[0] as typeof projectRow) ?? null
    }
    const ctxRes = await getPersonalContextForSearch(user.id, { projectRow })
    const { arm } = await resolveArm(user.id, ctxRes.personalizationOff)
    if (arm === "control") return res.json({ items: [], arm, reason: "control" })

    const { input, exclude } = await loadRecommendInput(user.id, user.email, { projectId, interests: ctxRes.ctx.interests })
    const queries = pickQueries(buildSignals(applyLevelsToRecommendInput(input, ctxRes.levels)))
    if (queries.length === 0) return res.json({ items: [], arm, reason: "no_signal", basedOn: [] })

    // Khoá cache theo chính bộ truy vấn: tìm hay sửa dự án làm đổi tín hiệu thì gợi ý đổi theo ngay.
    const cacheKey = makeCacheKey("recommend", { v: 2, user: user.id, project: projectId ?? null, queries: queries.map((s) => s.text) })
    const hit = await pgCache.get<{ items: Recommended[]; basedOn: Because[] }>(cacheKey)
    if (hit && Array.isArray(hit.items)) {
      const dropped = new Set(exclude.keys)
      return res.json({ ...hit, items: hit.items.filter((p) => !dropped.has(p.key)), arm, cached: true })
    }

    if (!recommendLimiter.take(user.id)) return res.status(429).json({ error: "Quá nhiều yêu cầu, thử lại sau" })

    const results: Parameters<typeof mergeRecommendations>[0] = []
    // Hai truy vấn một lượt để không dồn nguồn ngoài tới mức bị giới hạn.
    for (let i = 0; i < queries.length; i += 2) {
      results.push(
        ...(await Promise.all(
          queries.slice(i, i + 2).map(async (signal) => {
            try {
              const r = await searchLiterature({
                query: signal.text,
                filters: { yearFrom: new Date().getFullYear() - 6 },
                page: 1,
                pageSize: 20,
                arm,
                stage: ctxRes.ctx.stage,
                personal: ctxRes.ctx,
                targetVenue: ctxRes.targetVenue,
              })
              return { signal, translated: r.translatedQuery, items: r.items }
            } catch {
              return { signal, items: [] }
            }
          })
        ))
      )
    }
    const items = mergeRecommendations(results, exclude)
    const payload = { items, basedOn: queries.map((s) => ({ kind: s.kind, label: s.label })) }
    if (items.length) await pgCache.set(cacheKey, "recommend", { kind: "recommend" }, payload, RECOMMEND_TTL_MS)
    void recordEvent({ userId: user.id, type: "suggestion_shown", arm, payload: { surface: "literature_recommend", count: items.length } })
    res.json({ ...payload, arm })
  } catch (e) {
    console.error("[literature] recommend lỗi:", (e as Error)?.message || e)
    res.status(500).json({ error: "Không lấy được gợi ý" })
  }
})

// «Nên đọc ở giai đoạn này» trên trang dự án. Truy vấn tự động nên không ghi là lượt tìm của người dùng.
router.get("/stage-reading", async (req: Request, res: Response) => {
  try {
    const user = await requireUser(req, res)
    if (!user) return
    const projectId = typeof req.query.projectId === "string" && /^[0-9a-f-]{36}$/i.test(req.query.projectId) ? req.query.projectId : undefined
    if (!projectId) return res.status(400).json({ error: "Thiếu projectId" })
    if (!(await getProjectAccess(projectId, user.id, user.email))) return res.status(404).json({ error: "Không tìm thấy dự án" })
    const r = await dbQuery(`SELECT name, tags, research_context, lifecycle FROM ai_portal.projects WHERE id = $1::uuid`, [projectId])
    const row = r.rows[0] as { name?: string; tags?: unknown; research_context?: unknown; lifecycle?: unknown } | undefined
    if (!row) return res.status(404).json({ error: "Không tìm thấy dự án" })

    const current = stageFromLifecycle(row.lifecycle) ?? "explore"
    const stage = isStageId(req.query.stage) ? req.query.stage : current
    const ctxRes = await getPersonalContextForSearch(user.id, { projectRow: row, stage })
    const { arm } = await resolveArm(user.id, ctxRes.personalizationOff)

    const rc = normalizeResearchContext(row.research_context)
    const plan = readingPlan(stage, {
      topic: projectTopic({ name: String(row.name ?? ""), keywords: projectKeywordsOf(rc, Array.isArray(row.tags) ? (row.tags as string[]) : null), question: rc.researchQuestion }),
      methods: METHOD_CATALOG.filter((m) => rc.methods?.includes(m.code)),
      targetVenue: targetVenueOf(row.research_context),
      adviceQueries: getAdviceForProject(row)
        .filter((a) => a.severity !== "info" && a.literatureQuery)
        .map((a) => a.literatureQuery!),
    })
    const base = {
      stage,
      currentStage: current,
      questions: plan.questions,
      guides: plan.guides,
      tools: plan.tools,
      resources: parseInstanceResources(await readAppSetting("STAGE_READING_RESOURCES")).filter((x) => x.stage === stage),
    }
    if (!plan.groups.length) return res.json({ ...base, groups: [], reason: "no_topic" })

    const cacheKey = makeCacheKey("recommend", { stageReading: 1, user: user.id, project: projectId, stage, queries: plan.groups.map((g) => g.text) })
    const hit = await pgCache.get<{ groups: ReturnType<typeof mergeGroups> }>(cacheKey)
    if (hit && Array.isArray(hit.groups)) return res.json({ ...base, groups: hit.groups, cached: true })
    if (!stageReadingLimiter.take(user.id)) return res.status(429).json({ error: "Quá nhiều yêu cầu, thử lại sau" })

    const { exclude } = await loadRecommendInput(user.id, user.email, { projectId, interests: [] })
    const results: Parameters<typeof mergeGroups>[0] = []
    for (let i = 0; i < plan.groups.length; i += 2) {
      results.push(
        ...(await Promise.all(
          plan.groups.slice(i, i + 2).map(async (group) => {
            try {
              const out = await searchLiterature({
                query: group.text,
                filters: {
                  types: group.types,
                  oaOnly: group.oaOnly,
                  yearFrom: group.yearsBack ? new Date().getFullYear() - group.yearsBack : undefined,
                },
                page: 1,
                pageSize: 50,
                arm,
                stage,
                personal: ctxRes.ctx,
                targetVenue: ctxRes.targetVenue,
              })
              return { group, translated: out.translatedQuery, items: out.items }
            } catch {
              return { group, items: [] }
            }
          })
        ))
      )
    }
    const groups = mergeGroups(results, exclude.keys)
    if (groups.length) await pgCache.set(cacheKey, "recommend", { kind: "recommend" }, { groups }, RECOMMEND_TTL_MS)
    void recordEvent({ userId: user.id, type: "suggestion_shown", arm, payload: { surface: "stage_reading", stage, count: groups.reduce((n, g) => n + g.papers.length, 0) } })
    res.json({ ...base, groups })
  } catch (e) {
    console.error("[literature] stage-reading lỗi:", (e as Error)?.message || e)
    res.status(500).json({ error: "Không lấy được gợi ý đọc" })
  }
})

router.get("/store", async (req: Request, res: Response) => {
  const user = await requireUser(req, res)
  if (!user) return
  try {
    res.json(await browseStore(paramInt(req.query.page, 1, 10_000) ?? 1, paramInt(req.query.pageSize, 1, 100) ?? 20))
  } catch (e) {
    console.error("[literature] đọc kho lỗi:", (e as Error)?.message || e)
    res.status(502).json({ error: "Không đọc được kho bài báo" })
  }
})

router.get("/sources", async (req: Request, res: Response) => {
  const user = await requireUser(req, res)
  if (!user) return
  res.json({
    sources: enabledSources(ALL_SOURCES).map((s) => {
      const configured = s.isConfigured()
      const br = breakerSnapshot(s.id)
      return {
        id: s.id,
        label: s.label,
        requiresKey: s.requiresKey,
        configured,
        available: configured && !br.open,
        note: !configured ? (s.requiresKey ? "needs_key" : "disabled") : br.open ? "paused" : "ok",
      }
    }),
  })
})

export default router
