import { test } from "node:test"
import assert from "node:assert/strict"
import { resolvePublicAppBase } from "../src/lib/public-app-url"

// Sau proxy của Next, header Host là tên container backend; địa chỉ thật nằm ở X-Forwarded-*.
const proxied = { host: "backend:3001", forwardedHost: "portal.example.edu", forwardedProto: "https", protocol: "http" }

test("có NEXTAUTH_URL công khai → dùng địa chỉ đó kèm subpath, không dùng Host nội bộ", () => {
  assert.equal(resolvePublicAppBase("https://portal.example.edu/apps/api/auth", proxied), "https://portal.example.edu/apps")
  assert.equal(resolvePublicAppBase("https://portal.example.edu/api/auth", proxied), "https://portal.example.edu")
  assert.equal(resolvePublicAppBase("https://portal.example.edu", proxied), "https://portal.example.edu")
})

test("header giả không đổi được địa chỉ khi đã cấu hình NEXTAUTH_URL", () => {
  const forged = { ...proxied, forwardedHost: "evil.example" }
  assert.equal(resolvePublicAppBase("https://portal.example.edu/apps/api/auth", forged), "https://portal.example.edu/apps")
})

test("NEXTAUTH_URL là localhost → lấy host người dùng đang mở, giữ subpath", () => {
  assert.equal(resolvePublicAppBase("http://localhost:3000/api/auth", proxied), "https://portal.example.edu")
  assert.equal(resolvePublicAppBase("http://127.0.0.1:3000/apps/api/auth", proxied), "https://portal.example.edu/apps")
})

test("chạy trên máy cá nhân: localhost vẫn dùng được", () => {
  const local = { host: "backend:3001", forwardedHost: "localhost:3000", forwardedProto: "http", protocol: "http" }
  assert.equal(resolvePublicAppBase("http://localhost:3000/api/auth", local), "http://localhost:3000")
})

test("chưa cấu hình hoặc cấu hình hỏng → theo X-Forwarded-*, lấy giá trị đầu; không có thì theo Host", () => {
  assert.equal(resolvePublicAppBase("", { ...proxied, forwardedHost: "a.example, b.example", forwardedProto: "https,http" }), "https://a.example")
  assert.equal(resolvePublicAppBase("khong-phai-url", proxied), "https://portal.example.edu")
  assert.equal(resolvePublicAppBase("", { host: "localhost:3001", protocol: "http" }), "http://localhost:3001")
})
