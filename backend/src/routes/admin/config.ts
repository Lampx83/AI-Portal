import { Router, Request, Response } from "express"
import path from "path"
import fs from "fs"
import { spawnSync } from "child_process"
import { query, getDatabaseName, resetPool } from "../../lib/db"
import { getRegulationsEmbeddingUrl, getQdrantUrl } from "../../lib/config"
import { loadRuntimeConfigFromDb, getAllowedKeys } from "../../lib/runtime-config"
import {
  getCentralAgentConfig,
  updateCentralAgentConfig,
  type CentralLlmProvider,
} from "../../lib/central-agent-config"
import { invalidateCentralAgentMetadataCache } from "../../lib/assistants"
import { getSetting, getBootstrapEnv } from "../../lib/settings"
import { getBackendRoot } from "../../lib/paths"
import { adminOnly } from "./middleware"
import { CONFIG_KEYS, PLACEHOLDER_VALUE_KEYS } from "./config-i18n"

const APP_SETTINGS_KEYS = [
  "guest_daily_message_limit",
  "user_daily_message_limit",
  "guest_login_enabled",
  "default_locale",
  "public_locales",
  "plugin_qdrant_enabled",
  "qdrant_url",
  "projects_enabled",
] as const

/** Parse "public_locales" CSV -> array of valid locale codes. */
function parsePublicLocales(raw: string | undefined | null): string[] {
  return String(raw || "")
    .split(",")
    .map((s) => s.trim().toLowerCase())
    .filter((s) => /^[a-z0-9]{2,20}$/.test(s))
}

const router = Router()

function addItemKeys<T extends { value: string }>(
  item: T & { descriptionKey: string; valueKey?: string; keyLabel?: string }
): T & { descriptionKey: string; valueKey?: string; keyLabel?: string } {
  const valueKey = PLACEHOLDER_VALUE_KEYS[item.value]
  return { ...item, ...(valueKey ? { valueKey } : {}) }
}

