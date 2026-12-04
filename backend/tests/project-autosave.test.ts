/** Logic tự lưu của hộp chỉnh sửa dự án (frontend/lib/project-autosave.ts — thuần TypeScript, thử được bằng node). */
import { test } from "node:test"
import assert from "node:assert/strict"
import { applySaved, buildProjectPatch, contextToForm, createAutosaver, type ProjectDraft, type SaveState } from "../../frontend/lib/project-autosave"
import { defaultLifecycle } from "../src/lib/project-lifecycle"

const draft = (): ProjectDraft => ({
  name: "Dự án",
  description: "",
  tags: [],
  icon: "FolderKanban",
  members: [{ email: "a@x.vn", role: "editor" }],
  lifecycle: defaultLifecycle(),
  context: contextToForm(null),
})

test("không đổi gì → không lưu; mở dự án rồi đóng không ghi đè dữ liệu", () => {
  assert.equal(buildProjectPatch(draft(), draft(), "owner"), null)
  const d = draft()
  d.context.researchQuestion = "   "
  assert.equal(buildProjectPatch(draft(), d, "owner"), null)
})

test("gõ câu hỏi → chỉ gửi đúng trường đó; xoá trắng → gửi null", () => {
  const d = draft()
  d.context.researchQuestion = "Câu 1?\nCâu 2?\n"
  assert.deepEqual(buildProjectPatch(draft(), d, "editor"), { research_context_patch: { researchQuestion: "Câu 1?\nCâu 2?" } })
  const base = draft()
  base.context = contextToForm({ researchQuestion: "cũ", keywords: ["k"], sampleSize: 10 })
  const cleared = structuredClone(base)
  cleared.context.researchQuestion = ""
  cleared.context.keywords = []
  cleared.context.sampleSize = ""
  assert.deepEqual(buildProjectPatch(base, cleared, "owner"), { research_context_patch: { researchQuestion: null, keywords: null, sampleSize: null } })
})

test("cỡ mẫu đang gõ sai thì chưa gửi cỡ mẫu, các trường khác vẫn lưu", () => {
  const d = draft()
  d.context.sampleSize = "0"
  d.context.dataType = "panel"
  assert.deepEqual(buildProjectPatch(draft(), d, "owner"), { research_context_patch: { dataType: "panel" } })
})

test("quyền: biên tập không gửi tên/thành viên; người xem không gửi gì; tên trống không gửi", () => {
  const d = draft()
  d.name = "Tên mới"
  d.members = []
  d.context.researchQuestion = "q?"
  assert.deepEqual(buildProjectPatch(draft(), d, "editor"), { research_context_patch: { researchQuestion: "q?" } })
  assert.equal(buildProjectPatch(draft(), d, "viewer"), null)
  assert.deepEqual(Object.keys(buildProjectPatch(draft(), d, "owner")!).sort(), ["members", "name", "research_context_patch"])
  const empty = draft()
  empty.name = "  "
  assert.equal(buildProjectPatch(draft(), empty, "owner"), null)
})

test("vòng đời gửi kèm bản gốc; sau khi lưu thì hết thay đổi, trường chưa gửi vẫn còn chờ", () => {
  const base = draft()
  const d = draft()
  d.lifecycle.stages[0].status = "doing"
  d.name = ""
  d.context.sampleSize = "-5"
  d.context.keywords = ["a"]
  const patch = buildProjectPatch(base, d, "owner")!
  assert.deepEqual(patch.lifecycle_base, base.lifecycle)
  assert.deepEqual(patch.lifecycle, d.lifecycle)
  const next = applySaved(base, d, patch)
  assert.equal(next.name, "Dự án", "tên trống chưa được coi là đã lưu")
  assert.equal(next.context.sampleSize, "")
  assert.equal(buildProjectPatch(next, d, "owner"), null)
})

const tick = () => new Promise((r) => setTimeout(r, 0))

function harness(send: (n: number) => Promise<void>) {
  let value = 0
  let saved = 0
  const sent: number[] = []
  const states: SaveState[] = []
  const saver = createAutosaver<number>({
    delayMs: 5,
    next: () => {
      if (value === saved) return null
      const v = value
      return { patch: v, commit: () => void (saved = v) }
    },
    send: async (v) => {
      sent.push(v)
      await send(v)
    },
    onState: (s) => void states.push(s),
  })
  return { saver, sent, states, set: (v: number) => ((value = v), saver.schedule()), saved: () => saved }
}

test("tự lưu: gõ liên tục chỉ gửi sau khi ngừng gõ", async () => {
  const h = harness(async () => {})
  h.set(1)
  h.set(2)
  h.set(3)
  await new Promise((r) => setTimeout(r, 40))
  assert.deepEqual(h.sent, [3])
  assert.equal(h.states.at(-1), "saved")
})

test("tự lưu: sửa tiếp khi đang gửi thì gửi thêm lần nữa, không chạy chồng nhau", async () => {
  let release!: () => void
  const gate = new Promise<void>((r) => (release = r))
  const h = harness(async (v) => {
    if (v === 1) await gate
  })
  h.set(1)
  const first = h.saver.flush()
  await tick()
  h.set(2)
  const second = h.saver.flush()
  await tick()
  assert.deepEqual(h.sent, [1])
  release()
  assert.equal(await first, true)
  assert.equal(await second, true)
  assert.deepEqual(h.sent, [1, 2])
  assert.equal(h.saved(), 2)
})

test("tự lưu: lỗi thì báo lỗi, giữ thay đổi, lưu lại được", async () => {
  let fail = true
  const h = harness(async () => {
    if (fail) throw new Error("mất mạng")
  })
  h.set(7)
  assert.equal(await h.saver.flush(), false)
  assert.equal(h.states.at(-1), "error")
  assert.equal(h.saved(), 0)
  fail = false
  assert.equal(await h.saver.flush(), true)
  assert.equal(h.saved(), 7)
})
