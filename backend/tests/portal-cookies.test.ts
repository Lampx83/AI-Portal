// Hai Portal trên cùng tên miền, khác NEXTAUTH_SECRET, chạy NextAuth thật qua HTTP với một "trình duyệt" giữ cookie.
import { test, before, after } from "node:test"
import assert from "node:assert/strict"
import type { Server } from "node:http"
import type { AddressInfo } from "node:net"
import express from "express"
import NextAuth from "next-auth"
import { encode } from "next-auth/jwt"
import CredentialsProvider from "next-auth/providers/credentials"
import { getToken } from "next-auth/jwt"
import { parseCookies } from "../src/lib/parse-cookies"
import { normalizeCookieHeader, portalCookieMiddleware, portalCookieScope, scopeAuthResponse, toScopedName } from "../src/lib/portal-cookies"
import { getSessionCookies, sessionRequest } from "../../frontend/lib/portal-cookies"

const HOST = "ai.example.edu"
const BIG = "x".repeat(9000) // phiên Microsoft mang access_token nên bị cắt thành nhiều mảnh
const SECRETS = { library: "khoa-library", apps: "khoa-apps", root: "khoa-root" } as const
type Portal = keyof typeof SECRETS
const servers = {} as Record<Portal, Server>

function makePortal(basePath: string, secret: string) {
  const app = express()
  app.use(portalCookieMiddleware(() => basePath))
  app.get("/whoami", async (req, res) => {
    const t = await getToken({ req: { cookies: parseCookies(req.headers.cookie), headers: req.headers } as any, secret, secureCookie: true })
    res.json({ email: t?.email ?? null })
  })
  app.use(express.urlencoded({ extended: false }))
  app.all("/api/auth/*", async (req, res) => {
    const handler = NextAuth({
      secret, useSecureCookies: true, logger: { error() {}, warn() {}, debug() {} },
      providers: [CredentialsProvider({ credentials: { email: {}, big: {} }, authorize: async (c: any) => ({ id: "1", email: c.email, name: c.big ? BIG : "n" }) })],
    } as any)
    await scopeAuthResponse(req, res, secret, basePath)
    const r = Object.assign(Object.create(req), { query: { ...req.query, nextauth: req.path.replace("/api/auth/", "").split("/") }, cookies: parseCookies(req.headers.cookie), body: req.body })
    await handler(r, res)
  })
  return app
}

/** Giữ cookie theo (tên, Path) và chỉ gửi cookie khớp đường dẫn, Path dài đứng trước — như trình duyệt. */
class Browser {
  jar = new Map<string, { name: string; path: string; value: string }>()
  async req(p: Portal, path: string, body?: Record<string, string>) {
    const res = await fetch(`http://127.0.0.1:${(servers[p].address() as AddressInfo).port}${path}`, {
      method: body ? "POST" : "GET", redirect: "manual", body: body ? new URLSearchParams(body) : undefined,
      headers: { cookie: this.header(p), "x-forwarded-host": HOST, "x-forwarded-proto": "https" },
    })
    for (const c of res.headers.getSetCookie()) {
      const [nv, ...attrs] = c.split(";")
      const i = nv!.indexOf("=")
      const gone = attrs.some((a) => /^\s*max-age=0$/i.test(a) || (/^\s*expires=/i.test(a) && Date.parse(a.split("=")[1]!) < Date.now()))
      const name = nv!.slice(0, i)
      const at = attrs.map((a) => /^\s*path=(.+)$/i.exec(a)?.[1]).find(Boolean) ?? "/"
      if (name.startsWith("__Host-")) assert.equal(at, "/") // trình duyệt từ chối __Host- có Path khác
      if (gone) this.jar.delete(`${name}|${at}`)
      else this.jar.set(`${name}|${at}`, { name, path: at, value: nv!.slice(i + 1) })
    }
    return res
  }
  header(p: Portal) {
    const at = p === "root" ? "/" : `/${p}/`
    return [...this.jar.values()].filter((c) => c.path === "/" || at.startsWith(`${c.path}/`))
      .sort((a, b) => b.path.length - a.path.length).map((c) => `${c.name}=${c.value}`).join("; ")
  }
  async who(p: Portal): Promise<string | null> { return ((await (await this.req(p, "/whoami")).json()) as any).email }
  async session(p: Portal): Promise<string | null> { return ((await (await this.req(p, "/api/auth/session")).json()) as any)?.user?.email ?? null }
  async csrf(p: Portal) { return ((await (await this.req(p, "/api/auth/csrf")).json()) as any).csrfToken as string }
  async login(p: Portal, email: string, big = false) {
    const res = await this.req(p, "/api/auth/callback/credentials", { csrfToken: await this.csrf(p), email, ...(big ? { big: "1" } : {}), json: "true" })
    assert.equal(res.status, 200)
  }
  async logout(p: Portal) { await this.req(p, "/api/auth/signout", { csrfToken: await this.csrf(p), json: "true" }) }
  async legacy(secret: string, email: string, chunks = 1) {
    const v = await encode({ token: { id: "1", email }, secret })
    const n = "__Secure-next-auth.session-token"
    if (chunks === 1) return void this.jar.set(`${n}|/`, { name: n, path: "/", value: v })
    const size = Math.ceil(v.length / chunks)
    for (let i = 0; i < chunks; i++) this.jar.set(`${n}.${i}|/`, { name: `${n}.${i}`, path: "/", value: v.slice(i * size, (i + 1) * size) })
  }
  sessionNames() { return [...this.jar.values()].map((c) => c.name).filter((k) => k.includes("session-token")).sort() }
}

