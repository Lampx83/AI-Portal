/**
 * Bảng điểm chuẩn năm gần nhất lấy thẳng từ dữ liệu app «Thông tin tuyển sinh» (alias
 * neu-admission-info) nếu instance có cài app đó. Instance không có app → trả "" (không ảnh hưởng).
 *
 * Lý do: hàm dự báo chỉ trả MỘT mã chuẩn cho mỗi ngành, mô hình tự thêm các mã khác (EP, CLC, TT…)
 * từ trí nhớ và từng ghép nhầm số (vd gán 24,83 của CLC2 cho mã 7340101). Bảng này liệt kê mọi
 * mã có tên khớp, mỗi số đi kèm đúng mã của nó.
 */
import fs from "fs"
import path from "path"
import { getDataDir } from "../paths"

type Row = { code: string; name: string; major: string; cut: number; cut25: number | null; sub: boolean; norm: string }

const DATA_FILE = path.join(getDataDir(), "apps", "neu-admission-info", "dist", "admission-data.json")
let cache: { at: number; mtime: number; rows: Row[] } = { at: 0, mtime: 0, rows: [] }

export function normVi(t: string): string {
  return String(t || "")
    .toLowerCase()
    .replace(/đ/g, "d")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9 ]+/g, " ")
    .replace(/\s+/g, " ")
    .trim()
}

const num = (v: unknown): number | null => {
  const s = String(v ?? "").trim()
  return /^\d{2}(\.\d+)?$/.test(s) ? parseFloat(s) : null
}

function loadRows(): Row[] {
  try {
    if (Date.now() - cache.at < 60_000) return cache.rows
    const st = fs.statSync(DATA_FILE)
    if (st.mtimeMs === cache.mtime && cache.rows.length) {
      cache.at = Date.now()
      return cache.rows
    }
    const content = JSON.parse(fs.readFileSync(DATA_FILE, "utf8"))?.content || {}
    const rows: Row[] = []
    const seen = new Set<string>()
    for (const key of ["REGULAR_PROGRAMS_2026", "NEW_PROGRAMS_2026"]) {
      let lastCode = ""
      for (const r of (content[key] as Record<string, unknown>[]) || []) {
        let code = String(r.admissionCode || "").trim()
        const name = String(r.admissionName || "").trim()
        const isSubName = /^\(\d+\)/.test(name)
        let sub = false
        if (code) {
          lastCode = code
          sub = isSubName
        } else if (lastCode && isSubName) {
          // Dòng chuyên ngành con "(n) …" thuộc mã ở dòng trên (CLC, TT…)
          code = lastCode
          sub = true
        }
        const cut = num(r.cutoff2026)
        if (!name || cut == null || seen.has(`${code}|${name}`)) continue
        seen.add(`${code}|${name}`)
        const major = String(r.majorName || "").trim()
        rows.push({ code, name, major, cut, cut25: num(r.cutoff2025), sub, norm: normVi(`${name} ${major}`) })
      }
    }
    cache = { at: Date.now(), mtime: st.mtimeMs, rows }
    return rows
  } catch {
    return []
  }
}

const fmt = (x: number) => x.toFixed(2).replace(".", ",")

/** Mã nào có tên chương trình hoặc tên ngành khớp với một trong các tên ngành (hoặc đúng mã). */
function matchRows(rows: Row[], nganh: string[]): Row[] {
  const wanted = nganh.map((n) => normVi(n)).filter((n) => n.length >= 3)
  const codes = nganh.map((n) => n.replace(/\s+/g, "").toUpperCase())
  return rows.filter((r) => {
    if (r.code && codes.includes(r.code.toUpperCase())) return true
    const main = normVi(r.name.replace(/^\(\d+\)\s*/, "").split("/")[0])
    const major = normVi(r.major)
    // Khớp đúng tên ngành/chương trình, hoặc tên ngành bắt đầu bằng tên hỏi ("Logistics" → "Logistics và
    // Quản lý chuỗi cung ứng"). Không khớp kiểu "chứa" để "Quản trị kinh doanh" không kéo theo
    // "Quản trị Kinh doanh quốc tế" (ngành Kinh doanh quốc tế).
    return wanted.some((w) => main === w || major === w || major.startsWith(`${w} `) || main.startsWith(`${w} va `))
  })
}

