"use client"

import { useCallback, useEffect, useMemo, useState, type MutableRefObject } from "react"
import Link from "next/link"
import { CheckCircle2, Lock, Loader2 } from "lucide-react"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { Button } from "@/components/ui/button"
import { Badge } from "@/components/ui/badge"
import { Checkbox } from "@/components/ui/checkbox"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group"
import { Textarea } from "@/components/ui/textarea"
import { useLanguage } from "@/contexts/language-context"
import {
  getCatalog,
  getMyResearchProfile,
  saveMyDeclared,
  type Catalog,
  type CatalogField,
  type DeclaredProfile,
  type DeclaredValue,
  type ImportedProfile,
  type MyResearchProfile,
} from "@/lib/api/research-profile"

const DATE_LOCALE: Record<string, string> = { vi: "vi-VN", en: "en-US", zh: "zh-CN", hi: "hi-IN", es: "es-ES" }

/** Giá trị nháp trong form: chuỗi cho single/text/number (rỗng = chưa khai), mảng cho multi. */
type Draft = Record<string, string | string[]>

function toDraft(declared: DeclaredProfile): Draft {
  const d: Draft = {}
  for (const [k, v] of Object.entries(declared)) d[k] = Array.isArray(v) ? v : String(v)
  return d
}

function sameValue(a: string | string[] | undefined, b: string | string[] | undefined): boolean {
  const x = a ?? ""
  const y = b ?? ""
  if (Array.isArray(x) || Array.isArray(y)) return JSON.stringify(Array.isArray(x) ? x : x === "" ? [] : [x]) === JSON.stringify(Array.isArray(y) ? y : y === "" ? [] : [y])
  return x === y
}

function fill(template: string, vars: Record<string, string | number>): string {
  return Object.entries(vars).reduce((s, [k, v]) => s.split(`{${k}}`).join(String(v)), template)
}

function ImportedCard({ profile }: { profile: MyResearchProfile }) {
  const { t, locale } = useLanguage()
  const imp: ImportedProfile | null = profile.imported
  const rows: [string, string][] = []
  if (imp) {
    rows.push([t("rprofile.system.role"), t(`rprofile.system.role.${imp.role}`)])
    if (imp.unit) rows.push([t("rprofile.system.unit"), imp.unit])
    if (imp.academicRank) rows.push([t("rprofile.system.rank"), imp.academicRank])
    if (imp.academicDegree) rows.push([t("rprofile.system.degree"), imp.academicDegree])
    if (imp.publications) {
      const p = imp.publications
      rows.push([t("rprofile.system.pubs"), fill(t("rprofile.system.pubsValue"), { count: p.count, q: p.q1q2, from: p.periodFrom.slice(0, 4), to: p.periodTo.slice(0, 4) })])
    }
    if (imp.student) {
      const { major, program, cohort, secondProgram } = imp.student
      if (major) rows.push([t("rprofile.system.major"), major])
      if (cohort) rows.push([t("rprofile.system.cohort"), cohort])
      if (program) rows.push([t("rprofile.system.program"), program])
      if (secondProgram) rows.push([t("rprofile.system.secondProgram"), secondProgram])
    }
  }
  const sourceKey = profile.importedSource ? `rprofile.system.source.${profile.importedSource}` : ""
  const syncedAt = profile.importedAt ? new Date(profile.importedAt).toLocaleDateString(DATE_LOCALE[locale] ?? "en-US") : ""
  return (
    <Card>
      <CardHeader>
        <div className="flex items-center justify-between gap-2">
          <CardTitle className="flex items-center gap-2 text-base">
            <Lock className="h-4 w-4 text-muted-foreground" aria-hidden />
            {t("rprofile.system.title")}
          </CardTitle>
          <Badge variant="secondary">{t("rprofile.system.readonly")}</Badge>
        </div>
        <CardDescription>{t("rprofile.system.desc")}</CardDescription>
      </CardHeader>
      <CardContent>
        {rows.length === 0 ? (
          <p className="text-sm text-muted-foreground">{t("rprofile.system.none")}</p>
        ) : (
          <>
            <dl className="grid grid-cols-1 gap-x-6 gap-y-2 text-sm sm:grid-cols-[max-content_1fr]">
              {rows.map(([k, v]) => (
                <div key={k} className="contents">
                  <dt className="text-muted-foreground">{k}</dt>
                  <dd className="font-medium">{v}</dd>
                </div>
              ))}
            </dl>
            {imp?.works && imp.works.length > 0 && (
              <details className="mt-3 text-sm">
                <summary className="cursor-pointer text-muted-foreground">
                  {fill(t("rprofile.system.works"), { shown: imp.works.length, total: imp.worksTotal ?? imp.works.length })}
                </summary>
                <ul className="mt-2 list-disc space-y-1 pl-5">
                  {imp.works.map((w, i) => (
                    <li key={i}>
                      {w.title}
                      <span className="text-muted-foreground">
                        {" — "}
                        {[t(`rprofile.system.work.${w.kind}`), w.venue, w.year].filter(Boolean).join(", ")}
                      </span>
                    </li>
                  ))}
                </ul>
              </details>
            )}
            <p className="mt-3 text-xs text-muted-foreground">
              {sourceKey ? t(sourceKey) : ""}
              {syncedAt ? ` · ${fill(t("rprofile.system.syncedAt"), { date: syncedAt })}` : ""}
            </p>
          </>
        )}
      </CardContent>
    </Card>
  )
}

