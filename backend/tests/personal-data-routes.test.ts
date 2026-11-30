import { test } from "node:test"
import assert from "node:assert/strict"
import { normalizeIncomingEvent } from "../src/routes/events"
import { normalizeDoi, paperKeyOf, cleanTags } from "../src/routes/saved-papers"
import { anonId, csvCell, eventToCsvRow, resolveRange } from "../src/routes/admin/research-data"
import { cleanLabel, extractDeclaredFromProfile } from "../src/lib/interests/store"

test("normalizeIncomingEvent: lọc loại, chặn experiment_exposure, chuẩn hoá nguồn", () => {
  assert.equal(normalizeIncomingEvent({ type: "hack" }), null)
  assert.equal(normalizeIncomingEvent({ type: "experiment_exposure" }), null)
  assert.equal(normalizeIncomingEvent(null), null)
  assert.equal(normalizeIncomingEvent([]), null)
  const e = normalizeIncomingEvent({ type: "search", payload: { query: "x" }, source: "embed:Annota", objectId: "  abc " })!
  assert.equal(e.type, "search")
  assert.equal(e.source, "embed:annota")
  assert.equal(e.objectId, "abc")
  assert.equal(normalizeIncomingEvent({ type: "search", source: "server" })!.source, "web", "client không tự nhận là server")
  assert.equal(normalizeIncomingEvent({ type: "search", payload: [1] })!.payload, undefined)
})

test("normalizeDoi / paperKeyOf", () => {
  assert.equal(normalizeDoi("https://doi.org/10.1000/ABC.1"), "10.1000/abc.1")
  assert.equal(normalizeDoi("doi: 10.1000/xyz"), "10.1000/xyz")
  assert.equal(normalizeDoi("không phải doi"), null)
  assert.equal(paperKeyOf({ key: "openalex:W123", doi: "10.1000/ABC" }), "doi:10.1000/abc")
  assert.equal(paperKeyOf({ key: "DOI:https://doi.org/10.1000/ABC" }), "doi:10.1000/abc")
  assert.equal(paperKeyOf({ key: "arxiv:2101.00001" }), "arxiv:2101.00001")
  assert.equal(paperKeyOf({ key: "" }), null)
  assert.equal(paperKeyOf({ key: "x".repeat(900) })!.length, 300)
})

test("cleanTags: bỏ trùng không phân biệt hoa/thường, giới hạn số lượng và độ dài", () => {
  assert.deepEqual(cleanTags(["A", "a", " b ", 5, "", "c"]), ["A", "b", "c"])
  assert.equal(cleanTags(Array.from({ length: 50 }, (_, i) => `t${i}`)).length, 20)
  assert.equal(cleanTags(["x".repeat(100)])[0].length, 40)
  assert.deepEqual(cleanTags("không mảng"), [])
})

test("csvCell: chống CSV injection, thoát dấu nháy, giữ số", () => {
  assert.equal(csvCell(-1), "-1")
  assert.equal(csvCell("=HYPERLINK(1)"), "'=HYPERLINK(1)")
  assert.equal(csvCell("-2+3"), "'-2+3")
  assert.equal(csvCell('a "b", c'), '"a ""b"", c"')
  assert.equal(csvCell("dòng 1\ndòng 2"), "dòng 1 dòng 2")
  assert.equal(csvCell(null), "")
})

test("eventToCsvRow: ẩn danh (không lộ user_id, email), truy vấn chỉ khi includeQueries", () => {
  const key = Buffer.from("k".repeat(32))
  const uid = "a1b2c3d4-0000-4000-8000-000000000001"
  const row = {
    id: "7", user_id: uid, type: "search", object_type: "project", object_id: "proj-uuid-secret", arm: "control", source: "web",
    session_key: "sess-1", created_at: new Date("2026-11-30T01:02:03Z"),
    payload: { query: "learning analytics", stage: "review", resultCount: 12, email: "a@b.c", title: "bí mật" },
  }
  const without = eventToCsvRow(row, key, false)
  assert.ok(!without.includes(uid) && !without.includes("learning analytics") && !without.includes("a@b.c") && !without.includes("bí mật"))
  assert.ok(!without.includes("proj-uuid-secret"), "object_id không phải bài báo/công cụ thì bỏ")
  assert.ok(without.includes("review") && without.includes(",12,"))
  const withQ = eventToCsvRow(row, key, true)
  assert.ok(withQ.endsWith("learning analytics"))
  // object_id của bài báo thì giữ
  assert.ok(eventToCsvRow({ ...row, object_type: "paper", object_id: "doi:10.1/x" }, key, false).includes("doi:10.1/x"))
  // ổn định theo khoá, khác khi đổi khoá
  assert.equal(anonId(key, "user", uid), anonId(key, "user", uid.toUpperCase()))
  assert.notEqual(anonId(key, "user", uid), anonId(Buffer.from("z".repeat(32)), "user", uid))
  assert.notEqual(anonId(key, "user", uid), anonId(key, "session", uid))
})

test("resolveRange: mặc định, hợp lệ, sai định dạng, quá dài", () => {
  const now = new Date("2026-11-30T05:00:00Z")
  assert.deepEqual(resolveRange({ days: "7" }, now), { from: "2026-11-24", to: "2026-11-30" })
  assert.deepEqual(resolveRange({ from: "2026-11-01", to: "2026-11-30" }, now), { from: "2026-11-01", to: "2026-11-30" })
  assert.ok("error" in resolveRange({ from: "2026-11-01" }, now))
  assert.ok("error" in resolveRange({ from: "2026-11-30", to: "2026-11-01" }, now))
  assert.ok("error" in resolveRange({ from: "2020-01-01", to: "2026-11-01" }, now))
})

test("cleanLabel / extractDeclaredFromProfile", () => {
  assert.equal(cleanLabel("  Kinh   tế\u0000 lượng  "), "Kinh tế lượng")
  assert.equal(cleanLabel(5), "")
  assert.equal(cleanLabel("x".repeat(200)).length, 80)
  const got = extractDeclaredFromProfile({ interest_topics: "tài chính xanh, học tập thích ứng", interest_fields: ["it_ai", "other"], research_experience: "none" })
  assert.ok(got.includes("tài chính xanh") && got.includes("học tập thích ứng"), JSON.stringify(got))
  assert.ok(got.some((l) => /AI/.test(l)), "lĩnh vực chọn sẵn lấy nhãn tiếng Việt")
  assert.ok(!got.some((l) => /khác/.test(l)), "bỏ «Lĩnh vực khác»")
  assert.deepEqual(extractDeclaredFromProfile(null), [])
  assert.deepEqual(extractDeclaredFromProfile([1]), [])
})