router.get("/config", adminOnly, async (req: Request, res: Response) => {
  try {
    const centralConfig = await getCentralAgentConfig()
    const port = getSetting("PORT", "3001")
    const mask = (set: boolean) => (set ? "••••••••" : "(chưa set)")
    const notSet = "(chưa set)"
    const sections = [
      {
        titleKey: CONFIG_KEYS.section.server,
        descriptionKey: CONFIG_KEYS.section.serverDesc,
        items: [
          addItemKeys({ key: "PORT", value: port, descriptionKey: CONFIG_KEYS.desc.PORT }),
          addItemKeys({ key: "NODE_ENV", value: getBootstrapEnv("NODE_ENV", "development"), descriptionKey: CONFIG_KEYS.desc.NODE_ENV }),
          addItemKeys({ key: "DEBUG", value: getSetting("DEBUG") || "false", descriptionKey: CONFIG_KEYS.desc.DEBUG }),
          addItemKeys({ key: "BACKEND_URL", value: getSetting("BACKEND_URL") || notSet, descriptionKey: CONFIG_KEYS.desc.BACKEND_URL }),
          addItemKeys({ key: "API_BASE_URL", value: getSetting("API_BASE_URL") || "(mặc định)", descriptionKey: CONFIG_KEYS.desc.API_BASE_URL }),
        ],
      },
      {
        titleKey: CONFIG_KEYS.section.frontend,
        items: [
          addItemKeys({ key: "NEXTAUTH_URL", value: getSetting("NEXTAUTH_URL") || notSet, descriptionKey: CONFIG_KEYS.desc.NEXTAUTH_URL }),
          addItemKeys({ key: "FRONTEND_URL", value: getSetting("FRONTEND_URL") || notSet, descriptionKey: CONFIG_KEYS.desc.FRONTEND_URL }),
          addItemKeys({ key: "NEXT_PUBLIC_API_BASE_URL", value: getSetting("NEXT_PUBLIC_API_BASE_URL") || "(trống = same-origin)", descriptionKey: CONFIG_KEYS.desc.NEXT_PUBLIC_API_BASE_URL }),
          addItemKeys({ key: "NEXT_PUBLIC_WS_URL", value: getSetting("NEXT_PUBLIC_WS_URL") || notSet, descriptionKey: CONFIG_KEYS.desc.NEXT_PUBLIC_WS_URL }),
        ],
      },
      {
        titleKey: CONFIG_KEYS.section.auth,
        items: [
          addItemKeys({ key: "NEXTAUTH_SECRET", value: mask(!!getSetting("NEXTAUTH_SECRET")), descriptionKey: CONFIG_KEYS.desc.NEXTAUTH_SECRET, secret: true }),
          addItemKeys({ key: "ADMIN_SECRET", value: mask(!!getSetting("ADMIN_SECRET")), descriptionKey: CONFIG_KEYS.desc.ADMIN_SECRET, secret: true }),
          addItemKeys({ key: "ADMIN_REDIRECT_PATH", value: getSetting("ADMIN_REDIRECT_PATH") || "(mặc định /admin)", descriptionKey: CONFIG_KEYS.desc.ADMIN_REDIRECT_PATH }),
          addItemKeys({ key: "AUTH_TRUST_HOST", value: getSetting("AUTH_TRUST_HOST") || "true", descriptionKey: CONFIG_KEYS.desc.AUTH_TRUST_HOST }),
          addItemKeys({ key: "AZURE_AD_CLIENT_ID", value: getSetting("AZURE_AD_CLIENT_ID") || notSet, descriptionKey: CONFIG_KEYS.desc.AZURE_AD_CLIENT_ID }),
          addItemKeys({ key: "AZURE_AD_CLIENT_SECRET", value: mask(!!getSetting("AZURE_AD_CLIENT_SECRET")), descriptionKey: CONFIG_KEYS.desc.AZURE_AD_CLIENT_SECRET, secret: true }),
          addItemKeys({ key: "AZURE_AD_TENANT_ID", value: getSetting("AZURE_AD_TENANT_ID") || notSet, descriptionKey: CONFIG_KEYS.desc.AZURE_AD_TENANT_ID }),
        ],
      },
      {
        titleKey: CONFIG_KEYS.section.postgres,
        descriptionKey: CONFIG_KEYS.section.postgresDesc,
        items: [
          addItemKeys({ key: "POSTGRES_HOST", value: getBootstrapEnv("POSTGRES_HOST", notSet), descriptionKey: CONFIG_KEYS.desc.POSTGRES_HOST }),
          addItemKeys({ key: "POSTGRES_PORT", value: getBootstrapEnv("POSTGRES_PORT", "5432"), descriptionKey: CONFIG_KEYS.desc.POSTGRES_PORT }),
          addItemKeys({ key: "POSTGRES_DB", value: getBootstrapEnv("POSTGRES_DB", notSet), descriptionKey: CONFIG_KEYS.desc.POSTGRES_DB }),
          addItemKeys({ key: "POSTGRES_USER", value: getBootstrapEnv("POSTGRES_USER", notSet), descriptionKey: CONFIG_KEYS.desc.POSTGRES_USER }),
          addItemKeys({ key: "POSTGRES_PASSWORD", value: mask(!!getBootstrapEnv("POSTGRES_PASSWORD")), descriptionKey: CONFIG_KEYS.desc.POSTGRES_PASSWORD, secret: true }),
          addItemKeys({ key: "POSTGRES_SSL", value: getBootstrapEnv("POSTGRES_SSL", "false"), descriptionKey: CONFIG_KEYS.desc.POSTGRES_SSL }),
        ],
      },
      {
        titleKey: CONFIG_KEYS.section.qdrant,
        items: [
          addItemKeys({ key: "QDRANT_URL", value: getQdrantUrl(), descriptionKey: CONFIG_KEYS.desc.QDRANT_URL }),
          addItemKeys({ key: "QDRANT_PORT", value: getSetting("QDRANT_PORT", "8010"), descriptionKey: CONFIG_KEYS.desc.QDRANT_PORT }),
          addItemKeys({ key: "QDRANT_EXTERNAL_URL", value: getSetting("QDRANT_EXTERNAL_URL") || getSetting("QDRANT_URL") || "(tự động từ QDRANT_URL)", descriptionKey: CONFIG_KEYS.desc.QDRANT_EXTERNAL_URL }),
          addItemKeys({ key: "REGULATIONS_EMBEDDING_URL", value: getRegulationsEmbeddingUrl(), descriptionKey: CONFIG_KEYS.desc.REGULATIONS_EMBEDDING_URL }),
          addItemKeys({ key: "REGULATIONS_EMBEDDING_MODEL", value: getSetting("REGULATIONS_EMBEDDING_MODEL", "text-embedding-3-small"), descriptionKey: CONFIG_KEYS.desc.REGULATIONS_EMBEDDING_MODEL }),
        ],
      },
      {
        titleKey: CONFIG_KEYS.section.minio,
        items: [
          addItemKeys({ key: "MINIO_ENDPOINT", value: getSetting("MINIO_ENDPOINT", "localhost"), descriptionKey: CONFIG_KEYS.desc.MINIO_ENDPOINT }),
          addItemKeys({ key: "MINIO_PORT", value: getSetting("MINIO_PORT", "9000"), descriptionKey: CONFIG_KEYS.desc.MINIO_PORT }),
          addItemKeys({ key: "MINIO_ENDPOINT_PUBLIC", value: getSetting("MINIO_ENDPOINT_PUBLIC") || getSetting("MINIO_ENDPOINT") || "(cùng MINIO_ENDPOINT)", descriptionKey: CONFIG_KEYS.desc.MINIO_ENDPOINT_PUBLIC }),
          addItemKeys({
            key: "MINIO_PUBLIC_BASE_URL",
            value: getSetting("MINIO_PUBLIC_BASE_URL") || "(trống = tự ghép từ MINIO_ENDPOINT_PUBLIC + bucket)",
            descriptionKey: CONFIG_KEYS.desc.MINIO_PUBLIC_BASE_URL,
          }),
          addItemKeys({ key: "MINIO_BUCKET_NAME", value: getSetting("MINIO_BUCKET_NAME", "portal"), descriptionKey: CONFIG_KEYS.desc.MINIO_BUCKET_NAME }),
          addItemKeys({ key: "MINIO_ACCESS_KEY", value: mask(!!getSetting("MINIO_ACCESS_KEY")), descriptionKey: CONFIG_KEYS.desc.MINIO_ACCESS_KEY, secret: true }),
          addItemKeys({ key: "MINIO_SECRET_KEY", value: mask(!!getSetting("MINIO_SECRET_KEY")), descriptionKey: CONFIG_KEYS.desc.MINIO_SECRET_KEY, secret: true }),
        ],
      },
      {
        titleKey: CONFIG_KEYS.section.agents,
        items: [
          addItemKeys({ key: "PAPER_AGENT_URL", value: getSetting("PAPER_AGENT_URL") || notSet, descriptionKey: CONFIG_KEYS.desc.PAPER_AGENT_URL }),
          addItemKeys({ key: "EXPERT_AGENT_URL", value: getSetting("EXPERT_AGENT_URL") || notSet, descriptionKey: CONFIG_KEYS.desc.EXPERT_AGENT_URL }),
          addItemKeys({ key: "REVIEW_AGENT_URL", value: getSetting("REVIEW_AGENT_URL") || notSet, descriptionKey: CONFIG_KEYS.desc.REVIEW_AGENT_URL }),
          addItemKeys({ key: "PLAGIARISM_AGENT_URL", value: getSetting("PLAGIARISM_AGENT_URL") || notSet, descriptionKey: CONFIG_KEYS.desc.PLAGIARISM_AGENT_URL }),
        ],
      },
      {
        titleKey: CONFIG_KEYS.section.openai,
        descriptionKey: CONFIG_KEYS.section.openaiDesc,
        items: [
          addItemKeys({
            key: "central_llm",
            keyLabel: CONFIG_KEYS.item.centralLlm,
            value: centralConfig.provider === "skip" ? "Bỏ qua" : `${centralConfig.provider} / ${centralConfig.model || "(chưa nhập model)"}`,
            descriptionKey: CONFIG_KEYS.desc.central_llm,
            secret: false,
          }),
          addItemKeys({ key: "SERPAPI_KEY", value: mask(!!getSetting("SERPAPI_KEY")), descriptionKey: CONFIG_KEYS.desc.SERPAPI_KEY, secret: true }),
          addItemKeys({ key: "CORS_ORIGIN", value: getSetting("CORS_ORIGIN", "http://localhost:3000,http://localhost:3002,http://127.0.0.1:3000"), descriptionKey: CONFIG_KEYS.desc.CORS_ORIGIN }),
          addItemKeys({ key: "PRIMARY_DOMAIN", value: getSetting("PRIMARY_DOMAIN", "your-domain.com"), descriptionKey: CONFIG_KEYS.desc.PRIMARY_DOMAIN }),
          addItemKeys({ key: "RUNNING_IN_DOCKER", value: getSetting("RUNNING_IN_DOCKER", "false"), descriptionKey: CONFIG_KEYS.desc.RUNNING_IN_DOCKER }),
          addItemKeys({ key: "FEEDBACK_HUB_URL", value: getSetting("FEEDBACK_HUB_URL") || notSet, descriptionKey: CONFIG_KEYS.desc.FEEDBACK_HUB_URL }),
          addItemKeys({ key: "FEEDBACK_HUB_PROJECT", value: getSetting("FEEDBACK_HUB_PROJECT") || notSet, descriptionKey: CONFIG_KEYS.desc.FEEDBACK_HUB_PROJECT }),
          addItemKeys({ key: "FEEDBACK_HUB_SECRET", value: mask(!!getSetting("FEEDBACK_HUB_SECRET")), descriptionKey: CONFIG_KEYS.desc.FEEDBACK_HUB_SECRET, secret: true }),
          addItemKeys({ key: "ADMIN_EMAILS", value: getSetting("ADMIN_EMAILS") || notSet, descriptionKey: CONFIG_KEYS.desc.ADMIN_EMAILS }),
        ],
      },
      {
        titleKey: CONFIG_KEYS.section.personalization,
        descriptionKey: CONFIG_KEYS.section.personalizationDesc,
        items: [
          addItemKeys({ key: "HRM_API_BASE_URL", value: getSetting("HRM_API_BASE_URL") || notSet, descriptionKey: CONFIG_KEYS.desc.HRM_API_BASE_URL }),
          addItemKeys({ key: "HRM_API_KEY", value: mask(!!getSetting("HRM_API_KEY")), descriptionKey: CONFIG_KEYS.desc.HRM_API_KEY, secret: true }),
          addItemKeys({ key: "profile_sync_enabled", value: getSetting("profile_sync_enabled") || notSet, descriptionKey: CONFIG_KEYS.desc.profile_sync_enabled }),
          addItemKeys({ key: "STUDENT_API_BASE_URL", value: getSetting("STUDENT_API_BASE_URL") || notSet, descriptionKey: CONFIG_KEYS.desc.STUDENT_API_BASE_URL }),
          addItemKeys({ key: "STUDENT_API_KEY", value: mask(!!getSetting("STUDENT_API_KEY")), descriptionKey: CONFIG_KEYS.desc.STUDENT_API_KEY, secret: true }),
          addItemKeys({ key: "STUDENT_API_AUTH_HEADER", value: getSetting("STUDENT_API_AUTH_HEADER") || notSet, descriptionKey: CONFIG_KEYS.desc.STUDENT_API_AUTH_HEADER }),
          addItemKeys({ key: "STUDENT_EMAIL_DOMAIN", value: getSetting("STUDENT_EMAIL_DOMAIN") || notSet, descriptionKey: CONFIG_KEYS.desc.STUDENT_EMAIL_DOMAIN }),
          addItemKeys({ key: "STUDENT_FIELD_MAP", value: getSetting("STUDENT_FIELD_MAP") || notSet, descriptionKey: CONFIG_KEYS.desc.STUDENT_FIELD_MAP }),
          addItemKeys({ key: "SEMANTIC_SCHOLAR_API_KEY", value: mask(!!getSetting("SEMANTIC_SCHOLAR_API_KEY")), descriptionKey: CONFIG_KEYS.desc.SEMANTIC_SCHOLAR_API_KEY, secret: true }),
          addItemKeys({ key: "OPENALEX_API_KEY", value: mask(!!getSetting("OPENALEX_API_KEY")), descriptionKey: CONFIG_KEYS.desc.OPENALEX_API_KEY, secret: true }),
          addItemKeys({ key: "CORE_API_KEY", value: mask(!!getSetting("CORE_API_KEY")), descriptionKey: CONFIG_KEYS.desc.CORE_API_KEY, secret: true }),
          addItemKeys({ key: "LITERATURE_CONTACT_EMAIL", value: getSetting("LITERATURE_CONTACT_EMAIL") || notSet, descriptionKey: CONFIG_KEYS.desc.LITERATURE_CONTACT_EMAIL }),
          addItemKeys({ key: "LITERATURE_STORE_LABEL", value: getSetting("LITERATURE_STORE_LABEL") || notSet, descriptionKey: CONFIG_KEYS.desc.LITERATURE_STORE_LABEL }),
          addItemKeys({ key: "LITERATURE_STORE_URL", value: getSetting("LITERATURE_STORE_URL") || notSet, descriptionKey: CONFIG_KEYS.desc.LITERATURE_STORE_URL }),
          addItemKeys({ key: "LITERATURE_DISABLED_SOURCES", value: getSetting("LITERATURE_DISABLED_SOURCES") || notSet, descriptionKey: CONFIG_KEYS.desc.LITERATURE_DISABLED_SOURCES }),
          addItemKeys({ key: "STAGE_READING_RESOURCES", value: getSetting("STAGE_READING_RESOURCES") || notSet, descriptionKey: CONFIG_KEYS.desc.STAGE_READING_RESOURCES }),
          addItemKeys({ key: "LIBRARY_SEARCH_LABEL", value: getSetting("LIBRARY_SEARCH_LABEL") || notSet, descriptionKey: CONFIG_KEYS.desc.LIBRARY_SEARCH_LABEL }),
          addItemKeys({ key: "LIBRARY_SEARCH_URL", value: getSetting("LIBRARY_SEARCH_URL") || notSet, descriptionKey: CONFIG_KEYS.desc.LIBRARY_SEARCH_URL }),
          addItemKeys({ key: "LIBRARY_SEARCH_KEY", value: mask(!!getSetting("LIBRARY_SEARCH_KEY")), descriptionKey: CONFIG_KEYS.desc.LIBRARY_SEARCH_KEY, secret: true }),
          addItemKeys({ key: "RESEARCH_EXPORT_SALT", value: mask(!!getSetting("RESEARCH_EXPORT_SALT")), descriptionKey: CONFIG_KEYS.desc.RESEARCH_EXPORT_SALT, secret: true }),
        ],
      },
    ]
    res.json({ sections })
  } catch (err: any) {
    res.status(500).json({ error: "Internal Server Error", message: err.message })
  }
})

