/**
 * SQL thật của đồng bộ hồ sơ. Chỉ chạy khi có DB thử:
 *   LITERATURE_DB_TEST=1 POSTGRES_HOST=localhost POSTGRES_PORT=5599 POSTGRES_USER=postgres POSTGRES_PASSWORD=x npm test
 */
import { test, after } from "node:test"
import assert from "node:assert/strict"
import fs from "node:fs"
import path from "node:path"

const RUN = process.env.LITERATURE_DB_TEST === "1"

test("DB: đồng bộ người học và giảng viên, chỉ cho tài khoản SSO", { skip: !RUN }, async () => {
  const { query } = await import("../src/lib/db")
  const { setSettingsCache } = await import("../src/lib/settings")
  const { syncUserProfile, syncAllProfiles, resetHrmDirectoryCache } = await import("../src/lib/profile/sync")

  const n = String(Date.now()).slice(-7)
  const sv = `1${n}@sv.example.test`
  const fake = `2${n}@sv.example.test`
  const gv = `gv${n}@example.test`
  const mk = async (email: string, sso: string | null) =>
    (await query<{ id: string }>(`INSERT INTO ai_portal.users (email, sso_provider) VALUES ($1, $2) RETURNING id`, [email, sso])).rows[0].id
  const ids = [await mk(sv, "azure-ad"), await mk(fake, null), await mk(gv, "azure-ad")]

  const realFetch = globalThis.fetch
  globalThis.fetch = (async (url: string) => {
    const u = String(url)
    const items = u.includes("DanhSachVienChuc")
      ? [{ ID_NhanVien: "1", MaQuanLy: "00001", HoTen: "Nguyễn Văn A", Email: gv, ChucDanh: "Giảng viên" }]
      : u.includes("Get_BaiBao")
        ? [{ TenBaiBao: "Bài mới", NgayCongBo: "05/06/2026", ThanhVien: "Nguyễn Văn A (00001)" }]
        : []
    if (u.startsWith("http://sv.")) return new Response(JSON.stringify([{ CTDT: 1, StudyProgramName: "Kiểm toán 63" }]), { status: 200 })
    return new Response(JSON.stringify({ success: true, items }), { status: 200 })
  }) as typeof fetch

  const read = async (id: string) =>
    (await query<{ imported: any; imported_source: string }>(`SELECT imported, imported_source FROM ai_portal.user_research_profiles WHERE user_id = $1::uuid`, [id])).rows[0]

  try {
    setSettingsCache({
      HRM_API_BASE_URL: "http://hrm.example.test",
      HRM_API_KEY: "k",
      STUDENT_API_BASE_URL: "http://sv.example.test/p?id={studentId}",
      STUDENT_API_KEY: "k",
      STUDENT_EMAIL_DOMAIN: "sv.example.test",
      profile_sync_enabled: "true",
    })
    resetHrmDirectoryCache()

    assert.equal(await syncUserProfile(ids[0]), "synced")
    assert.equal(await syncUserProfile(ids[1]), "unverified")
    assert.equal(await syncUserProfile(ids[0]), "recent")
    const s = await read(ids[0])
    assert.equal(s.imported_source, "student_api")
    assert.equal(s.imported.student.major, "Kiểm toán")
    assert.equal(s.imported.student.cohort, "K63")
    assert.equal(await read(ids[1]), undefined)

    await query(`DELETE FROM ai_portal.user_research_profiles WHERE user_id = $1::uuid`, [ids[0]])
    const sum = await syncAllProfiles("manual")
    assert.equal(sum.status, "ok", JSON.stringify(sum.error))
    assert.ok(sum.stats!.students.matched >= 1)
    assert.equal((await read(ids[0])).imported_source, "student_api")
    assert.equal(await read(ids[1]), undefined)
    const l = await read(ids[2])
    assert.equal(l.imported_source, "hrm")
    assert.equal(l.imported.works[0].title, "Bài mới")

    await query(`UPDATE ai_portal.user_research_profiles SET imported = $2::jsonb WHERE user_id = $1::uuid`, [
      ids[2],
      JSON.stringify({ role: "lecturer", source: "hrm", unit: "Khoa A", title: "t", position: "p", employeeCode: "c", employmentStatus: "s", parentUnit: "u", student: { major: "m", classCode: "l", level: "h" } }),
    ])
    await query(fs.readFileSync(path.join(__dirname, "../migrations/032_profile_data_minimization.sql"), "utf8"))
    assert.deepEqual((await read(ids[2])).imported, { role: "lecturer", source: "hrm", unit: "Khoa A", student: { major: "m" } })
  } finally {
    globalThis.fetch = realFetch
    await query(`DELETE FROM ai_portal.user_research_profiles WHERE user_id = ANY($1::uuid[])`, [ids])
    await query(`DELETE FROM ai_portal.users WHERE id = ANY($1::uuid[])`, [ids])
    setSettingsCache({ HRM_API_BASE_URL: "", HRM_API_KEY: "", STUDENT_API_BASE_URL: "", STUDENT_API_KEY: "", STUDENT_EMAIL_DOMAIN: "", profile_sync_enabled: "" })
  }
})

after(async () => {
  if (!RUN) return
  const { closePool } = await import("../src/lib/db")
  await closePool()
})
