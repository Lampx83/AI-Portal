import test from "node:test"
import assert from "node:assert/strict"
import { mergeLifecycle, defaultLifecycle, normalizeLifecycle, parseLifecycleInput, type ProjectLifecycle } from "../src/lib/project-lifecycle"

const copy = (l: ProjectLifecycle): ProjectLifecycle => JSON.parse(JSON.stringify(l))
const item = (id: string, text: string, done = false) => ({ id, text, done, assignee: null, due: null, doneBy: null, doneAt: null })

test("mergeLifecycle: thay đổi của hai người ở hai chỗ khác nhau đều được giữ", () => {
  const base = defaultLifecycle()
  base.stages[0].checklist = [item("aaaa1", "Việc A"), item("bbbb2", "Việc B")]
  const current = copy(base) // người khác đã lưu
  current.stages[1].status = "doing"
  current.stages[0].checklist.push(item("cccc3", "Việc C của người khác"))
  current.stages[0].checklist[1].done = true
  const mine = copy(base) // tôi đang sửa trên bản cũ
  mine.stages[0].note = "ghi chú của tôi"
  mine.stages[0].checklist[0].done = true
  mine.stages[0].checklist.push(item("dddd4", "Việc D của tôi"))

  const out = normalizeLifecycle(mergeLifecycle(base, mine, current))
  assert.equal(out.stages[1].status, "doing")
  assert.equal(out.stages[0].note, "ghi chú của tôi")
  assert.deepEqual(
    out.stages[0].checklist.map((c) => [c.id, c.done]),
    [["aaaa1", true], ["bbbb2", true], ["cccc3", false], ["dddd4", false]]
  )
})

test("mergeLifecycle: mục tôi xoá thì mất; cùng sửa một trường thì lấy của người lưu sau", () => {
  const base = defaultLifecycle()
  base.stages[0].checklist = [item("aaaa1", "Việc A"), item("bbbb2", "Việc B")]
  base.stages[2].dueDate = "2026-12-01"
  const current = copy(base)
  current.stages[2].dueDate = "2026-12-10"
  const mine = copy(base)
  mine.stages[0].checklist = [mine.stages[0].checklist[1]]
  mine.stages[2].dueDate = "2026-12-20"
  const out = normalizeLifecycle(mergeLifecycle(base, mine, current))
  assert.deepEqual(out.stages[0].checklist.map((c) => c.id), ["bbbb2"])
  assert.equal(out.stages[2].dueDate, "2026-12-20")
})

test("mergeLifecycle: không đổi gì so với bản gốc thì giữ nguyên bản đang lưu", () => {
  const base = defaultLifecycle()
  const current = copy(base)
  current.stages[0].status = "done"
  current.stages[0].note = "xong"
  const out = normalizeLifecycle(mergeLifecycle(base, copy(base), current))
  assert.equal(out.stages[0].status, "done")
  assert.equal(out.stages[0].note, "xong")
  assert.equal(normalizeLifecycle(mergeLifecycle(null, copy(base), null)).stages.length, 6)
})

test("ghi chú và việc cần làm dài: đầy tối đa ở mọi giai đoạn vẫn lưu nguyên, không bị cắt", () => {
  const full = defaultLifecycle()
  full.stages.forEach((st, i) => {
    st.note = "ạ".repeat(5000)
    st.checklist = Array.from({ length: 20 }, (_, j) => ({ id: `item${i}x${j}`, text: "ể".repeat(500), done: false, assignee: null, due: null, doneBy: null, doneAt: null }))
  })
  const saved = parseLifecycleInput(full)
  assert.equal(saved.stages[5].note.length, 5000)
  assert.equal(saved.stages[5].checklist[19].text.length, 500)
})