/**
 * Tên ngành nhắc trong câu khi không có chữ "ngành" ("có nên đăng ký Quản trị kinh doanh không").
 * Chỉ nhận tên ngành (majorName) có trong dữ liệu, cụm dài nhất; bỏ tên trường "Kinh tế Quốc dân".
 */
export function findNganhInText(text: string): string[] {
  const rows = loadRows()
  if (!rows.length) return []
  const q = ` ${normVi(text).replace(/\b(?:truong )?dai hoc kinh te quoc dan\b|\bdhktqd\b/g, " ").replace(/\s+/g, " ")} `
  const names = new Map<string, string>()
  for (const r of rows) {
    const n = normVi(r.major)
    if (n.length >= 5 && q.includes(` ${n} `) && !names.has(n)) names.set(n, r.major)
  }
  const keys = [...names.keys()]
  return keys.filter((k) => !keys.some((o) => o.length > k.length && ` ${o} `.includes(` ${k} `))).map((k) => names.get(k)!)
}

/** Tên các chuyên ngành con của một mã (CLC2 → "Kinh tế Đầu tư, Quản trị nhân lực, …"). */
function subNames(rows: Row[], code: string): string {
  return rows.filter((r) => r.sub && r.code === code).map((r) => r.name.replace(/^\(\d+\)\s*/, "")).join(", ")
}

export type CutoffHit = { code: string; cut: number }

/**
 * Ghi chú chèn trước kết quả hàm dự báo. `score` có thì ghi đạt/chưa đạt so với từng mã.
 * Trả note "" khi không có dữ liệu hoặc không mã nào khớp; `hits` dùng để soát số sau khi trả lời.
 */
export function cutoffTable(nganh: string[], score?: number | null): { note: string; hits: CutoffHit[] } {
  const empty = { note: "", hits: [] as CutoffHit[] }
  if (!nganh?.length) return empty
  const rows = loadRows()
  if (!rows.length) return empty
  const matched = matchRows(rows, nganh)
  // Mỗi mã một dòng (chuyên ngành con gộp vào mã chung).
  const byCode = new Map<string, Row>()
  for (const r of matched) {
    const k = r.code || r.name
    if (!byCode.has(k)) byCode.set(k, r)
  }
  const hits = [...byCode.values()].sort((a, b) => b.cut - a.cut).slice(0, 14)
  if (!hits.length) return empty
  const cmp = (cut: number) =>
    score != null ? (score >= cut ? ` → ${fmt(score)} ĐẠT mức này` : ` → ${fmt(score)} CHƯA ĐẠT (thiếu ${fmt(cut - score)})`) : ""
  const std = hits.filter((r) => /^7\d{6}/.test(r.code) && !r.sub)
  const others = hits.filter((r) => !std.includes(r))
  const head = std.map((r) => `- MÃ CHUẨN ${r.code} — ${r.name}: điểm chuẩn năm 2026 = ${fmt(r.cut)}${cmp(r.cut)}`)
  const rest = others.map((r) => {
    const label = r.sub
      ? `mã ${r.code} (chương trình chung, gồm các chuyên ngành: ${subNames(rows, r.code)})`
      : `mã ${r.code || "(không có mã riêng)"} — ${r.name}`
    return `- ${label}: điểm chuẩn năm 2026 = ${fmt(r.cut)}${cmp(r.cut)}`
  })
  const note = [
    "BẢNG ĐIỂM CHUẨN NĂM 2026 (chính thức, Hội đồng tuyển sinh kết luận 08/8/2026), lấy thẳng từ dữ liệu Thông tin tuyển sinh.",
    ...(head.length ? ["Mã chuẩn của ngành (trả lời câu hỏi chính bằng dòng này):", ...head] : []),
    ...(rest.length ? ["Chương trình KHÁC có cùng ngành (mã riêng, điểm riêng; KHÔNG phải mã chuẩn ở trên):", ...rest] : []),
    "QUY TẮC: mỗi con số chỉ thuộc đúng mã ghi cạnh nó. KHÔNG gán số của mã này cho mã khác, KHÔNG thêm mã hay số ngoài bảng. Kết luận đạt/chưa đạt của ngành theo MÃ CHUẨN; chương trình khác chỉ nêu thêm là lựa chọn khác, nói rõ tên mã (mã tiếng Anh, Tiên tiến, CLC cần thêm điều kiện tiếng Anh). Đây là số năm 2026, điểm chuẩn 2027 chưa có.",
  ].join("\n")
  return { note, hits: hits.map((r) => ({ code: r.code, cut: r.cut })) }
}

