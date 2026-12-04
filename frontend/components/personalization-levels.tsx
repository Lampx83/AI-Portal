"use client"

import { useCallback, useEffect, useState } from "react"
import Link from "next/link"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { Switch } from "@/components/ui/switch"
import { useToast } from "@/hooks/use-toast"
import { useLanguage } from "@/contexts/language-context"
import { getLevels, setLevel, type LevelId, type PersonalLevel } from "@/lib/api/privacy"

const EDIT_LINKS: Record<LevelId, { href: string; key: string }[]> = {
  identity: [{ href: "/research-profile", key: "pdata.levels.editProfile" }],
  profile: [
    { href: "/research-profile", key: "pdata.levels.editProfile" },
    { href: "/interests", key: "pdata.levels.editInterests" },
  ],
  behaviour: [
    { href: "/interests", key: "pdata.levels.editInterests" },
    { href: "/saved-papers", key: "pdata.levels.editSaved" },
  ],
  project: [],
}

/** Bốn mức dữ liệu cá nhân: xem hệ thống đang có gì ở mỗi mức và bật/tắt dùng mức đó. */
export function PersonalizationLevels({ refreshKey, onChanged }: { refreshKey?: string; onChanged?: () => void }) {
  const { t, locale } = useLanguage()
  const { toast } = useToast()
  const [levels, setLevels] = useState<PersonalLevel[] | null>(null)
  const [busy, setBusy] = useState<LevelId | null>(null)

  const fail = useCallback(
    (e: unknown) => toast({ title: t("pdata.common.error"), description: (e as Error)?.message || String(e), variant: "destructive" }),
    [t, toast]
  )

  const load = useCallback(async () => {
    try {
      setLevels((await getLevels()).levels)
    } catch (e) {
      fail(e)
    }
  }, [fail])

  useEffect(() => {
    void load()
  }, [load, refreshKey])

  const vi = String(locale) === "vi"

  return (
    <section id="levels" className="space-y-3">
      <div>
        <h2 className="text-lg font-semibold">{t("pdata.levels.title")}</h2>
        <p className="text-sm text-muted-foreground">{t("pdata.levels.intro")}</p>
      </div>
      {!levels && <p className="text-sm text-muted-foreground">{t("pdata.loading")}</p>}
      {levels?.map((level, index) => (
        <Card key={level.id}>
          <CardHeader className="flex flex-row items-start justify-between gap-4 space-y-0 pb-3">
            <div className="space-y-1">
              <CardTitle className="text-base" id={`level-${level.id}`}>
                {t("pdata.levels.level").split("{n}").join(String(index + 1))} · {t(`pdata.levels.${level.id}.title`)}
              </CardTitle>
              <CardDescription>{t(`pdata.levels.${level.id}.help`)}</CardDescription>
            </div>
            <Switch
              aria-labelledby={`level-${level.id}`}
              checked={level.enabled}
              disabled={busy === level.id}
              onCheckedChange={async (v) => {
                setBusy(level.id)
                try {
                  await setLevel(level.id, v)
                  await load()
                  onChanged?.()
                } catch (e) {
                  fail(e)
                } finally {
                  setBusy(null)
                }
              }}
            />
          </CardHeader>
          <CardContent className="space-y-3">
            {!level.enabled && <p className="text-sm text-amber-700 dark:text-amber-400">{t("pdata.levels.off")}</p>}
            {level.items.length ? (
              <dl className="grid gap-x-6 gap-y-1 text-sm sm:grid-cols-2">
                {level.items.map((it) => (
                  <div key={it.key} className="flex min-w-0 gap-2">
                    <dt className="shrink-0 max-w-[55%] truncate text-muted-foreground" title={vi ? it.labelVi : it.labelEn}>
                      {vi ? it.labelVi : it.labelEn}:
                    </dt>
                    <dd className="min-w-0 break-words">{vi ? it.value : (it.valueEn ?? it.value)}</dd>
                  </div>
                ))}
              </dl>
            ) : (
              <p className="text-sm text-muted-foreground">{t(`pdata.levels.${level.id}.empty`)}</p>
            )}
            {EDIT_LINKS[level.id].length > 0 && (
              <p className="flex flex-wrap gap-x-4 text-sm">
                {EDIT_LINKS[level.id].map((l) => (
                  <Link key={l.href} href={l.href} className="underline underline-offset-2">
                    {t(l.key)}
                  </Link>
                ))}
              </p>
            )}
          </CardContent>
        </Card>
      ))}
      <p className="text-xs text-muted-foreground">{t("pdata.levels.minimal")}</p>
    </section>
  )
}