router.post("/config", adminOnly, async (req: Request, res: Response) => {
  try {
    const updates = req.body?.updates as Record<string, string> | undefined
    if (!updates || typeof updates !== "object") {
      return res.status(400).json({ error: "Body must include updates: { key: value, ... }" })
    }
    const allowed = getAllowedKeys()
    for (const key of Object.keys(updates)) {
      if (!allowed.has(key)) continue
      const value = updates[key] == null ? "" : String(updates[key])
      await query(
        `INSERT INTO ai_portal.app_settings (key, value) VALUES ($1, $2)
         ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value`,
        [key, value.trim()]
      )
    }
    await loadRuntimeConfigFromDb()
    res.json({ ok: true })
  } catch (err: any) {
    res.status(500).json({ error: "Internal Server Error", message: err.message })
  }
})

router.get("/app-settings", adminOnly, async (req: Request, res: Response) => {
  try {
    const rows = await query(
      `SELECT key, value FROM ai_portal.app_settings WHERE key = ANY($1::text[])`,
      [APP_SETTINGS_KEYS as unknown as string[]]
    )
    const map: Record<string, string> = {}
    for (const r of rows.rows as { key: string; value: string }[]) {
      map[r.key] = r.value ?? ""
    }
    const guestLimit = parseInt(map.guest_daily_message_limit ?? "1", 10)
    const userLimit = parseInt(map.user_daily_message_limit ?? "100", 10)
    const guestLoginEnabled = map.guest_login_enabled !== "false"
    res.json({
      guest_daily_message_limit: Number.isInteger(guestLimit) && guestLimit >= 0 ? guestLimit : 1,
      user_daily_message_limit: Number.isInteger(userLimit) && userLimit >= 0 ? userLimit : 100,
      guest_login_enabled: guestLoginEnabled,
      default_locale: (map.default_locale || "en").trim() || "en",
      plugin_qdrant_enabled: map.plugin_qdrant_enabled === "true",
      qdrant_url: (map.qdrant_url || "").trim(),
      projects_enabled: map.projects_enabled !== "false",
      public_locales: parsePublicLocales(map.public_locales),
    })
  } catch (err: any) {
    res.status(500).json({ error: "Internal Server Error", message: err.message })
  }
})