before(() => {
  process.env.AUTH_TRUST_HOST = "true"
  for (const p of Object.keys(SECRETS) as Portal[]) servers[p] = makePortal(p === "root" ? "" : `/${p}`, SECRETS[p]).listen(0)
})
after(() => { for (const s of Object.values(servers)) s.close() })

for (const big of [false, true]) {
  test(`chuyển qua lại giữa hai Portal không mất phiên (${big ? "phiên nhiều mảnh" : "phiên ngắn"})`, async () => {
    const b = new Browser()
    await b.login("library", "a@lib", big)
    assert.equal(await b.session("apps"), null) // mở trang khác, chưa đăng nhập ở đó
    assert.equal(await b.session("library"), "a@lib")
    await b.login("apps", "b@apps", big)
    for (let i = 0; i < 3; i++) {
      assert.equal(await b.session("library"), "a@lib")
      assert.equal(await b.session("apps"), "b@apps")
      assert.equal(await b.who("library"), "a@lib")
      assert.equal(await b.who("apps"), "b@apps")
    }
    if (big) assert.ok(b.sessionNames().includes("__Secure-library.next-auth.session-token.1"))
    assert.ok(!b.header("library").includes("apps.next-auth.session-token")) // không cộng dồn phiên của Portal khác
    await b.logout("apps")
    assert.equal(await b.session("apps"), null)
    assert.equal(await b.who("apps"), null)
    assert.equal(await b.session("library"), "a@lib")
  })
}

test("đối chứng: hai Portal cùng tên cookie thì mở trang kia là mất phiên", async () => {
  const other = makePortal("", "khoa-khac").listen(0)
  const root = servers.root
  try {
    const b = new Browser()
    await b.login("root", "r@root")
    servers.root = other
    await b.session("root")
    servers.root = root
    assert.equal(await b.session("root"), null)
  } finally {
    servers.root = root
    other.close()
  }
})

for (const chunks of [1, 3]) {
  test(`người đăng nhập từ trước được chuyển sang tên mới, đăng xuất được hẳn (${chunks} mảnh)`, async () => {
    const b = new Browser()
    await b.legacy(SECRETS.library, "cu@lib", chunks)
    assert.equal(await b.who("library"), "cu@lib")
    assert.equal(await b.session("library"), "cu@lib")
    assert.ok(b.sessionNames().every((n) => n.startsWith("__Secure-library.")), b.sessionNames().join())
    await b.logout("library")
    assert.deepEqual(b.sessionNames(), [])
    const c = new Browser() // đăng xuất ngay, chưa qua bước chuyển
    await c.legacy(SECRETS.library, "cu@lib", chunks)
    await c.logout("library")
    assert.deepEqual(c.sessionNames(), [])
  })

  test(`cookie tên cũ của Portal khác không bị xoá và không lẫn vào phiên của mình (${chunks} mảnh)`, async () => {
    const b = new Browser()
    await b.legacy(SECRETS.apps, "cu@apps", chunks)
    assert.equal(await b.session("library"), null)
    await b.login("library", "a@lib", true)
    assert.equal(await b.session("library"), "a@lib")
    await b.logout("library")
    assert.equal(await b.session("library"), null)
    assert.equal(await b.session("apps"), "cu@apps")
  })
}

test("Portal ở gốc tên miền giữ tên chuẩn", async () => {
  const b = new Browser()
  await b.login("root", "r@root")
  assert.deepEqual(b.sessionNames(), ["__Secure-next-auth.session-token"])
  assert.equal(await b.session("root"), "r@root")
})

test("frontend đọc đúng phiên của mình, cùng quy tắc tên với backend", async () => {
  const b = new Browser()
  await b.legacy(SECRETS.apps, "cu@apps", 3)
  await b.login("library", "a@lib", true)
  const read = async (p: Portal, scope: string, secret: string) =>
    (await getToken({ req: sessionRequest(new Headers(), getSessionCookies(b.header(p), scope)), secret, secureCookie: true }))?.email ?? null
  assert.equal(await read("library", "library", SECRETS.library), "a@lib")
  assert.equal(await read("apps", "apps", SECRETS.apps), "cu@apps")
  assert.equal(await read("apps", "", SECRETS.apps), "cu@apps")
  assert.deepEqual(getSessionCookies("a=1; portal_x=next-auth.session-token", "library"), [])
})

test("đổi tên", () => {
  assert.equal(portalCookieScope("/tuyen-sinh/"), "tuyen-sinh")
  assert.equal(portalCookieScope("/a/b"), "a-b")
  assert.equal(portalCookieScope("/"), "")
  assert.equal(toScopedName("__Host-next-auth.csrf-token", "apps"), "__Host-apps.next-auth.csrf-token")
  assert.equal(toScopedName("__Secure-apps.next-auth.state", "apps"), "__Secure-apps.next-auth.state")
  assert.equal(toScopedName("admin_secret", "apps"), "admin_secret")
  assert.deepEqual(normalizeCookieHeader("x=1; next-auth.session-token=k", ""), { header: "x=1; next-auth.session-token=k", legacySession: [] })
  // state của Portal khác cùng lúc đăng nhập: chỉ lấy của mình
  assert.equal(normalizeCookieHeader("next-auth.state=kia; apps.next-auth.state=minh; admin_secret=s", "apps").header, "next-auth.state=minh; admin_secret=s")
})
