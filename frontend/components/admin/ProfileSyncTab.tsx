"use client"

import { useCallback, useEffect, useState } from "react"
import { Loader2, RefreshCw } from "lucide-react"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { Button } from "@/components/ui/button"
import { Badge } from "@/components/ui/badge"
import { useLanguage } from "@/contexts/language-context"
import { ProfileSyncKeys } from "@/components/admin/ProfileSyncKeys"
import {
  getProfileSyncStatus,
  runProfileSync,
  testHrmConnection,
  type HrmTestEndpoint,
  type HrmTestResult,
  type SyncStats,
  type SyncStatus,
  type SyncSummary,
} from "@/lib/api/research-profile"

const vnTime = (iso: string | null | undefined) =>
  iso ? new Date(iso).toLocaleString("vi-VN", { timeZone: "Asia/Ho_Chi_Minh", hour12: false }) : "—"

const ENDPOINTS: HrmTestEndpoint[] = ["donvi", "vienchuc", "trinhdo", "nckh"]

const STAT_KEYS: (keyof SyncStats)[] = ["staff", "withEmail", "ambiguousEmails", "matched", "upserted", "usersUpdated", "trinhDoMatched", "nckhMatched", "nckhNameMismatch"]

function fill(template: string, vars: Record<string, string | number>): string {
  return Object.entries(vars).reduce((s, [k, v]) => s.split(`{${k}}`).join(String(v)), template)
}

function StatsTable({ stats }: { stats: Partial<SyncStats> }) {
  const { t } = useLanguage()
  return (
    <>
      <dl className="grid grid-cols-1 gap-x-6 gap-y-1 text-sm sm:grid-cols-2">
        {STAT_KEYS.filter((k) => stats[k] !== undefined).map((k) => (
          <div key={k} className="flex justify-between gap-2 border-b py-1">
            <dt className="text-muted-foreground">{t(`rprofile.admin.stat.${k}`)}</dt>
            <dd className="font-medium tabular-nums">{String(stats[k])}</dd>
          </div>
        ))}
        {stats.durationMs !== undefined && (
          <div className="flex justify-between gap-2 border-b py-1">
            <dt className="text-muted-foreground">{t("rprofile.admin.stat.duration")}</dt>
            <dd className="font-medium tabular-nums">{stats.durationMs}</dd>
          </div>
        )}
      </dl>
      {stats.nckhFetched === false && <p className="mt-2 text-xs text-amber-700 dark:text-amber-400">{t("rprofile.admin.nckhMissing")}</p>}
    </>
  )
}

