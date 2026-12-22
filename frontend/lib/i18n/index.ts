// Built-in: en, zh, hi, es, vi (4 most spoken + Vietnam). Custom locales via Admin → Settings (upload package).
import { vi } from "./locales/vi"
import { en } from "./locales/en"
import { monitoringVi, monitoringEn } from "./locales/monitoring"
import { desktopFolderVi, desktopFolderEn } from "./locales/desktop"
import { desktopDownloadVi, desktopDownloadEn } from "./locales/desktop-download"
import { rprofileVi, rprofileEn } from "./locales/research-profile"
import { pdataVi, pdataEn } from "./locales/personal-data"
import { pnavVi, pnavEn } from "./locales/personalization-nav"
import { litVi, litEn } from "./locales/literature"
import { padvVi, padvEn } from "./locales/project-advice"

export const BUILTIN_LOCALES = ["en", "zh", "hi", "es", "vi"] as const
export type BuiltinLocale = (typeof BUILTIN_LOCALES)[number]
export type Locale = BuiltinLocale | string

const STORAGE_KEY = "neu-locale"

/** Validate locale code (2–5 chars, lowercase letters/numbers). */
export function isValidLocaleCode(code: string): boolean {
  return /^[a-z0-9]{2,5}$/.test(code)
}

export function getStoredLocale(): Locale {
  if (typeof window === "undefined") return "en"
  try {
    const v = localStorage.getItem(STORAGE_KEY)
    if (!v) return "en"
    if (BUILTIN_LOCALES.includes(v as BuiltinLocale)) return v as BuiltinLocale
    if (isValidLocaleCode(v)) return v
  } catch (_) {}
  return "en"
}

export function setStoredLocale(locale: Locale) {
  try {
    localStorage.setItem(STORAGE_KEY, String(locale))
  } catch (_) {}
}

/** Nằm sẵn trong gói chính: hai ngôn ngữ hay dùng. Ngôn ngữ khác tải bằng loadLocale() để điện thoại không phải tải cả năm. */
export const translations: Partial<Record<BuiltinLocale, Record<string, string>>> = {
  vi: { ...monitoringVi, ...desktopFolderVi, ...desktopDownloadVi, ...rprofileVi, ...pdataVi, ...pnavVi, ...litVi, ...padvVi, ...vi },
  en: { ...monitoringEn, ...desktopFolderEn, ...desktopDownloadEn, ...rprofileEn, ...pdataEn, ...pnavEn, ...litEn, ...padvEn, ...en },
}

const localeLoaders: Partial<Record<string, () => Promise<Record<string, string>>>> = {
  zh: () => import("./locales/zh").then((m) => m.zh),
  hi: () => import("./locales/hi").then((m) => m.hi),
  es: () => import("./locales/es").then((m) => m.es),
}

/** Tải gói chữ của ngôn ngữ nếu chưa có. true = vừa tải xong, giao diện cần dựng lại; trong lúc chờ t() trả tiếng Anh. */
export async function loadLocale(locale: Locale): Promise<boolean> {
  const loc = String(locale)
  const loader = localeLoaders[loc]
  if (!loader || translations[loc as BuiltinLocale]) return false
  try {
    translations[loc as BuiltinLocale] = await loader()
    return true
  } catch {
    return false
  }
}

export function t(locale: Locale, key: string): string {
  const loc = String(locale)
  const builtin = BUILTIN_LOCALES.includes(loc as BuiltinLocale) ? translations[loc as BuiltinLocale]?.[key] : undefined
  if (builtin) return builtin
  return translations.en?.[key] ?? translations.vi?.[key] ?? key
}

const LOCALE_LABELS: Record<BuiltinLocale, string> = {
  vi: "Tiếng Việt",
  en: "English",
  zh: "中文",
  hi: "हिन्दी",
  es: "Español",
}

/** Display label for locale. Built-in: native name; custom: code. */
export function getLocaleLabel(locale: string): string {
  return LOCALE_LABELS[locale as BuiltinLocale] ?? locale
}