/** Giữ tên cũ cho chỗ gọi khác. */
export function cutoffTableNote(nganh: string[], score?: number | null): string {
  return cutoffTable(nganh, score).note
}

/**
 * Soát số sau khi trả lời: ngay sau một mã trong bảng mà mô hình ghi số điểm chuẩn của MÃ KHÁC
 * trong bảng (lỗi ghép nhầm hay gặp), thay bằng đúng số của mã đó. Chỉ sửa khi số sai trùng
 * đúng số của mã khác, để không đụng các số khác (năm 2025, chênh lệch…).
 */
export function fixSwappedCutoffs(answer: string, hits: CutoffHit[]): { text: string; fixed: number } {
  if (!answer || !hits?.length) return { text: answer, fixed: 0 }
  const byCode = new Map(hits.filter((h) => h.code).map((h) => [h.code.toUpperCase(), h.cut]))
  const allCuts = new Set(hits.map((h) => fmt(h.cut)))
  let fixed = 0
  const re = /\b(7\d{6}|EP\d{1,2}|EBBA|EPMP|CLC\d|TT\d|POHE\d{1,2})\b([^\n]{0,90}?)(?<![\d,.])(\d{2}[,.]\d{1,2})(?![\d])/gi
  const text = answer.replace(re, (m, code: string, mid: string, numStr: string) => {
    const want = byCode.get(code.toUpperCase())
    if (want == null) return m
    // Giữa mã và số có một mã khác → số thuộc mã kia, bỏ qua.
    if (/\b(7\d{6}|EP\d{1,2}|CLC\d|TT\d|POHE\d)\b/i.test(mid)) return m
    const got = parseFloat(numStr.replace(",", "."))
    const gotFmt = fmt(got)
    if (Math.abs(got - want) < 0.005 || !allCuts.has(gotFmt)) return m
    fixed++
    const sep = numStr.includes(",") ? "," : "."
    return `${code}${mid}${want.toFixed(2).replace(".", sep)}`
  })
  return { text, fixed }
}


/**
 * Câu nói về Đề án / Kế hoạch tuyển sinh không gắn tháng: dữ liệu lộ trình còn dòng "Tháng 12/2026"
 * nên mô hình hay viết "(dự kiến vào tháng 12/2026)". Chỉ dùng cho instance có công cụ tuyển sinh.
 */
const DEAN_MONTH_RE = /\s*\((?:dự kiến\s*)?(?:trong\s*|vào\s*)?(?:tháng\s*)?12\/2026\)|,?\s*(?:dự kiến\s*)?(?:trong|vào|sau)\s+tháng\s+12(?:\/2026)?/giu
export function stripDeanMonth(answer: string): string {
  return String(answer || "")
    .split("\n")
    .map((line) =>
      line
        .split(/(?<=[.!?])\s+/)
        .map((x) => (/Đề án|Kế hoạch tuyển sinh/i.test(x) ? x.replace(DEAN_MONTH_RE, "") : x))
        .join(" "),
    )
    .join("\n")
}

/**
 * Điều kiện học lực ngành pháp luật (Quy chế sửa đổi QĐ 1962/QĐ-ĐHKTQD): chưa xác minh HSA/SAT có dùng điểm thi
 * tốt nghiệp THPT hay không, nên không để câu trả lời tự gán HSA/SAT vào nhóm "không dùng điểm thi".
 */
const LAW_PAREN_RE = /\s*\((?:tức là|tức|như|ví dụ:?|vd:?|chẳng hạn)[^()]*?\b(?:HSA|SAT)\b[^()]*\)/giu
const LAW_NOTE =
  "Lưu ý: Trường chưa ghi rõ phương thức HSA, SAT có dùng điểm thi tốt nghiệp THPT hay không, nên chưa xác định được " +
  "điều kiện học lực lớp 12 loại giỏi có áp dụng khi xét ngành thuộc lĩnh vực pháp luật bằng HSA, SAT; " +
  "nên hỏi bộ phận tuyển sinh (hotline 0888.128.558)."
export function fixLawInference(answer: string): string {
  const a = String(answer || "")
  if (!/học lực/u.test(a) || !/[Ll]uật|pháp luật/u.test(a)) return a
  let out = a.replace(LAW_PAREN_RE, "")
  if (/\b(HSA|SAT)\b/.test(out) && !out.includes("chưa ghi rõ")) out = out.trimEnd() + "\n\n" + LAW_NOTE
  return out
}