export function ProfileSyncTab() {
  const { t } = useLanguage()
  const [status, setStatus] = useState<SyncStatus | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [endpoint, setEndpoint] = useState<HrmTestEndpoint>("donvi")
  const [testing, setTesting] = useState(false)
  const [testRes, setTestRes] = useState<HrmTestResult | null>(null)
  const [running, setRunning] = useState(false)
  const [runRes, setRunRes] = useState<SyncSummary | null>(null)
  const [bg, setBg] = useState(false)

  const load = useCallback(async () => {
    setError(null)
    try {
      setStatus(await getProfileSyncStatus())
    } catch (e) {
      setError((e as Error)?.message || t("rprofile.admin.loadError"))
    }
  }, [t])

  useEffect(() => {
    void load()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  const onTest = async () => {
    setTesting(true)
    setTestRes(null)
    try {
      setTestRes(await testHrmConnection(endpoint))
    } catch (e) {
      setTestRes({ configured: true, ok: false, message: (e as Error)?.message })
    } finally {
      setTesting(false)
    }
  }

  const onRun = async () => {
    setRunning(true)
    setRunRes(null)
    setBg(false)
    setError(null)
    try {
      const r = await runProfileSync()
      if ("running" in r) setBg(true)
      else setRunRes(r)
      await load()
    } catch (e) {
      setError((e as Error)?.message || t("rprofile.admin.loadError"))
    } finally {
      setRunning(false)
    }
  }

  const last = status?.lastRun
  return (
    <div className="space-y-4">
      <Card>
        <CardHeader>
          <div className="flex items-center justify-between gap-2">
            <CardTitle className="text-base">{t("rprofile.admin.title")}</CardTitle>
            <Button variant="ghost" size="sm" onClick={() => void load()} aria-label={t("rprofile.admin.refresh")}>
              <RefreshCw className="mr-1 h-4 w-4" aria-hidden />
              {t("rprofile.admin.refresh")}
            </Button>
          </div>
          <CardDescription>{t("rprofile.admin.desc")}</CardDescription>
        </CardHeader>
        <CardContent className="space-y-3 text-sm">
          {error && <p className="text-red-600">{error}</p>}
          {status && (
            <>
              <div className="flex flex-wrap items-center gap-2">
                <Badge variant={status.configured ? "default" : "secondary"}>{status.configured ? t("rprofile.admin.configured") : t("rprofile.admin.notConfigured")}</Badge>
                <span className="text-muted-foreground">
                  {t("rprofile.admin.auto")}: {status.enabled ? t("rprofile.admin.on") : t("rprofile.admin.off")}
                </span>
                {status.running && <Badge variant="outline">{t("rprofile.admin.status.running")}</Badge>}
              </div>
              {!status.configured && <p className="text-muted-foreground">{t("rprofile.admin.configHint")}</p>}
              <div className="flex flex-wrap gap-x-6 gap-y-1 text-muted-foreground">
                <span>
                  {t("rprofile.admin.profilesImported")}: <b className="text-foreground">{status.profilesImported}</b>
                </span>
                <span>
                  {t("rprofile.admin.studentApi")}: {t(`rprofile.admin.studentApi.${status.studentApi}`)}
                </span>
              </div>
            </>
          )}
        </CardContent>
      </Card>

      <ProfileSyncKeys onSaved={() => void load()} />

      <Card>
        <CardHeader>
          <CardTitle className="text-base">{t("rprofile.admin.test")}</CardTitle>
        </CardHeader>
        <CardContent className="space-y-3 text-sm">
          <div className="flex flex-wrap items-center gap-2">
            <label htmlFor="hrm-ep" className="text-muted-foreground">
              {t("rprofile.admin.testEndpoint")}
            </label>
            <select id="hrm-ep" value={endpoint} onChange={(e) => setEndpoint(e.target.value as HrmTestEndpoint)} className="h-9 rounded-md border bg-background px-2">
              {ENDPOINTS.map((e) => (
                <option key={e} value={e}>
                  {t(`rprofile.admin.ep.${e}`)}
                </option>
              ))}
            </select>
            <Button size="sm" onClick={() => void onTest()} disabled={testing || (status !== null && !status.configured)}>
              {testing ? t("rprofile.admin.testing") : t("rprofile.admin.test")}
            </Button>
          </div>
          {testRes && (
            <p className={testRes.ok ? "text-emerald-700 dark:text-emerald-400" : "text-red-600"}>
              {testRes.ok
                ? fill(t("rprofile.admin.testOk"), { status: testRes.status ?? 200, ms: testRes.latencyMs ?? 0, count: testRes.count ?? 0 })
                : fill(t("rprofile.admin.testFail"), { message: testRes.message || testRes.code || "" })}
            </p>
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle className="text-base">{t("rprofile.admin.lastRun")}</CardTitle>
        </CardHeader>
        <CardContent className="space-y-3 text-sm">
          <Button onClick={() => void onRun()} disabled={running || (status !== null && !status.configured)}>
            {running ? (
              <>
                <Loader2 className="mr-2 h-4 w-4 animate-spin" aria-hidden />
                {t("rprofile.admin.running")}
              </>
            ) : (
              t("rprofile.admin.run")
            )}
          </Button>
          {bg && <p className="text-amber-700 dark:text-amber-400">{t("rprofile.admin.runningBg")}</p>}
          {runRes && runRes.status !== "ok" && (
            <p className="text-red-600">
              {t(`rprofile.admin.status.${runRes.status}`)}
              {runRes.error ? `: ${runRes.error.message}` : ""}
            </p>
          )}
          {!last && !runRes && <p className="text-muted-foreground">{t("rprofile.admin.never")}</p>}
          {last && (
            <div className="space-y-2">
              <p className="text-muted-foreground">
                {vnTime(last.startedAt)} · {t(`rprofile.admin.status.${last.status}`)}
                {last.error ? ` (${last.error})` : ""}
              </p>
              {last.stats && Object.keys(last.stats).length > 0 && <StatsTable stats={last.stats} />}
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  )
}
