"use client"

import { useState, type FormEvent } from "react"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { useLanguage } from "@/contexts/language-context"
import { patchAdminConfig } from "@/lib/api/admin"

const GROUPS = [
  { id: "hrm", keys: ["HRM_API_BASE_URL", "HRM_API_KEY"] },
  { id: "student", keys: ["STUDENT_API_BASE_URL", "STUDENT_API_KEY", "STUDENT_API_AUTH_HEADER", "STUDENT_EMAIL_DOMAIN"] },
]

/** Kết nối tới API nhân sự và API sinh viên. Chỉ ghi: giá trị đã lưu không hiện lại, ô để trống thì giữ nguyên. */
export function ProfileSyncKeys({ onSaved }: { onSaved: () => void }) {
  const { t } = useLanguage()
  const [values, setValues] = useState<Record<string, string>>({})
  const [saving, setSaving] = useState(false)
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null)
  const filled = Object.fromEntries(Object.entries(values).filter(([, v]) => v.trim()))
  const count = Object.keys(filled).length

  const save = async (e: FormEvent) => {
    e.preventDefault()
    if (!count) return
    setSaving(true)
    setMessage(null)
    try {
      await patchAdminConfig(filled)
      setValues({})
      setMessage({ ok: true, text: t("rprofile.admin.keys.saved").replace("{n}", String(count)) })
      onSaved()
    } catch {
      setMessage({ ok: false, text: t("rprofile.admin.keys.saveFailed") })
    } finally {
      setSaving(false)
    }
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-base">{t("rprofile.admin.keys.title")}</CardTitle>
        <CardDescription>{t("rprofile.admin.keys.help")}</CardDescription>
      </CardHeader>
      <CardContent>
        <form onSubmit={save} className="space-y-4 text-sm">
          {GROUPS.map((group) => (
            <fieldset key={group.id} className="space-y-2">
              <legend className="mb-2 font-semibold">{t(`rprofile.admin.keys.group.${group.id}`)}</legend>
              {group.keys.map((key) => {
                const secret = key.endsWith("_KEY")
                return (
                  <div key={key} className="grid items-center gap-1 sm:grid-cols-[16rem_1fr] sm:gap-2">
                    <Label htmlFor={`sync-${key}`}>{t(`rprofile.admin.keys.${key}`)}</Label>
                    <Input
                      id={`sync-${key}`}
                      name={key}
                      type={secret ? "password" : "text"}
                      autoComplete={secret ? "new-password" : "off"}
                      spellCheck={false}
                      value={values[key] ?? ""}
                      onChange={(e) => setValues((v) => ({ ...v, [key]: e.target.value }))}
                    />
                  </div>
                )
              })}
            </fieldset>
          ))}
          <div className="flex flex-wrap items-center gap-3">
            <Button type="submit" size="sm" disabled={saving || !count}>
              {t("rprofile.admin.keys.save")}
            </Button>
            {message && (
              <p role="status" className={message.ok ? "text-emerald-700 dark:text-emerald-400" : "text-red-600"}>
                {message.text}
              </p>
            )}
          </div>
        </form>
      </CardContent>
    </Card>
  )
}