router.patch("/app-settings", adminOnly, async (req: Request, res: Response) => {
  try {
    const { guest_daily_message_limit, user_daily_message_limit, apply_to_all_users, guest_login_enabled, default_locale, public_locales, plugin_qdrant_enabled, qdrant_url, projects_enabled } =
      req.body ?? {}
    if (guest_daily_message_limit !== undefined) {
      const n = Number(guest_daily_message_limit)
      if (!Number.isInteger(n) || n < 0) {
        return res.status(400).json({ errorCode: "guest_limit_invalid" })
      }
      await query(
        `INSERT INTO ai_portal.app_settings (key, value) VALUES ('guest_daily_message_limit', $1)
         ON CONFLICT (key) DO UPDATE SET value = $1`,
        [String(n)]
      )
    }
    let appliedCount: number | undefined
    if (user_daily_message_limit !== undefined) {
      const n = Number(user_daily_message_limit)
      if (!Number.isInteger(n) || n < 0 || n > 100000) {
        return res.status(400).json({ errorCode: "user_limit_invalid" })
      }
      await query(
        `INSERT INTO ai_portal.app_settings (key, value) VALUES ('user_daily_message_limit', $1)
         ON CONFLICT (key) DO UPDATE SET value = $1`,
        [String(n)]
      )
      // n đã được kiểm tra là số nguyên → an toàn để nội suy vào DDL (DEFAULT không nhận tham số bind).
      await query(`ALTER TABLE ai_portal.users ALTER COLUMN daily_message_limit SET DEFAULT ${n}`)
      if (apply_to_all_users === true) {
        const r = await query(
          `UPDATE ai_portal.users SET daily_message_limit = $1, updated_at = now()
           WHERE is_admin IS NOT TRUE
             AND COALESCE(role, 'user') NOT IN ('admin', 'developer')`,
          [n]
        )
        appliedCount = r.rowCount ?? 0
      }
    }
    if (default_locale !== undefined) {
      const loc = String(default_locale).trim().toLowerCase()
      if (loc.length >= 2 && loc.length <= 20 && /^[a-z0-9]+$/.test(loc)) {
        await query(
          `INSERT INTO ai_portal.app_settings (key, value) VALUES ('default_locale', $1)
           ON CONFLICT (key) DO UPDATE SET value = $1`,
          [loc]
        )
      }
    }
    if (plugin_qdrant_enabled !== undefined) {
      const v = plugin_qdrant_enabled === true || plugin_qdrant_enabled === "true" ? "true" : "false"
      await query(
        `INSERT INTO ai_portal.app_settings (key, value) VALUES ('plugin_qdrant_enabled', $1)
         ON CONFLICT (key) DO UPDATE SET value = $1`,
        [v]
      )
    }
    if (qdrant_url !== undefined) {
      const url = String(qdrant_url ?? "").trim()
      await query(
        `INSERT INTO ai_portal.app_settings (key, value) VALUES ('qdrant_url', $1)
         ON CONFLICT (key) DO UPDATE SET value = $1`,
        [url]
      )
    }
    if (projects_enabled !== undefined) {
      const v = projects_enabled === true || projects_enabled === "true" ? "true" : "false"
      await query(
        `INSERT INTO ai_portal.app_settings (key, value) VALUES ('projects_enabled', $1)
         ON CONFLICT (key) DO UPDATE SET value = $1`,
        [v]
      )
    }
    if (public_locales !== undefined) {
      // Accept array or CSV string; keep only valid codes, store as CSV.
      const list = Array.isArray(public_locales)
        ? public_locales
        : String(public_locales ?? "").split(",")
      const csv = [...new Set(
        list.map((s: unknown) => String(s).trim().toLowerCase()).filter((s: string) => /^[a-z0-9]{2,20}$/.test(s))
      )].join(",")
      await query(
        `INSERT INTO ai_portal.app_settings (key, value) VALUES ('public_locales', $1)
         ON CONFLICT (key) DO UPDATE SET value = $1`,
        [csv]
      )
    }
    if (guest_login_enabled !== undefined) {
      const v = guest_login_enabled === true || guest_login_enabled === "true" ? "true" : "false"
      await query(
        `INSERT INTO ai_portal.app_settings (key, value) VALUES ('guest_login_enabled', $1)
         ON CONFLICT (key) DO UPDATE SET value = $1`,
        [v]
      )
    }
    if (plugin_qdrant_enabled !== undefined || qdrant_url !== undefined) {
      await loadRuntimeConfigFromDb()
    }
    const rows = await query(
      `SELECT key, value FROM ai_portal.app_settings WHERE key = ANY($1::text[])`,
      [APP_SETTINGS_KEYS as unknown as string[]]
    )
    const map: Record<string, string> = {}
    for (const r of rows.rows as { key: string; value: string }[]) {
      map[r.key] = r.value ?? ""
    }
    const guestLimit = parseInt(map.guest_daily_message_limit ?? "1", 10)
    const userLimit = parseInt(map.user_daily_message_limit ?? "100", 10)
    const guestLoginEnabled = map.guest_login_enabled !== "false"
    res.json({
      guest_daily_message_limit: Number.isInteger(guestLimit) && guestLimit >= 0 ? guestLimit : 1,
      user_daily_message_limit: Number.isInteger(userLimit) && userLimit >= 0 ? userLimit : 100,
      ...(appliedCount !== undefined ? { applied_count: appliedCount } : {}),
      guest_login_enabled: guestLoginEnabled,
      default_locale: (map.default_locale || "en").trim() || "en",
      plugin_qdrant_enabled: map.plugin_qdrant_enabled === "true",
      qdrant_url: (map.qdrant_url || "").trim(),
      projects_enabled: map.projects_enabled !== "false",
      public_locales: parsePublicLocales(map.public_locales),
    })
  } catch (err: any) {
    res.status(500).json({ error: "Internal Server Error", message: err.message })
  }
})

