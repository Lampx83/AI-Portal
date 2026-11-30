import { test } from "node:test"
import assert from "node:assert/strict"
import { extractPhrases, inferInterests, normalizeTopicKey, tokenize } from "../src/lib/interests/infer"

const NOW = new Date("2026-11-30T00:00:00Z")
const daysAgo = (n: number) => new Date(NOW.getTime() - n * 86_400_000)
const search = (q: string, ago = 1) => ({ type: "search", payload: { query: q }, createdAt: daysAgo(ago) })

test("normalizeTopicKey: bỏ dấu, chữ thường, gộp số nhiều tiếng Anh", () => {
  assert.equal(normalizeTopicKey("Kinh tế lượng"), "kinh te luong")
  assert.equal(normalizeTopicKey("KINH TE LUONG"), "kinh te luong")
  assert.equal(normalizeTopicKey("Learning Analytics"), "learning analytics")
  assert.equal(normalizeTopicKey("students"), "student")
  assert.equal(normalizeTopicKey("analysis"), "analysis") // không cắt «is»
  assert.equal(normalizeTopicKey("Đại học"), "dai hoc")
  assert.equal(normalizeTopicKey("   "), "")
})

test("tokenize: bỏ số thuần, giữ chữ có dấu", () => {
  assert.deepEqual(tokenize("Mô hình PLS-SEM 2024"), ["mô", "hình", "pls", "sem"])
})

test("extractPhrases: từ dừng ngắt cụm; cụm 2 từ và từ đơn tiếng Anh", () => {
  const keys = extractPhrases("learning analytics in higher education").map((p) => p.key)
  assert.ok(keys.includes("learning analytics"))
  assert.ok(keys.includes("higher education"))
  assert.ok(!keys.includes("analytics higher"), "không ghép qua từ dừng")
  const vi = extractPhrases("ảnh hưởng của chuyển đổi số đến sinh viên").map((p) => p.key)
  assert.ok(vi.includes("chuyen doi"))
  assert.ok(vi.includes("doi so"))
  assert.ok(!vi.includes("anh huong cua"))
})

test("extractPhrases: cụm chung chung bị loại", () => {
  const keys = extractPhrases("nghiên cứu").map((p) => p.key)
  assert.ok(!keys.includes("nghien cuu"))
})

test("một lần tìm lẻ không sinh sở thích; lặp lại ≥ 2 lần thì có, kèm bằng chứng", () => {
  const one = inferInterests({ now: NOW, events: [search("learning analytics")] })
  assert.equal(one.length, 0)
  const three = inferInterests({ now: NOW, events: [search("learning analytics", 1), search("Learning Analytics", 2), search("learning analytics", 3)] })
  const top = three.find((i) => i.key === "learning analytics")
  assert.ok(top, "phải có chủ đề learning analytics")
  assert.equal(top!.source, "inferred")
  assert.ok(top!.weight > 0.4 && top!.weight <= 1)
  assert.ok(top!.evidence.some((e) => e.includes("tìm kiếm") && e.includes("3 lần")), JSON.stringify(top!.evidence))
})

test("phân rã theo thời gian: tín hiệu mới nặng hơn tín hiệu 90 ngày trước", () => {
  const recent = inferInterests({ now: NOW, events: [search("kinh tế lượng", 1), search("kinh tế lượng", 2)] })
  const old = inferInterests({ now: NOW, events: [search("kinh tế lượng", 90), search("kinh tế lượng", 91)] })
  const r = recent.find((i) => i.key === "kinh te luong") ?? recent.find((i) => i.key === "kinh te")
  const o = old.find((i) => i.key === recent[0].key)
  assert.ok(r && o)
  assert.ok(r!.weight > o!.weight)
})

test("giữ nhãn gốc có dấu dù khoá bỏ dấu; gộp biến thể không dấu", () => {
  const out = inferInterests({ now: NOW, events: [search("kinh tế lượng", 1), search("kinh te luong", 2)] })
  const it = out.find((i) => i.key === "kinh te")
  assert.ok(it)
  assert.equal(it!.label, "kinh tế") // dạng có dấu thắng khi cùng số lần? (xem chọn nhãn)
})

test("khoá bị chặn (đã bỏ) không được đề xuất lại", () => {
  const events = [search("learning analytics", 1), search("learning analytics", 2)]
  const out = inferInterests({ now: NOW, events, blockedKeys: ["learning analytics"] })
  assert.ok(!out.some((i) => i.key === "learning analytics"))
})

test("từ khoá dự án và tự khai được đề xuất ngay (không cần lặp), tự khai ≥ 0,9", () => {
  const out = inferInterests({ now: NOW, projectKeywords: ["Kiểm định nghiệm đơn vị"], declared: ["Tài chính hành vi"] })
  const kw = out.find((i) => i.key === "kiem dinh nghiem don vi")
  const dc = out.find((i) => i.key === "tai chinh hanh vi")
  assert.ok(kw && kw.source === "inferred" && kw.evidence.some((e) => e.includes("từ khoá dự án")))
  assert.ok(dc && dc.source === "declared" && dc.weight >= 0.9)
})

test("bài đã lưu + thẻ làm tăng trọng số; 👍 tính, 👎 không tính", () => {
  const out = inferInterests({
    now: NOW,
    savedPapers: [
      { title: "Machine learning for credit scoring", tags: ["credit risk"], createdAt: daysAgo(2) },
      { title: "Credit scoring with gradient boosting", createdAt: daysAgo(3) },
    ],
    events: [
      { type: "paper_feedback", payload: { value: -1, query: "blockchain voting" }, createdAt: daysAgo(1) },
      { type: "paper_feedback", payload: { value: -1, query: "blockchain voting" }, createdAt: daysAgo(1) },
    ],
  })
  assert.ok(out.some((i) => i.key === "credit scoring"))
  assert.ok(out.some((i) => i.key === "credit risk"))
  assert.ok(!out.some((i) => i.key.includes("blockchain")), "👎 không phải tín hiệu quan tâm")
})

test("từ đơn bị cụm 2 từ chứa nó nuốt; giới hạn số lượng và sắp giảm dần", () => {
  const events = Array.from({ length: 4 }, (_, i) => search("sentiment analysis", i + 1))
  const out = inferInterests({ now: NOW, events, limit: 5 })
  assert.ok(out.length <= 5)
  assert.ok(out.some((i) => i.key === "sentiment analysis"))
  assert.ok(!out.some((i) => i.key === "sentiment"), "từ đơn bị cụm nuốt")
  for (let i = 1; i < out.length; i++) assert.ok(out[i - 1].weight >= out[i].weight)
})

test("đầu vào rác không làm hỏng", () => {
  const out = inferInterests({
    now: NOW,
    events: [{ type: "search", payload: { query: 123 as any }, createdAt: "không phải ngày" }, { type: "search", payload: null, createdAt: NOW }],
  })
  assert.deepEqual(out, [])
})
