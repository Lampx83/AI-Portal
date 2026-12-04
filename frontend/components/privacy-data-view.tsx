"use client"

import { useCallback, useEffect, useState } from "react"
import Link from "next/link"
import { Download, Loader2, RotateCcw } from "lucide-react"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { Switch } from "@/components/ui/switch"
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog"
import { useToast } from "@/hooks/use-toast"
import { useLanguage } from "@/contexts/language-context"
import { downloadMyData, getPrivacy, resetBehavior, setPrivacy, type PrivacyState } from "@/lib/api/privacy"
import { PersonalizationLevels } from "@/components/personalization-levels"

const DATE_LOCALE: Record<string, string> = { vi: "vi-VN", en: "en-US", zh: "zh-CN", hi: "hi-IN", es: "es-ES" }

/** «Quyền riêng tư và dữ liệu»: thông báo minh bạch + bật/tắt theo dõi, xuất, đặt lại. */
export function PrivacyDataView() {
  const { t, locale } = useLanguage()
  const { toast } = useToast()
  const [state, setState] = useState<PrivacyState | null>(null)
  const [busy, setBusy] = useState<"toggle" | "export" | "reset" | "ack" | null>(null)
  const [confirmReset, setConfirmReset] = useState(false)

  const fail = useCallback(
    (e: unknown) => toast({ title: t("pdata.common.error"), description: (e as Error)?.message || String(e), variant: "destructive" }),
    [t, toast]
  )

  const load = useCallback(async () => {
    try {
      setState(await getPrivacy())
    } catch (e) {
      fail(e)
    }
  }, [fail])

  useEffect(() => {
    void load()
  }, [load])

  const fmt = (iso: string | null) => (iso ? new Date(iso).toLocaleString(DATE_LOCALE[String(locale)] ?? "en-US") : "")

  const list = (key: string, n: number) => (
    <ul className="list-disc space-y-1 pl-5 text-sm">
      {Array.from({ length: n }, (_, i) => (
        <li key={i}>{t(`${key}.${i + 1}`)}</li>
      ))}
    </ul>
  )

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold">{t("pdata.privacy.title")}</h1>
        <p className="mt-1 text-sm text-muted-foreground">{t("pdata.privacy.intro")}</p>
      </div>

      <PersonalizationLevels refreshKey={`${state?.behaviorTracking}:${state?.eventCount}`} onChanged={() => void load()} />

      <Card>
        <CardHeader>
          <CardTitle className="text-base">{t("pdata.privacy.controlsTitle")}</CardTitle>
          <CardDescription>{t("pdata.privacy.controlsHelp")}</CardDescription>
        </CardHeader>
        <CardContent className="space-y-5">
          <div className="flex items-start justify-between gap-4">
            <div>
              <div className="font-medium" id="tracking-label">{t("pdata.privacy.trackingLabel")}</div>
              <p className="text-sm text-muted-foreground">
                {state?.behaviorTracking === false ? t("pdata.privacy.trackingOff") : t("pdata.privacy.trackingOn")}
              </p>
            </div>
            <Switch
              aria-labelledby="tracking-label"
              checked={state?.behaviorTracking ?? true}
              disabled={!state || busy === "toggle"}
              onCheckedChange={async (v) => {
                setBusy("toggle")
                try {
                  await setPrivacy({ behaviorTracking: v })
                  await load()
                } catch (e) {
                  fail(e)
                } finally {
                  setBusy(null)
                }
              }}
            />
          </div>

          <div className="text-sm text-muted-foreground">
            {state ? t("pdata.privacy.eventCount").split("{n}").join(String(state.eventCount)) : ""}
            {state?.consentAckAt ? ` · ${t("pdata.privacy.ackedAt").split("{date}").join(fmt(state.consentAckAt))}` : ""}
          </div>

          <div className="flex flex-wrap gap-2">
            <Button
              variant="outline"
              disabled={busy === "export"}
              onClick={async () => {
                setBusy("export")
                try {
                  await downloadMyData()
                } catch (e) {
                  fail(e)
                } finally {
                  setBusy(null)
                }
              }}
            >
              {busy === "export" ? <Loader2 className="mr-1 h-4 w-4 animate-spin" /> : <Download className="mr-1 h-4 w-4" />}
              {t("pdata.privacy.export")}
            </Button>
            <Button variant="outline" disabled={busy === "reset"} onClick={() => setConfirmReset(true)}>
              <RotateCcw className="mr-1 h-4 w-4" />
              {t("pdata.privacy.reset")}
            </Button>
            {!state?.consentAckAt && (
              <Button
                variant="secondary"
                disabled={busy === "ack"}
                onClick={async () => {
                  setBusy("ack")
                  try {
                    await setPrivacy({ acknowledge: true })
                    await load()
                  } catch (e) {
                    fail(e)
                  } finally {
                    setBusy(null)
                  }
                }}
              >
                {t("pdata.privacy.acknowledge")}
              </Button>
            )}
          </div>
          <p className="text-xs text-muted-foreground">
            <Link href="/interests" className="underline">
              {t("pdata.privacy.seeInterests")}
            </Link>{" "}
            ·{" "}
            <Link href="/saved-papers" className="underline">
              {t("pdata.privacy.seeSaved")}
            </Link>
          </p>
        </CardContent>
      </Card>

      <section className="space-y-2">
        <h2 className="text-lg font-semibold">{t("pdata.privacy.collectTitle")}</h2>
        {list("pdata.privacy.collect", 5)}
      </section>
      <section className="space-y-2">
        <h2 className="text-lg font-semibold">{t("pdata.privacy.purposeTitle")}</h2>
        {list("pdata.privacy.purpose", 3)}
      </section>
      <section className="space-y-2">
        <h2 className="text-lg font-semibold">{t("pdata.privacy.rightsTitle")}</h2>
        {list("pdata.privacy.rights", 4)}
      </section>
      <p className="rounded-lg border p-3 text-xs text-muted-foreground">{t("pdata.privacy.legal")}</p>

      <AlertDialog open={confirmReset} onOpenChange={setConfirmReset}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{t("pdata.privacy.resetConfirmTitle")}</AlertDialogTitle>
            <AlertDialogDescription>{t("pdata.privacy.resetConfirmBody")}</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>{t("pdata.common.cancel")}</AlertDialogCancel>
            <AlertDialogAction
              onClick={async () => {
                setBusy("reset")
                try {
                  const r = await resetBehavior()
                  toast({
                    title: t("pdata.privacy.resetDone"),
                    description: t("pdata.privacy.resetDoneDesc").split("{events}").join(String(r.eventsReset)).split("{interests}").join(String(r.interestsReset)),
                  })
                  await load()
                } catch (e) {
                  fail(e)
                } finally {
                  setBusy(null)
                }
              }}
            >
              {t("pdata.privacy.resetConfirm")}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  )
}
