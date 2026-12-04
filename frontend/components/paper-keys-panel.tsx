"use client"

import { useCallback, useEffect, useState } from "react"
import { LiteratureKeys } from "@/components/admin/LiteratureKeys"
import { useLanguage } from "@/contexts/language-context"
import { getLiteratureStatus, testLiteratureSource, type AdminSourceInfo, type LitSourceId } from "@/lib/api/literature"

/** Ô dán khoá ngay trong công cụ tra cứu bài báo, chỉ hiện cho quản trị viên (máy chủ vẫn tự kiểm tra quyền). */
export function PaperKeysPanel({ onChanged }: { onChanged: () => void }) {
  const { t } = useLanguage()
  const [sources, setSources] = useState<AdminSourceInfo[] | null>(null)
  const [failed, setFailed] = useState(false)
  const [tested, setTested] = useState<{ ok: boolean; text: string } | null>(null)

  const load = useCallback(async () => {
    try {
      setSources((await getLiteratureStatus()).sources)
      setFailed(false)
    } catch {
      setFailed(true)
    }
  }, [])

  useEffect(() => {
    void load()
  }, [load])

  // Lưu xong: gọi thử ngay để biết khoá dùng được không, rồi mở khoá tab tương ứng.
  const saved = async (id: LitSourceId) => {
    const label = sources?.find((s) => s.id === id)?.label ?? id
    setTested(null)
    try {
      const r = await testLiteratureSource(id)
      const text = r.ok ? t("lit.admin.testOk").replace("{n}", String(r.count)).replace("{ms}", String(r.ms)) : t("lit.admin.testFail").replace("{err}", r.error ?? "")
      setTested({ ok: r.ok, text: `${label} — ${text}` })
    } catch (e) {
      setTested({ ok: false, text: `${label} — ${t("lit.admin.testFail").replace("{err}", (e as Error).message)}` })
    }
    await load()
    onChanged()
  }

  return (
    <div data-testid="paper-keys-panel" className="max-h-[60%] shrink-0 space-y-3 overflow-y-auto border-b bg-muted/30 px-4 py-3">
      <p className="text-xs text-muted-foreground">{t("lit.tab.keysAdminOnly")}</p>
      {failed && (
        <p role="alert" className="text-sm text-destructive">
          {t("lit.admin.loadFailed")}
        </p>
      )}
      {sources && <LiteratureKeys sources={sources.filter((s) => s.settingKeys.length > 0)} onSaved={(id) => void saved(id)} />}
      {tested && (
        <p role="status" className={`text-sm ${tested.ok ? "text-emerald-700 dark:text-emerald-400" : "text-destructive"}`}>
          {tested.text}
        </p>
      )}
    </div>
  )
}