/** Bản đồ tên công cụ theo ngôn ngữ (app_settings key `tool_names:<locale>`). */
function toolNamesKey(rawLocale: unknown): string | null {
  const loc = typeof rawLocale === "string" ? rawLocale.trim().toLowerCase() : ""
  return /^[a-z0-9]{2,20}$/.test(loc) ? `tool_names:${loc}` : null
}

router.get("/tool-names", adminOnly, async (req: Request, res: Response) => {
  try {
    const key = toolNamesKey(req.query.locale)
    if (!key) return res.json({ names: {} })
    const r = await query<{ value: string }>(`SELECT value FROM ai_portal.app_settings WHERE key = $1 LIMIT 1`, [key])
    let names: Record<string, string> = {}
    try {
      const v = JSON.parse(r.rows[0]?.value || "{}")
      if (v && typeof v === "object" && !Array.isArray(v)) names = v
    } catch { /* ignore */ }
    res.json({ names })
  } catch (err: any) {
    res.status(500).json({ error: err?.message ?? "Internal Server Error" })
  }
})

router.patch("/tool-names", adminOnly, async (req: Request, res: Response) => {
  try {
    const key = toolNamesKey(req.query.locale)
    if (!key) return res.status(400).json({ error: "Invalid or missing locale" })
    const input = (req.body?.names ?? {}) as Record<string, unknown>
    const names: Record<string, string> = {}
    if (input && typeof input === "object" && !Array.isArray(input)) {
      for (const [alias, val] of Object.entries(input)) {
        const a = String(alias).trim()
        const name = typeof val === "string" ? val.trim() : ""
        if (a && name) names[a] = name // chỉ lưu alias có tên; bỏ trống = kế thừa tên gốc
      }
    }
    await query(
      `INSERT INTO ai_portal.app_settings (key, value) VALUES ($1, $2)
       ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value`,
      [key, JSON.stringify(names)]
    )
    res.json({ names })
  } catch (err: any) {
    res.status(500).json({ error: err?.message ?? "Internal Server Error" })
  }
})

