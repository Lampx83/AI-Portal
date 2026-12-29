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
 * Ghi chú chèn trước kết quả hàm dự báo. `score` có thì ghi đạt/chưa đạt so với từng mã.
 * Trả "" khi không có dữ liệu hoặc không mã nào khớp.
 */
export function cutoffTableNote(nganh: string[], score?: number | null): string {
  if (!nganh?.length) return ""
  const rows = loadRows()
  if (!rows.length) return ""
  const hits = matchRows(rows, nganh)
    .sort((a, b) => b.cut - a.cut)
    .slice(0, 14)
  if (!hits.length) return ""
  const lines = hits.map((r) => {
    const label = r.sub
      ? `${r.code} — chuyên ngành ${r.name.replace(/^\(\d+\)\s*/, "")} (điểm chuẩn chung của cả mã ${r.code})`
      : `${r.code || "(không có mã riêng)"} — ${r.name}`
    const prev = r.cut25 != null ? `; năm 2025: ${fmt(r.cut25)}` : ""
    const cmp =
      score != null ? (score >= r.cut ? ` → ${fmt(score)} ĐẠT mức này` : ` → ${fmt(score)} CHƯA ĐẠT (thiếu ${fmt(r.cut - score)})`) : ""
    return `- ${label}: điểm chuẩn năm 2026 = ${fmt(r.cut)}${prev}${cmp}`
  })
  return [
    "BẢNG ĐIỂM CHUẨN NĂM 2026 (chính thức, Hội đồng tuyển sinh kết luận 08/8/2026) của MỌI mã có tên khớp câu hỏi, lấy thẳng từ dữ liệu Thông tin tuyển sinh:",
    ...lines,
    "QUY TẮC: mỗi con số chỉ thuộc đúng mã ghi cạnh nó; mã chuẩn (dạng 7xxxxxx) và mã EP/CLC/TT/POHE là chương trình khác nhau. KHÔNG gán số của mã này cho mã khác, KHÔNG thêm mã hay số ngoài bảng. Nêu mã chuẩn trước; mã tiếng Anh/Tiên tiến cần thêm điều kiện tiếng Anh. Đây là số năm 2026, điểm chuẩn 2027 chưa có.",
  ].join("\n")
}
