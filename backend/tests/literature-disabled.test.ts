/** Quản trị viên tạm tắt nguồn đang lỗi; hệ thống chờ kết nối đủ lâu với mạng chậm. */
import { test, afterEach } from "node:test"
import assert from "node:assert/strict"
import net from "node:net"
import { disabledSourceIds, enabledSources } from "../src/lib/literature/disabled"
import { ALL_SOURCES } from "../src/lib/literature/sources"
import { coreSource } from "../src/lib/literature/sources/core"
import { searchLiterature } from "../src/lib/literature/aggregate"
import { memoryCache } from "../src/lib/literature/cache"
import { setSettingsCache } from "../src/lib/settings"
import { getAllowedKeys } from "../src/lib/runtime-config"
import { CONNECT_ATTEMPT_MS, relaxConnectAttempts } from "../src/lib/net-patience"
import type { LitSource, LitSourceId } from "../src/lib/literature/types"

afterEach(() => setSettingsCache({ LITERATURE_DISABLED_SOURCES: "" }))

test("đọc danh sách nguồn tạm tắt: bỏ qua dấu cách, chữ hoa, tên lạ; «none» là không tắt gì", () => {
  assert.equal(disabledSourceIds().size, 0)
  setSettingsCache({ LITERATURE_DISABLED_SOURCES: " EuropePMC, semanticscholar ;khong-co" })
  assert.deepEqual([...disabledSourceIds()], ["europepmc", "semanticscholar"])
  setSettingsCache({ LITERATURE_DISABLED_SOURCES: "none" })
  assert.equal(disabledSourceIds().size, 0)
  assert.ok(getAllowedKeys().has("LITERATURE_DISABLED_SOURCES"))
})

test("nguồn tạm tắt không được liệt kê", () => {
  setSettingsCache({ LITERATURE_DISABLED_SOURCES: "europepmc" })
  const ids = enabledSources(ALL_SOURCES).map((s) => s.id)
  assert.ok(!ids.includes("europepmc"))
  assert.equal(ids.length, ALL_SOURCES.length - 1)
})

test("nguồn tạm tắt không bị gọi, không hiện trong trạng thái, kể cả khi trình duyệt còn yêu cầu", async () => {
  const called: string[] = []
  const fake = (id: LitSourceId): LitSource => ({
    id,
    label: id,
    requiresKey: false,
    settingKeys: [],
    isConfigured: () => true,
    search: async () => {
      called.push(id)
      return []
    },
  })
  setSettingsCache({ LITERATURE_DISABLED_SOURCES: "europepmc" })
  const out = await searchLiterature(
    { query: "audit", filters: {}, sources: ["openalex", "europepmc"], page: 1, pageSize: 10, arm: "control" },
    { sources: [fake("openalex"), fake("europepmc")], cache: memoryCache(), translate: async () => null }
  )
  assert.deepEqual(called, ["openalex"])
  assert.deepEqual(out.sourceStatus.map((s) => s.source), ["openalex"])
})

test("mỗi địa chỉ được chờ kết nối đủ lâu: máy chủ không có IPv6 thì 250 ms mặc định làm hỏng ngẫu nhiên", () => {
  net.setDefaultAutoSelectFamilyAttemptTimeout(250)
  relaxConnectAttempts()
  assert.equal(net.getDefaultAutoSelectFamilyAttemptTimeout(), CONNECT_ATTEMPT_MS)
  assert.ok(CONNECT_ATTEMPT_MS >= 2500)
  net.setDefaultAutoSelectFamilyAttemptTimeout(CONNECT_ATTEMPT_MS + 1000)
  relaxConnectAttempts()
  assert.equal(net.getDefaultAutoSelectFamilyAttemptTimeout(), CONNECT_ATTEMPT_MS + 1000, "không hạ mức đã đặt cao hơn")
})

test("CORE chậm hẳn khi lấy nhiều bài (30 bài mất 3–10 giây, quá hạn chờ 8 giây) nên chỉ lấy 10", async () => {
  setSettingsCache({ CORE_API_KEY: "k" })
  const asked: string[] = []
  const realFetch = globalThis.fetch
  globalThis.fetch = (async (input: unknown) => {
    asked.push(new URL(String(input)).searchParams.get("limit") ?? "")
    return new Response(JSON.stringify({ results: [] }), { status: 200 })
  }) as typeof fetch
  try {
    await searchLiterature({ query: "tourism loyalty", filters: {}, page: 1, pageSize: 10, arm: "control" }, { sources: [coreSource], cache: memoryCache(), translate: async () => null })
  } finally {
    globalThis.fetch = realFetch
    setSettingsCache({ CORE_API_KEY: "" })
  }
  assert.deepEqual(asked, ["10"])
})
