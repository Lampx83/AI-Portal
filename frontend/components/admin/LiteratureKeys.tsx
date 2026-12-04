"use client"

import { useState } from "react"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { useLanguage } from "@/contexts/language-context"
import { patchAdminConfig } from "@/lib/api/admin"
import type { AdminSourceInfo, LitSourceId } from "@/lib/api/literature"

/**
 * Ô nhập khoá API / địa chỉ tra cứu của từng nguồn. Chỉ ghi, không đọc lại: giá trị đã lưu không bao giờ hiện ra,
 * ô để trống thì không đổi gì.
 */
export function LiteratureKeys({ sources, onSaved }: { sources: AdminSourceInfo[]; onSaved: (source: LitSourceId) => void }) {
  const { t } = useLanguage()
  const [values, setValues] = useState<Record<string, string>>({})
  const [saving, setSaving] = useState<string | null>(null)
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null)

  const save = async (source: LitSourceId, key: string) => {
    const value = (values[key] ?? "").trim()
    if (!value) return
    setSaving(key)
    setMessage(null)
    try {
      await patchAdminConfig({ [key]: value })
      setValues((v) => ({ ...v, [key]: "" }))
      setMessage({ ok: true, text: t("lit.admin.keySaved").replace("{key}", key) })
      onSaved(source)
    } catch {
      setMessage({ ok: false, text: t("lit.admin.keySaveFailed").replace("{key}", key) })
    } finally {
      setSaving(null)
    }
  }

  return (
    <div className="space-y-3" data-testid="literature-keys">
      <div>
        <h3 className="text-sm font-semibold">{t("lit.admin.keysTitle")}</h3>
        <p className="text-xs text-muted-foreground">{t("lit.admin.keysHelp")}</p>
      </div>
      {sources.flatMap((s) =>
        s.settingKeys.map((key) => (
          <form
            key={key}
            className="grid items-center gap-2 sm:grid-cols-[18rem_1fr_auto]"
            onSubmit={(e) => {
              e.preventDefault()
              void save(s.id, key)
            }}
          >
            <Label htmlFor={`lit-key-${key}`}>
              {s.label} <code className="text-xs text-muted-foreground">{key}</code>
              {s.turnedOff && <span className="block text-xs font-normal text-amber-700 dark:text-amber-400">{t("lit.admin.turnedOff")}</span>}
            </Label>
            <Input
              id={`lit-key-${key}`}
              type={key.endsWith("_KEY") ? "password" : "text"}
              autoComplete="new-password"
              value={values[key] ?? ""}
              onChange={(e) => setValues((v) => ({ ...v, [key]: e.target.value }))}
              placeholder={s.configured ? t("lit.admin.keyReplace") : t("lit.admin.keyPaste")}
            />
            <Button type="submit" size="sm" disabled={saving !== null || !(values[key] ?? "").trim()}>
              {saving === key ? t("lit.admin.keySaving") : t("lit.admin.keySave")}
            </Button>
          </form>
        ))
      )}
      {message && (
        <p role="status" className={`text-sm ${message.ok ? "text-emerald-700 dark:text-emerald-400" : "text-destructive"}`}>
          {message.text}
        </p>
      )}
    </div>
  )
}