router.get("/central-agent-config", adminOnly, async (_req: Request, res: Response) => {
  try {
    const config = await getCentralAgentConfig()
    res.json(config)
  } catch (err: any) {
    res.status(500).json({ error: "Internal Server Error", message: err?.message })
  }
})

/** GET /api/admin/ollama-models?base_url=https://...&extra_headers=<JSON> — fetch model list from vLLM/OpenAI-compatible /v1/models (fallback Ollama /api/tags) */
router.get("/ollama-models", adminOnly, async (req: Request, res: Response) => {
  try {
    const baseUrl = (req.query.base_url as string)?.trim()?.replace(/\/+$/, "")
    if (!baseUrl) {
      return res.status(400).json({ error: "base_url is required" })
    }
    const headers: Record<string, string> = {}
    const rawHeaders = req.query.extra_headers
    if (typeof rawHeaders === "string" && rawHeaders.trim()) {
      try {
        const parsed = JSON.parse(rawHeaders)
        if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
          for (const [k, v] of Object.entries(parsed as Record<string, unknown>)) {
            if (typeof k === "string" && k.trim() && typeof v === "string") headers[k.trim()] = v
          }
        }
      } catch {
        // ignore invalid JSON
      }
    }
    // Ollama liệt kê model ở /api/tags; vLLM và các server OpenAI-compatible khác ở /v1/models ({ data: [{ id }] }).
    const root = baseUrl.replace(/\/v1\/?$/, "")
    let models: string[] = []
    let lastStatus = 0
    for (const url of [`${root}/v1/models`, `${root}/api/tags`]) {
      try {
        const response = await fetch(url, { method: "GET", headers, signal: AbortSignal.timeout(15000) })
        lastStatus = response.status
        if (!response.ok) continue
        const data = (await response.json()) as {
          data?: Array<{ id?: string }>
          models?: Array<{ name?: string; model?: string }>
        }
        const ids = Array.isArray(data?.data) ? data.data.map((m) => (typeof m.id === "string" ? m.id.trim() : "")) : []
        const tags = Array.isArray(data?.models)
          ? data.models.map((m) => (typeof m.name === "string" ? m.name.trim() : typeof m.model === "string" ? m.model.trim() : ""))
          : []
        models = [...ids, ...tags].filter(Boolean)
        if (models.length > 0) break
      } catch {
        // thử endpoint kế tiếp
      }
    }
    if (models.length === 0 && lastStatus) {
      return res.status(lastStatus).json({ error: `LLM server returned ${lastStatus}` })
    }
    res.json({ models })
  } catch (err: any) {
    res.status(500).json({ error: err?.message || "Failed to fetch Ollama models" })
  }
})

