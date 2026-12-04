// Tự lưu hộp chỉnh sửa dự án: gõ hay chọn gì là lưu, không cần bấm nút.
// Chỉ gửi những trường người dùng đã đổi so với bản vừa tải, để bản cũ trên máy này không đè phần người khác vừa lưu.
// Thuần TypeScript (không React, import tương đối) để thử được bằng node: backend/tests/project-autosave.test.ts.
import type { ProjectLifecycle } from "./project-lifecycle"
import type { DataType, DependentType, ProjectResearchContext } from "./api/project-context"

/** Khớp LIMITS ở backend/src/lib/project-context.ts. */
export const RQ_MAX = 5000
export const PLANNED_DATA_MAX = 3000
const SAMPLE_MAX = 10_000_000

export interface ContextForm {
  researchQuestion: string
  independentVars: string[]
  dependentVars: string[]
  dataType: DataType | ""
  dependentType: DependentType | ""
  methods: string[]
  plannedData: string
  keywords: string[]
  sampleSize: string
}

export interface MemberEntry {
  email: string
  role: "editor" | "viewer"
}

export interface ProjectDraft {
  name: string
  description: string
  tags: string[]
  icon: string
  members: MemberEntry[]
  lifecycle: ProjectLifecycle
  context: ContextForm
}

export type ResearchContextPatch = { [K in keyof ProjectResearchContext]?: ProjectResearchContext[K] | null }

export interface ProjectPatch {
  name?: string
  description?: string | null
  tags?: string[]
  icon?: string
  members?: MemberEntry[]
  lifecycle?: ProjectLifecycle
  lifecycle_base?: ProjectLifecycle
  research_context_patch?: ResearchContextPatch
}

export function contextToForm(v: ProjectResearchContext | null | undefined): ContextForm {
  const c = v ?? {}
  return {
    researchQuestion: c.researchQuestion ?? "",
    independentVars: c.independentVars ?? [],
    dependentVars: c.dependentVars ?? [],
    dataType: c.dataType ?? "",
    dependentType: c.dependentType ?? "",
    methods: c.methods ?? [],
    plannedData: c.plannedData ?? "",
    keywords: c.keywords ?? [],
    sampleSize: c.sampleSize != null ? String(c.sampleSize) : "",
  }
}

export function sampleSizeValid(s: string): boolean {
  return s.trim() === "" || (Number(s) >= 1 && Number(s) <= SAMPLE_MAX)
}

/** Giá trị sẽ lưu của một trường bối cảnh; null = trống (xoá trường). */
function contextValue<K extends keyof ContextForm>(form: ContextForm, key: K): unknown {
  const v = form[key]
  if (Array.isArray(v)) return v.length ? v : null
  const s = (v as string).trim()
  if (!s) return null
  return key === "sampleSize" ? Math.floor(Number(s)) : s
}

const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b)
const memberList = (m: MemberEntry[]) => m.map((x) => ({ email: x.email, role: x.role }))

/** Phần cần gửi lên server; null = không có gì phải lưu. */
export function buildProjectPatch(base: ProjectDraft, draft: ProjectDraft, role: "owner" | "editor" | "viewer"): ProjectPatch | null {
  if (role === "viewer") return null
  const patch: ProjectPatch = {}
  if (role === "owner") {
    const name = draft.name.trim()
    if (name && name !== base.name.trim()) patch.name = name
    if (draft.description.trim() !== base.description.trim()) patch.description = draft.description.trim() || null
    if (!same(draft.tags, base.tags)) patch.tags = draft.tags
    if (draft.icon !== base.icon) patch.icon = draft.icon
    if (!same(memberList(draft.members), memberList(base.members))) patch.members = memberList(draft.members)
  }
  // Cả hai đều đã qua normalizeLifecycle khi nạp nên so chuỗi là đủ.
  if (!same(base.lifecycle, draft.lifecycle)) {
    patch.lifecycle = draft.lifecycle
    patch.lifecycle_base = base.lifecycle
  }
  const context: Record<string, unknown> = {}
  for (const key of Object.keys(draft.context) as (keyof ContextForm)[]) {
    if (key === "sampleSize" && !sampleSizeValid(draft.context.sampleSize)) continue
    const next = contextValue(draft.context, key)
    if (!same(next, contextValue(base.context, key))) context[key] = next
  }
  if (Object.keys(context).length) patch.research_context_patch = context as ResearchContextPatch
  return Object.keys(patch).length ? patch : null
}

/** Bản gốc mới sau khi server nhận `patch`: chỉ những trường đã gửi được coi là đã lưu. */
export function applySaved(base: ProjectDraft, sent: ProjectDraft, patch: ProjectPatch): ProjectDraft {
  const next: ProjectDraft = { ...base, context: { ...base.context } }
  if (patch.name !== undefined) next.name = sent.name
  if (patch.description !== undefined) next.description = sent.description
  if (patch.tags !== undefined) next.tags = sent.tags
  if (patch.icon !== undefined) next.icon = sent.icon
  if (patch.members !== undefined) next.members = sent.members
  if (patch.lifecycle !== undefined) next.lifecycle = sent.lifecycle
  for (const key of Object.keys(patch.research_context_patch ?? {}) as (keyof ContextForm)[]) {
    ;(next.context as unknown as Record<string, unknown>)[key] = sent.context[key]
  }
  return next
}

export type SaveState = "idle" | "pending" | "saving" | "saved" | "error"

export interface Autosaver {
  /** Gọi sau mỗi thay đổi: lưu khi người dùng ngừng gõ `delayMs`. */
  schedule: () => void
  /** Lưu ngay mọi thay đổi còn lại (đóng hộp thoại, chuyển trang). false = còn thay đổi chưa lưu được. */
  flush: () => Promise<boolean>
  /** Huỷ lịch chờ (xoá dự án, đổi dự án). */
  dispose: () => void
}

export function createAutosaver<P>(opts: {
  delayMs: number
  next: () => { patch: P; commit: () => void } | null
  send: (patch: P) => Promise<void>
  onState: (state: SaveState, error?: Error) => void
}): Autosaver {
  let timer: ReturnType<typeof setTimeout> | null = null
  let queue: Promise<boolean> = Promise.resolve(true)
  let disposed = false

  const clear = () => {
    if (timer) clearTimeout(timer)
    timer = null
  }

  const run = async (): Promise<boolean> => {
    // Người dùng có thể sửa tiếp trong lúc gửi: lặp vài lần cho tới khi hết thay đổi.
    for (let i = 0; i < 5; i++) {
      const job = opts.next()
      if (!job) return true
      opts.onState("saving")
      try {
        await opts.send(job.patch)
      } catch (e) {
        opts.onState("error", e as Error)
        return false
      }
      job.commit()
      if (!opts.next()) {
        opts.onState("saved")
        return true
      }
    }
    return false
  }

  // Các lần lưu nối đuôi nhau, không bao giờ chạy chồng.
  const flush = () => {
    clear()
    queue = queue.then(run, run)
    return queue
  }

  return {
    schedule: () => {
      if (disposed) return
      const waiting = timer !== null
      clear()
      if (!opts.next()) {
        if (waiting) opts.onState("saved")
        return
      }
      opts.onState("pending")
      timer = setTimeout(() => void flush(), opts.delayMs)
    },
    flush,
    dispose: () => {
      disposed = true
      clear()
    },
  }
}
