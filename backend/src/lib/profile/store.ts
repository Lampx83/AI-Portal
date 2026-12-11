/**
 * Đọc/ghi hồ sơ nghiên cứu (ai_portal.user_research_profiles).
 * Mỗi hàm chỉ thao tác theo userId được truyền vào — kiểm tra quyền (chỉ chính chủ/admin) là việc của route.
 */
import { query } from "../db"
import { AI_BASIS, AI_FIELD_IDS, autofillFromImported, mergeAutofill } from "./autofill"
import { completeness, sanitizeStoredDeclared, validateDeclared, type DeclaredError } from "./catalog"
import { inferRole } from "./personal"
import type { ImportedProfile, ProfileRole, ResearchProfile } from "./types"

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

interface ProfileRow {
  imported: unknown
  imported_source: string | null
  imported_at: Date | string | null
  declared: unknown
  declared_updated_at: Date | string | null
  /** Gợi ý của AI: { hash, values }. */
  autofill?: unknown
  /** Mục tự điền mà người dùng đã xoá. */
  dismissed?: unknown
  position: string | null
  dept_name: string | null
}

const iso = (v: Date | string | null | undefined): string | null => (v ? new Date(v).toISOString() : null)

function asImported(raw: unknown): ImportedProfile | null {
  if (!raw || typeof raw !== "object" || Array.isArray(raw) || Object.keys(raw as object).length === 0) return null
  return raw as ImportedProfile
}

/** Dựng ResearchProfile từ một dòng truy vấn (hàm thuần, để test). */
export function buildResearchProfile(userId: string, row: ProfileRow | undefined): ResearchProfile {
  const imported = asImported(row?.imported)
  const role: ProfileRole = inferRole(imported?.role, row?.position ?? undefined)
  const auto = autofillFromImported(imported)
  if (imported?.role === "lecturer") {
    const ai = sanitizeStoredDeclared((row?.autofill as { values?: unknown } | null | undefined)?.values)
    for (const id of AI_FIELD_IDS) {
      if (ai[id] === undefined) continue
      auto.values[id] = ai[id]
      auto.basis[id] = AI_BASIS
    }
  }
  const dismissed = Array.isArray(row?.dismissed) ? (row.dismissed as unknown[]).filter((x): x is string => typeof x === "string") : []
  const { declared, autoFields } = mergeAutofill(sanitizeStoredDeclared(row?.declared), auto.values, dismissed)
  return {
    userId,
    role,
    imported,
    importedSource: row?.imported_source ?? null,
    importedAt: iso(row?.imported_at),
    declared,
    declaredUpdatedAt: iso(row?.declared_updated_at),
    autoFields,
    autoBasis: Object.fromEntries(autoFields.map((k) => [k, auto.basis[k]])),
    completeness: completeness({ declared, role }),
    userUnit: row?.dept_name?.trim() || undefined,
    userPosition: row?.position?.trim() || undefined,
  }
}

/**
 * Hồ sơ nghiên cứu của một người dùng (cho nơi khác dùng: tra cứu, gợi ý, Central).
 * Trả null nếu người dùng không tồn tại. Bảng chưa có (migration 028 chưa chạy) → hồ sơ rỗng, không ném lỗi.
 */
export async function getResearchProfile(userId: string): Promise<ResearchProfile | null> {
  if (!UUID_RE.test(userId)) return null
  try {
    const r = await query<ProfileRow>(
      `SELECT p.imported, p.imported_source, p.imported_at, p.declared, p.declared_updated_at, p.autofill, p.dismissed,
              u.position, d.name AS dept_name
         FROM ai_portal.users u
         LEFT JOIN ai_portal.user_research_profiles p ON p.user_id = u.id
         LEFT JOIN ai_portal.departments d ON d.id = u.department_id
        WHERE u.id = $1::uuid`,
      [userId]
    )
    if (!r.rows[0]) return null
    return buildResearchProfile(userId, r.rows[0])
  } catch (e) {
    if ((e as { code?: string })?.code === "42P01") {
      // bảng chưa tồn tại: lấy phần còn lại từ users nếu được
      try {
        const u = await query<{ position: string | null; dept_name: string | null }>(
          `SELECT u.position, d.name AS dept_name FROM ai_portal.users u
             LEFT JOIN ai_portal.departments d ON d.id = u.department_id WHERE u.id = $1::uuid`,
          [userId]
        )
        if (!u.rows[0]) return null
        return buildResearchProfile(userId, { imported: null, imported_source: null, imported_at: null, declared: null, declared_updated_at: null, ...u.rows[0] })
      } catch {
        return null
      }
    }
    throw e
  }
}

export type SaveDeclaredResult =
  | { ok: true; profile: ResearchProfile; unknown: string[] }
  | { ok: false; errors: DeclaredError[]; unknown: string[] }

/** Cập nhật tự khai (bản vá từng trường). Chỉ ghi cột declared — KHÔNG đụng imported. */
export async function saveDeclaredPatch(userId: string, input: unknown): Promise<SaveDeclaredResult> {
  const patch = validateDeclared(input)
  if (patch.errors.length) return { ok: false, errors: patch.errors, unknown: patch.unknown }
  // một câu lệnh nguyên tử: bỏ các trường bị xoá rồi gộp giá trị mới (không đọc-rồi-ghi → không mất cập nhật khi gửi song song).
  // Xoá một giá trị HỆ THỐNG điền thì ghi vào dismissed để không điền lại. Xoá giá trị do mình gõ thì không ghi
  // (gợi ý của hệ thống hiện lại). Khai lại một mục thì bỏ nó khỏi dismissed.
  await query(
    `INSERT INTO ai_portal.user_research_profiles AS p (user_id, declared, dismissed, declared_updated_at, updated_at)
     VALUES ($1::uuid, $2::jsonb, $3::text[], now(), now())
     ON CONFLICT (user_id) DO UPDATE
       SET declared = (COALESCE(p.declared, '{}'::jsonb) - $3::text[]) || $2::jsonb,
           dismissed = ARRAY(
             SELECT DISTINCT x
               FROM unnest(p.dismissed || ARRAY(SELECT c FROM unnest($3::text[]) AS c WHERE NOT (COALESCE(p.declared, '{}'::jsonb) ? c))) AS x
              WHERE NOT (x = ANY($4::text[]))),
           declared_updated_at = now(), updated_at = now()`,
    [userId, JSON.stringify(patch.value), patch.cleared, Object.keys(patch.value)]
  )
  const profile = await getResearchProfile(userId)
  return { ok: true, profile: profile as ResearchProfile, unknown: patch.unknown }
}