function FieldInput({
  field,
  value,
  onChange,
  pick,
}: {
  field: CatalogField
  value: string | string[] | undefined
  onChange: (v: string | string[]) => void
  pick: (vi: string, en: string) => string
}) {
  const { t } = useLanguage()
  const id = `rp-${field.id}`
  if (field.type === "single") {
    const cur = typeof value === "string" ? value : ""
    return (
      <div>
        <RadioGroup value={cur} onValueChange={(v) => onChange(v)} className="gap-2">
          {field.options?.map((o) => (
            <div key={o.value} className="flex items-center gap-2">
              <RadioGroupItem value={o.value} id={`${id}-${o.value}`} />
              <Label htmlFor={`${id}-${o.value}`} className="cursor-pointer font-normal">
                {pick(o.labelVi, o.labelEn)}
              </Label>
            </div>
          ))}
        </RadioGroup>
        {cur && (
          <button type="button" onClick={() => onChange("")} className="mt-1 text-xs text-muted-foreground underline underline-offset-2">
            {t("rprofile.form.clear")}
          </button>
        )}
      </div>
    )
  }
  if (field.type === "multi") {
    const cur = Array.isArray(value) ? value : []
    return (
      <div className="grid gap-2 sm:grid-cols-2">
        {field.options?.map((o) => (
          <div key={o.value} className="flex items-center gap-2">
            <Checkbox
              id={`${id}-${o.value}`}
              checked={cur.includes(o.value)}
              onCheckedChange={(c) => {
                const next = c === true ? [...cur, o.value] : cur.filter((x) => x !== o.value)
                // giữ thứ tự theo danh mục để so sánh với bản đã lưu không bị lệch
                onChange((field.options ?? []).map((x) => x.value).filter((x) => next.includes(x)))
              }}
            />
            <Label htmlFor={`${id}-${o.value}`} className="cursor-pointer font-normal">
              {pick(o.labelVi, o.labelEn)}
            </Label>
          </div>
        ))}
      </div>
    )
  }
  if (field.type === "number") {
    return (
      <Input
        id={id}
        type="number"
        inputMode="decimal"
        min={field.min}
        max={field.max}
        placeholder={t("rprofile.form.numberHint")}
        className="max-w-[10rem]"
        value={typeof value === "string" ? value : ""}
        onChange={(e) => onChange(e.target.value)}
      />
    )
  }
  const max = field.maxLength ?? 500
  const text = typeof value === "string" ? value : ""
  return (
    <div>
      <Textarea id={id} rows={2} maxLength={max} value={text} onChange={(e) => onChange(e.target.value)} />
      <p className="mt-1 text-xs text-muted-foreground">{fill(t("rprofile.form.charsLeft"), { n: max - text.length })}</p>
    </div>
  )
}

/** Lưu phần tự khai đang sửa dở; trả về thông báo lỗi, hoặc null khi lưu được (hay không có gì để lưu). */
export type ResearchProfileSave = () => Promise<string | null>