router.patch("/central-agent-config", adminOnly, async (req: Request, res: Response) => {
  try {
    const body = req.body ?? {}
    const allowed: CentralLlmProvider[] = ["openai", "gemini", "anthropic", "openai_compatible", "ollama", "skip"]
    const provider = allowed.includes(body.provider) ? (body.provider as CentralLlmProvider) : undefined
    const model = typeof body.model === "string" ? body.model.trim() : undefined
    const api_key =
      typeof body.api_key === "string" && body.api_key.trim() !== ""
        ? body.api_key.trim()
        : undefined
    const base_url =
      typeof body.base_url === "string" && body.base_url.trim() !== ""
        ? body.base_url.trim()
        : undefined
    const system_prompt = typeof body.system_prompt === "string" ? body.system_prompt : undefined
    const models =
      Array.isArray(body.models) ? body.models.filter((m: unknown): m is string => typeof m === "string").map((m: string) => m.trim()).filter(Boolean) : undefined
    const extra_headers =
      typeof body.extra_headers === "string" || (body.extra_headers && typeof body.extra_headers === "object")
        ? body.extra_headers
        : undefined
    const routing_enabled = typeof body.routing_enabled === "boolean" ? body.routing_enabled : undefined
    const config = await updateCentralAgentConfig({ provider, model, api_key, base_url, system_prompt, models, extra_headers, routing_enabled })
    invalidateCentralAgentMetadataCache()
    res.json(config)
  } catch (err: any) {
    res.status(500).json({ error: "Internal Server Error", message: err?.message })
  }
})

