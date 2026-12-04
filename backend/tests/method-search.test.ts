import { test } from "node:test"
import assert from "node:assert/strict"
import { searchMethods } from "../../frontend/lib/method-search"
import { METHOD_CATALOG, METHOD_GROUP_LABELS, type MethodGroup } from "../src/lib/project-context"

const codes = (q: string) => searchMethods(METHOD_CATALOG, q, (g) => METHOD_GROUP_LABELS[g as MethodGroup].vi).map((m) => m.code)

test("tìm phương pháp: không cần gõ dấu, tìm được theo tên Việt, tên Anh và nhóm", () => {
  assert.ok(codes("hoi quy logit").includes("logit"))
  assert.ok(codes("Điều tiết").includes("moderation"))
  assert.ok(codes("t-test").includes("ttest"))
  assert.deepEqual(codes("pls"), ["pls_sem"])
  assert.ok(codes("chuoi thoi gian").includes("arima"))
})

test("tìm phương pháp: câu trống hoặc không khớp → không có kết quả", () => {
  assert.deepEqual(codes("   "), [])
  assert.deepEqual(codes("khongcophuongphapnay"), [])
})
