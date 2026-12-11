import { test } from "node:test"
import assert from "node:assert/strict"
import { parseBufferByExt } from "../src/lib/document-fetcher"

const rows = [
  ["Mã", "Họ tên", "Điểm", "Ngày nộp"],
  ["SV01", "Nguyễn Văn Á", 8.5, new Date(Date.UTC(2026, 11, 11))],
  ["SV02", "Trần Thị Bình", 9, new Date(Date.UTC(2026, 11, 12))],
]

async function workbook(bookType: "xlsx" | "biff8"): Promise<Buffer> {
  const XLSX = (await import("xlsx")).default
  const wb = XLSX.utils.book_new()
  XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(rows), "Điểm lớp")
  return XLSX.write(wb, { type: "buffer", bookType })
}

for (const [bookType, name] of [["xlsx", "bang-diem.xlsx"], ["biff8", "bang-diem.xls"]] as const) {
  test(`đọc ${name}: giữ chữ tiếng Việt, số và tên sheet`, async () => {
    const out = await parseBufferByExt(await workbook(bookType), name)
    assert.equal(out.type, "text", JSON.stringify(out))
    const text = out.type === "text" ? out.content : ""
    for (const s of ["Điểm lớp", "Nguyễn Văn Á", "Trần Thị Bình", "8.5", "2026-12-1"]) assert.ok(text.includes(s), `thiếu «${s}» trong:\n${text}`)
  })
}

test("đọc CSV phân cách bằng chấm phẩy, có BOM", async () => {
  const out = await parseBufferByExt(Buffer.from("﻿Mã;Họ tên;Điểm\nSV01;Nguyễn Văn Á;8\n", "utf-8"), "diem.csv")
  const text = out.type === "text" ? out.content : ""
  assert.match(text, /Nguyễn Văn Á/)
  assert.match(text, /Họ tên/)
})
