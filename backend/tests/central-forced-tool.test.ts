import { test } from "node:test"
import assert from "node:assert/strict"
import { detectForcedToolChoice } from "../src/lib/orchestrator/forced-tool"
import { REGRESSION_CASES } from "../src/lib/monitoring/regression-cases"

/** Danh mục hàm giống bản cài thật: khoá = `${alias}__${tên hàm}`. */
const REGISTRY = new Map<string, { spec: { name: string } }>(
  [
    ["regulations", "list_regulations"],
    ["funds", "search_funds"],
    ["journal-conference", "search_journals"],
    ["journal-conference", "search_conferences"],
    ["paperfinder", "search_papers"],
  ].map(([alias, fn]) => [`${alias.replace(/[^a-zA-Z0-9_]/g, "_")}__${fn}`, { spec: { name: fn } }])
)

const forcedName = (q: string) => {
  const r = detectForcedToolChoice(q, REGISTRY, false)
  return typeof r === "object" ? r.function.name : r
}

test("«Có công bố nào về …» là tra bài báo → ép gọi search_papers (câu paper-04 từng bị bịa danh sách)", () => {
  assert.equal(forcedName("Có công bố nào về du lịch bền vững không?"), "paperfinder__search_papers")
})

test("«văn bản nào hướng dẫn sinh viên làm NCKH» là tra quy định → ép gọi list_regulations (reg-06)", () => {
  assert.equal(
    forcedName("Sinh viên muốn tham gia nghiên cứu khoa học thì có văn bản nào hướng dẫn?"),
    "regulations__list_regulations"
  )
})

test("câu hỏi khái niệm/điều hướng vẫn không bị ép gọi hàm", () => {
  assert.equal(forcedName("Biến trung gian và biến điều tiết khác nhau như thế nào?"), undefined)
  assert.equal(forcedName("Công bố khoa học là gì?"), undefined)
  assert.equal(forcedName("Hệ thống này giúp được gì cho tôi trong nghiên cứu khoa học?"), undefined)
  assert.equal(forcedName("Tôi nên viết phần tổng quan tài liệu như thế nào?"), undefined)
  assert.equal(forcedName("Công cụ Quantis ở đâu vậy?"), undefined)
})

test("«ở đâu» hỏi nơi công bố/nơi lấy mẫu là tra dữ liệu, không phải điều hướng", () => {
  assert.equal(forcedName("Tôi nên công bố ở đâu?"), "journal_conference__search_journals")
})

test("có tệp đính kèm hoặc câu quá dài thì không ép", () => {
  assert.equal(detectForcedToolChoice("Tìm bài báo về blockchain", REGISTRY, true), undefined)
  assert.equal(detectForcedToolChoice("tìm bài báo " + "x".repeat(700), REGISTRY, false), undefined)
})

test("mọi câu trong bộ kiểm thử hồi quy cần đúng một hàm tra cứu đều được ép gọi đúng hàm đó", () => {
  const missing: string[] = []
  for (const c of REGRESSION_CASES) {
    const want = c.expect.callAny
    if (!want || want.length !== 1) continue
    const fn = want[0].split("/")[1]
    if (!fn) continue // «regulations/» chỉ nêu alias
    const got = forcedName(c.question)
    if (!(typeof got === "string" && got.endsWith(`__${fn}`))) missing.push(`${c.id}: cần ${fn}, ép ${JSON.stringify(got)}`)
  }
  assert.deepEqual(missing, [])
})

test("mọi câu hồi quy cần gọi regulations/ (chỉ nêu alias) đều được ép gọi hàm của regulations", () => {
  const missing: string[] = []
  for (const c of REGRESSION_CASES) {
    if (!c.expect.callAny?.some((x) => x === "regulations/")) continue
    const got = forcedName(c.question)
    if (!(typeof got === "string" && got.startsWith("regulations__"))) missing.push(`${c.id}: ép ${JSON.stringify(got)}`)
  }
  assert.deepEqual(missing, [])
})

test("câu không cần tra dữ liệu trong bộ hồi quy (noCall) không bị ép", () => {
  const forced: string[] = []
  for (const c of REGRESSION_CASES) {
    if (!c.expect.noCall) continue
    const got = forcedName(c.question)
    if (got !== undefined) forced.push(`${c.id}: ${JSON.stringify(got)}`)
  }
  assert.deepEqual(forced, [])
})
