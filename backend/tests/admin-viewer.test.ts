import { test } from "node:test"
import assert from "node:assert/strict"
import express, { Router } from "express"
import type { AddressInfo } from "node:net"
import { roleFromRow, viewerMayRead } from "../src/lib/admin-role"
import { createAdminGuard } from "../src/routes/admin/middleware"

type Role = "admin" | "viewer" | null

async function call(role: Role, method: string, path: string) {
  const app = express()
  const guard = createAdminGuard({ roleOf: async () => role, secretOk: () => false })
  const ok = (_q: express.Request, r: express.Response) => r.json({ ok: true, url: "http://10.1.2.3:8000/x" })
  // Lắp như routes/admin.ts: guard ở nhóm, rồi guard lần nữa ở từng đường.
  const users = Router().all("*", guard, ok)
  const admin = Router()
  for (const g of ["/users", "/agents", "/db", "/chat", "/backup", "/tools", "/research-data", "/message-feedback"]) admin.use(g, guard, users)
  admin.use(Router().all("*", guard, ok))
  app.use("/api/admin", admin)
  app.use("/api/storage", guard, users)
  const server = app.listen(0)
  try {
    const r = await fetch(`http://127.0.0.1:${(server.address() as AddressInfo).port}${path}`, { method })
    return { status: r.status, body: (await r.json()) as any }
  } finally {
    server.close()
  }
}

const ID = "3a86c094-9368-4f10-8731-12037af91b52"

test("quyền lấy từ dòng trong CSDL; chỉ xem không phải là quản trị", () => {
  assert.equal(roleFromRow({ role: "admin", is_admin: true }), "admin")
  assert.equal(roleFromRow({ role: "developer", is_admin: false }), "admin")
  assert.equal(roleFromRow({ role: "viewer", is_admin: false }), "viewer")
  assert.equal(roleFromRow({ role: "user", is_admin: false }), null)
  assert.equal(roleFromRow(undefined), null)
})

test("chỉ xem: đọc được các trang thống kê và danh sách", async () => {
  for (const p of ["/api/admin/users", "/api/admin/agents", `/api/admin/agents/${ID}`, "/api/admin/app-settings", "/api/admin/research-data/summary"]) {
    assert.equal((await call("viewer", "GET", p)).status, 200, p)
  }
})

test("chỉ xem: mọi thao tác ghi đều bị chặn, kèm lời giải thích", async () => {
  for (const m of ["POST", "PUT", "PATCH", "DELETE"]) {
    const r = await call("viewer", m, `/api/admin/users/${ID}`)
    assert.equal(r.status, 403, m)
    assert.match(r.body.error, /chỉ xem/)
  }
})

test("chỉ xem: không đọc được CSDL, hội thoại, bản sao lưu, khoá, tệp xuất", async () => {
  for (const p of [
    "/api/admin/db/table/users", "/api/admin/db/connection-info", "/api/admin/chat/sessions", "/api/admin/backup/create", "/api/admin/config",
    "/api/admin/central-agent-config", "/api/admin/ollama-models", "/api/admin/projects", "/api/admin/agents/export", `/api/admin/tools/${ID}/backup-db`,
    "/api/admin/research-data/export.csv", "/api/admin/message-feedback", "/api/admin/enter", "/api/storage/stats", "/api/admin/duong-moi-chua-khai-bao",
  ]) assert.equal((await call("viewer", "GET", p)).status, 403, p)
})

test("chỉ xem: địa chỉ máy nội bộ được che, quản trị viên vẫn thấy", async () => {
  assert.doesNotMatch((await call("viewer", "GET", "/api/admin/agents")).body.url, /10\.1\.2\.3/)
  assert.match((await call("admin", "GET", "/api/admin/agents")).body.url, /10\.1\.2\.3/)
})

test("quản trị viên làm được mọi việc, người dùng thường không vào được", async () => {
  assert.equal((await call("admin", "DELETE", `/api/admin/users/${ID}`)).status, 200)
  assert.equal((await call("admin", "GET", "/api/admin/db/table/users")).status, 200)
  assert.equal((await call(null, "GET", "/api/admin/users")).status, 403)
})

test("đường lạ hoặc viết kiểu lách không lọt danh sách cho xem", () => {
  for (const p of ["/api/admin/users/../db/tables", "/api/admin/users/x", "/api/admin/USERS", "/api/storage/users"]) assert.equal(viewerMayRead("GET", p), false, p)
  assert.equal(viewerMayRead("POST", "/api/admin/users"), false)
})