type ResearchProfileViewProps = {
  /** Nằm trong trang Hồ sơ: ẩn tiêu đề và nút lưu riêng, trang cha lưu qua saveRef. */
  embedded?: boolean
  saveRef?: MutableRefObject<ResearchProfileSave | null>
  /** Gọi một lần khi dữ liệu đã tải xong (thành công hay lỗi). */
  onReady?: () => void
}

export function ResearchProfileView({ embedded = false, saveRef, onReady }: ResearchProfileViewProps = {}) {
  const { t, locale } = useLanguage()
  const pick = useCallback((vi: string, en: string) => (locale === "vi" ? vi : en), [locale])
  const [catalog, setCatalog] = useState<Catalog | null>(null)
  const [profile, setProfile] = useState<MyResearchProfile | null>(null)
  const [draft, setDraft] = useState<Draft>({})
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [saved, setSaved] = useState(false)

  const load = useCallback(async () => {
    setLoading(true)
    setError(null)
    try {
      const [c, p] = await Promise.all([getCatalog(), getMyResearchProfile()])
      setCatalog(c)
      setProfile(p)
      setDraft(toDraft(p.declared))
    } catch (e) {
      setError((e as Error)?.message || t("rprofile.loadError"))
    } finally {
      setLoading(false)
    }
  }, [t])

  useEffect(() => {
    void load()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  const fields = useMemo(() => {
    if (!catalog || !profile) return []
    const role = profile.role === "lecturer" ? "lecturer" : "student"
    return catalog.fields.filter((f) => !f.appliesTo || f.appliesTo === role)
  }, [catalog, profile])

  const baseline = useMemo(() => toDraft(profile?.declared ?? {}), [profile])
  const dirtyIds = useMemo(() => fields.filter((f) => !sameValue(draft[f.id], baseline[f.id])).map((f) => f.id), [fields, draft, baseline])

  const setField = (id: string, v: string | string[]) => {
    setSaved(false)
    setDraft((d) => ({ ...d, [id]: v }))
  }

  useEffect(() => {
    if (!loading) onReady?.()
  }, [loading, onReady])

  const onSave = async (): Promise<string | null> => {
    if (!profile || dirtyIds.length === 0) return null
    setSaving(true)
    setError(null)
    try {
      const patch: Record<string, DeclaredValue | null> = {}
      for (const id of dirtyIds) {
        const v = draft[id]
        const empty = v === undefined || v === "" || (Array.isArray(v) && v.length === 0)
        patch[id] = empty ? null : Array.isArray(v) ? v : fields.find((f) => f.id === id)?.type === "number" ? Number(v) : v
      }
      const next = await saveMyDeclared(patch)
      setProfile(next)
      setDraft(toDraft(next.declared))
      setSaved(true)
      return null
    } catch (e) {
      const message = (e as Error)?.message || t("rprofile.saveError")
      setError(message)
      return message
    } finally {
      setSaving(false)
    }
  }
  if (saveRef) saveRef.current = onSave

  if (loading) {
    return (
      <div className="flex items-center justify-center gap-2 py-16 text-muted-foreground">
        <Loader2 className="h-4 w-4 animate-spin" aria-hidden />
        {t("rprofile.loading")}
      </div>
    )
  }
  if (!catalog || !profile) {
    return (
      <div className="rounded-md border border-red-200 bg-red-50 p-4 text-red-800 dark:border-red-900 dark:bg-red-950/30 dark:text-red-200">
        <p className="mb-2">{error || t("rprofile.loadError")}</p>
        <Button variant="outline" size="sm" onClick={() => void load()}>
          {t("rprofile.retry")}
        </Button>
      </div>
    )
  }

  const c = profile.completeness
  return (
    <div className="space-y-6">
      <div>
        {!embedded && <h1 className="text-2xl font-semibold">{t("rprofile.title")}</h1>}
        <p className={`${embedded ? "" : "mt-1 "}text-sm text-muted-foreground`}>{t("rprofile.subtitle")}</p>
      </div>

      <Card>
        <CardContent className="pt-6">
          <div className="flex items-baseline justify-between">
            <span className="text-sm font-medium">{t("rprofile.completeness")}</span>
            <span className="text-sm tabular-nums">{c.percent}%</span>
          </div>
          <div className="mt-2 h-2 w-full overflow-hidden rounded-full bg-muted" role="progressbar" aria-valuenow={c.percent} aria-valuemin={0} aria-valuemax={100}>
            <div className="h-full rounded-full bg-primary transition-all" style={{ width: `${c.percent}%` }} />
          </div>
          <p className="mt-2 text-xs text-muted-foreground">
            {fill(t("rprofile.completenessDetail"), { filled: c.filled, total: c.total })}
            {c.missingRequired.length > 0 ? ` · ${fill(t("rprofile.requiredLeft"), { n: c.missingRequired.length })}` : ""}
            {c.percent === 100 ? ` · ${t("rprofile.complete")}` : ""}
          </p>
        </CardContent>
      </Card>

      <ImportedCard profile={profile} />

      {(profile.autoFields?.length ?? 0) > 0 && (
        <div className="rounded-md border border-sky-200 bg-sky-50 p-3 text-sm text-sky-900 dark:border-sky-900 dark:bg-sky-950/30 dark:text-sky-100" role="status">
          {fill(t("rprofile.auto.notice"), { n: profile.autoFields!.length })}
        </div>
      )}

      <Card>
        <CardHeader>
          <CardTitle className="text-base">{t("rprofile.form.title")}</CardTitle>
        </CardHeader>
        <CardContent className="space-y-8">
          {catalog.sections.map((s) => {
            const list = fields.filter((f) => f.section === s.id)
            if (list.length === 0) return null
            return (
              <section key={s.id} className="space-y-5">
                <h2 className="border-b pb-1 text-sm font-semibold uppercase tracking-wide text-muted-foreground">{pick(s.labelVi, s.labelEn)}</h2>
                {list.map((f) => {
                  // Đã sửa (chưa lưu) thì không còn là giá trị hệ thống điền.
                  const auto = !!profile.autoFields?.includes(f.id) && !dirtyIds.includes(f.id)
                  const basis = profile.autoBasis?.[f.id]
                  return (
                    <div key={f.id} className="space-y-2">
                      <div className="flex flex-wrap items-center gap-2">
                        <Label htmlFor={`rp-${f.id}`} className="text-sm font-medium">
                          {pick(f.labelVi, f.labelEn)}
                        </Label>
                        {f.required && <Badge variant="outline">{t("rprofile.form.required")}</Badge>}
                        {auto && <Badge variant="secondary">{t("rprofile.auto.badge")}</Badge>}
                      </div>
                      {auto && basis && <p className="text-xs text-sky-800 dark:text-sky-300">{pick(basis.vi, basis.en)}</p>}
                      {(f.helpVi || f.helpEn) && <p className="text-xs text-muted-foreground">{pick(f.helpVi ?? "", f.helpEn ?? "")}</p>}
                      <FieldInput field={f} value={draft[f.id]} onChange={(v) => setField(f.id, v)} pick={pick} />
                    </div>
                  )
                })}
              </section>
            )
          })}
        </CardContent>
      </Card>

      {error && (
        <div className="rounded-md border border-red-200 bg-red-50 p-3 text-sm text-red-800 dark:border-red-900 dark:bg-red-950/30 dark:text-red-200" role="alert">
          {error}
        </div>
      )}

      <div className={embedded ? "hidden" : "flex flex-wrap items-center gap-3"}>
        <Button onClick={() => void onSave()} disabled={saving || dirtyIds.length === 0}>
          {saving ? t("rprofile.saving") : t("rprofile.save")}
        </Button>
        {dirtyIds.length > 0 && !saving && <span className="text-xs text-amber-700 dark:text-amber-400">{t("rprofile.unsaved")}</span>}
        {saved && dirtyIds.length === 0 && (
          <span className="flex items-center gap-1 text-sm text-emerald-700 dark:text-emerald-400">
            <CheckCircle2 className="h-4 w-4" aria-hidden />
            {t("rprofile.saved")}
          </span>
        )}
      </div>

      <p className="text-xs text-muted-foreground">
        {t("rprofile.privacyNote")}{" "}
        <Link href="/privacy-data" className="underline underline-offset-2">
          {t("rprofile.privacyLink")}
        </Link>
      </p>
    </div>
  )
}
