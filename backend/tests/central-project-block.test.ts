/** Khối "dự án đang chọn" trong lời nhắc của Trợ lý chính (lib/central-project-block.ts). */
import { test } from "node:test"
import assert from "node:assert/strict"
import { readFileSync } from "node:fs"
import { join } from "node:path"
import { formatNamedProjectBlockForCentral, formatProjectBlockForCentral, stripInventedProjectLinks } from "../src/lib/central-project-block"

const front = (file: string) => readFileSync(join(__dirname, "../../frontend", file), "utf8")
/** Nhãn thật trên giao diện, đọc từ tệp ngôn ngữ để lời hướng dẫn không lệch khi đổi tên nút/tab. */
function label(file: string, key: string): string {
  const m = front(file).match(new RegExp(`"${key.replace(/\./g, "\\.")}":\\s*"([^"]+)"`))
  assert.ok(m, `${file}: thiếu ${key}`)
  return m![1]
}

const project = { name: "Dự án A", description: "Mô tả A", lifecycle: null, research_context: null, isMember: true }

test("hướng dẫn nhập câu hỏi nghiên cứu: đúng hộp, đúng tab, đúng thẻ, tự lưu", () => {
  const block = formatProjectBlockForCentral(project)
  const advice = "lib/i18n/locales/project-advice.ts"
  for (const name of [
    label("lib/i18n/locales/vi.ts", "projectEdit.title"),
    label("lib/i18n/locales/vi.ts", "lifecycle.tab"),
    label("lib/i18n/locales/vi.ts", "lifecycle.infoTab"),
    label(advice, "padv.tab"),
    label(advice, "padv.rqCard.title"),
    label(advice, "padv.rqCard.add"),
    label(advice, "padv.rqCard.edit"),
    label(advice, "padv.auto.close"),
  ]) {
    assert.ok(block.includes(`«${name}»`), name)
  }
  assert.match(block, /TỰ ĐỘNG LƯU/)
  assert.match(block, /KHÔNG có nút «Lưu» hay «Cập nhật»/)
  assert.match(block, /KHÔNG phải ô câu hỏi nghiên cứu/)
  assert.match(block, /không ghi nguồn/i)
  assert.ok(block.length < 2200, `khối quá dài: ${block.length}`)
})

test("bối cảnh đã lưu được đưa vào lời nhắc", () => {
  const block = formatProjectBlockForCentral({
    ...project,
    research_context: { researchQuestion: "X tác động đến Y thế nào?", dependentVars: ["Y"], methods: ["ols"] },
  })
  assert.match(block, /Tên dự án: Dự án A/)
  assert.match(block, /Mô tả: Mô tả A/)
  assert.match(block, /X tác động đến Y thế nào\?/)
  assert.doesNotMatch(block, /chưa được lưu/)
})

test("thành viên, chưa lưu câu hỏi → nói rõ là chưa có", () => {
  assert.match(formatProjectBlockForCentral(project), /Câu hỏi nghiên cứu: chưa được lưu/)
  assert.match(formatProjectBlockForCentral({ ...project, research_context: { keywords: ["a"] } }), /Câu hỏi nghiên cứu: chưa được lưu/)
})

test("không phải thành viên: không lộ bối cảnh, cũng không khẳng định là chưa có", () => {
  const block = formatProjectBlockForCentral({ ...project, isMember: false, research_context: { researchQuestion: "Bí mật?" } })
  assert.doesNotMatch(block, /Bí mật/)
  assert.doesNotMatch(block, /chưa được lưu/)
})

test("chỉ biết tên dự án: vẫn có hướng dẫn giao diện", () => {
  const block = formatNamedProjectBlockForCentral("Dự án B")
  assert.match(block, /Tên dự án: Dự án B/)
  assert.match(block, /«Bối cảnh nghiên cứu»/)
  assert.doesNotMatch(block, /chưa được lưu/)
})

test("dự án không phải công cụ: bỏ liên kết bịa, giữ chữ và liên kết công cụ thật", () => {
  assert.equal(
    stripInventedProjectLinks("Mở [Dự án A](/tools/projects) hoặc [Dự án](/tools/project?rid=1), rồi [Viết](/tools/writium).", ["writium"]),
    "Mở Dự án A hoặc Dự án, rồi [Viết](/tools/writium)."
  )
  assert.equal(stripInventedProjectLinks("[Dự án](/tools/projects)", ["projects"]), "[Dự án](/tools/projects)")
  assert.match(formatProjectBlockForCentral(project), /«Dự án của tôi»/)
  assert.ok(formatProjectBlockForCentral(project).includes(`«${label("lib/i18n/locales/vi.ts", "projects.myProjects")}»`))
})