router.post("/settings/reset-database", adminOnly, async (req: Request, res: Response) => {
  try {
    const { confirm: confirmValue } = req.body ?? {}
    if (confirmValue !== "RESET") {
      return res.status(400).json({ errorCode: "reset_confirm_required" })
    }

    const database = getDatabaseName()
    if (database === "postgres") {
      return res.status(400).json({ errorCode: "reset_no_database" })
    }

    // Drop entire ai_portal schema (tables, data) — no DROP DATABASE so it still works with other connections (pgAdmin, etc.)
    await query("DROP SCHEMA IF EXISTS ai_portal CASCADE")

    // Close pool so next connection sees the new schema
    resetPool()

    const host = getBootstrapEnv("POSTGRES_HOST", "localhost")
    const port = Number(getBootstrapEnv("POSTGRES_PORT", "5432"))
    const user = getBootstrapEnv("POSTGRES_USER", "postgres")
    const password = getBootstrapEnv("POSTGRES_PASSWORD", "") || "postgres"
    const backendRoot = getBackendRoot()
    const schemaPath = path.join(backendRoot, "schema.sql")
    if (!fs.existsSync(schemaPath)) {
      return res.status(500).json({ errorCode: "reset_schema_not_found", schemaPath })
    }

    const result = spawnSync(
      "psql",
      ["-h", host, "-p", String(port), "-d", database, "-U", user, "-f", schemaPath, "-v", "ON_ERROR_STOP=1"],
      {
        encoding: "utf8",
        env: { ...process.env, PGPASSWORD: password },
        timeout: 120_000,
      }
    )
    if (result.error) {
      return res.status(503).json({ errorCode: "reset_psql_failed", message: result.error.message, database })
    }
    if (result.status !== 0) {
      return res.status(500).json({
        errorCode: "reset_schema_error",
        message: result.stderr || result.stdout || String(result.status),
      })
    }

    res.json({ ok: true, messageKey: "admin.settings.resetDoneMessage" })
  } catch (err: any) {
    console.error("POST /api/admin/settings/reset-database error:", err)
    res.status(500).json({ errorCode: "reset_failed", message: err?.message ?? String(err) })
  }
})

router.get("/projects", adminOnly, async (req: Request, res: Response) => {
  try {
    const result = await query(`
      SELECT p.id, p.user_id, p.name, p.description, p.team_members, p.file_keys, p.created_at, p.updated_at,
             u.email AS user_email, u.display_name AS user_display_name, u.full_name AS user_full_name
      FROM ai_portal.projects p
      JOIN ai_portal.users u ON u.id = p.user_id
      ORDER BY p.updated_at DESC NULLS LAST, p.created_at DESC
    `)
    const projects = result.rows.map((r: Record<string, unknown>) => ({
      id: r.id,
      user_id: r.user_id,
      name: r.name,
      description: r.description,
      team_members: r.team_members ?? [],
      file_keys: r.file_keys ?? [],
      created_at: r.created_at,
      updated_at: r.updated_at,
      user_email: r.user_email,
      user_display_name: r.user_display_name,
      user_full_name: r.user_full_name,
    }))
    res.json({ projects })
  } catch (err: any) {
    console.error("Error fetching projects:", err)
    res.status(500).json({
      error: "Internal Server Error",
      message: err.message,
    })
  }
})

export default router
