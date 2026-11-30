"use client"

import { useCallback, useEffect, useState } from "react"
import { Download, Loader2, RefreshCw, Save } from "lucide-react"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { Input } from "@/components/ui/input"
import { Switch } from "@/components/ui/switch"
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table"
import { useLanguage } from "@/contexts/language-context"
import { downloadResearchCsv, getResearchSummary, saveExperiment, type ResearchSummary } from "@/lib/api/research-data"

const DAY_OPTIONS = [7, 14, 30, 90, 180]

/** Admin → Dữ liệu nghiên cứu: tổng hợp sự kiện, thử nghiệm đối chứng, xuất CSV ẩn danh. */
export function ResearchDataTab() {
  const { t } = useLanguage()
  const [days, setDays] = useState(30)
  const [data, setData] = useState<ResearchSummary | null>(null)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [msg, setMsg] = useState<string | null>(null)
  const [enabled, setEnabled] = useState(false)
  const [ratio, setRatio] = useState("0.5")
  const [saving, setSaving] = useState(false)
  const [includeQueries, setIncludeQueries] = useState(false)
  const [exporting, setExporting] = useState(false)

  const load = useCallback(async () => {
    setLoading(true)
    setError(null)
    try {
      const d = await getResearchSummary(days)
      setData(d)
      setEnabled(d.experiment.enabled)
      setRatio(String(d.experiment.ratio))
    } catch (e) {
      setError((e as Error)?.message || String(e))
    } finally {
      setLoading(false)
    }
  }, [days])

  useEffect(() => {
    void load()
  }, [load])

  const ratioNum = Number(ratio)
  const ratioOk = ratio.trim() !== "" && Number.isFinite(ratioNum) && ratioNum >= 0 && ratioNum <= 1

  const onSave = async () => {
    if (!ratioOk) return
    setSaving(true)
    setMsg(null)
    setError(null)
    try {
      await saveExperiment({ enabled, ratio: ratioNum })
      setMsg(t("pdata.admin.saved"))
      await load()
    } catch (e) {
      setError((e as Error)?.message || String(e))
    } finally {
      setSaving(false)
    }
  }

  const onExport = async () => {
    setExporting(true)
    setError(null)
    try {
      await downloadResearchCsv(days, includeQueries)
    } catch (e) {
      setError((e as Error)?.message || String(e))
    } finally {
      setExporting(false)
    }
  }

  const pct = (v: number | null) => (v === null ? "—" : `${Math.round(v * 1000) / 10}%`)
  const armLabel = (a: string) => (a === "control" ? t("pdata.admin.armControl") : a === "personalized" ? t("pdata.admin.armPersonalized") : t("pdata.admin.armNone"))

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-xl font-semibold">{t("pdata.admin.title")}</h2>
          <p className="text-sm text-muted-foreground">{t("pdata.admin.intro")}</p>
        </div>
        <div className="flex items-center gap-2">
          <select className="h-10 rounded-md border border-input bg-background px-3 text-sm" value={days} aria-label={t("pdata.admin.range")} onChange={(e) => setDays(Number(e.target.value))}>
            {DAY_OPTIONS.map((d) => (
              <option key={d} value={d}>
                {t("pdata.admin.lastDays").split("{n}").join(String(d))}
              </option>
            ))}
          </select>
          <Button variant="outline" onClick={() => void load()} disabled={loading}>
            {loading ? <Loader2 className="mr-1 h-4 w-4 animate-spin" /> : <RefreshCw className="mr-1 h-4 w-4" />}
            {t("pdata.admin.reload")}
          </Button>
        </div>
      </div>

      {error && <div className="rounded-md border border-red-300 bg-red-50 p-3 text-sm text-red-800 dark:border-red-800 dark:bg-red-950 dark:text-red-100">{error}</div>}
      {msg && <div className="rounded-md border border-emerald-300 bg-emerald-50 p-3 text-sm text-emerald-800 dark:border-emerald-800 dark:bg-emerald-950 dark:text-emerald-100">{msg}</div>}

      <Card>
        <CardHeader>
          <CardTitle className="text-base">{t("pdata.admin.expTitle")}</CardTitle>
          <CardDescription>{t("pdata.admin.expHelp")}</CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="flex items-center gap-3">
            <Switch id="exp-enabled" checked={enabled} onCheckedChange={setEnabled} aria-labelledby="exp-enabled-label" />
            <label id="exp-enabled-label" htmlFor="exp-enabled" className="text-sm font-medium">
              {t("pdata.admin.expEnabled")}
            </label>
          </div>
          <div className="flex flex-wrap items-end gap-3">
            <label className="text-sm font-medium">
              {t("pdata.admin.expRatio")}
              <Input className="mt-1 w-32" inputMode="decimal" value={ratio} onChange={(e) => setRatio(e.target.value)} aria-invalid={!ratioOk} />
            </label>
            <Button onClick={() => void onSave()} disabled={saving || !ratioOk}>
              {saving ? <Loader2 className="mr-1 h-4 w-4 animate-spin" /> : <Save className="mr-1 h-4 w-4" />}
              {t("pdata.admin.save")}
            </Button>
          </div>
          {!ratioOk && <p className="text-xs text-red-600">{t("pdata.admin.ratioInvalid")}</p>}
          <p className="text-xs text-muted-foreground">{t("pdata.admin.expNote")}</p>
          {data && data.experiment.assignments.length > 0 && (
            <p className="text-sm">
              {t("pdata.admin.assigned")}:{" "}
              {data.experiment.assignments.map((a) => `${armLabel(a.arm)} ${a.users}`).join(" · ")}
            </p>
          )}
        </CardContent>
      </Card>

      {data && (
        <>
          <div className="grid gap-3 sm:grid-cols-2">
            <Card>
              <CardContent className="p-4">
                <div className="text-2xl font-bold">{data.totals.events}</div>
                <div className="text-sm text-muted-foreground">{t("pdata.admin.totalEvents")}</div>
              </CardContent>
            </Card>
            <Card>
              <CardContent className="p-4">
                <div className="text-2xl font-bold">{data.totals.users}</div>
                <div className="text-sm text-muted-foreground">{t("pdata.admin.totalUsers")}</div>
              </CardContent>
            </Card>
          </div>

          <Card>
            <CardHeader>
              <CardTitle className="text-base">{t("pdata.admin.byArm")}</CardTitle>
              <CardDescription>{t("pdata.admin.byArmHelp")}</CardDescription>
            </CardHeader>
            <CardContent className="overflow-x-auto">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>{t("pdata.admin.arm")}</TableHead>
                    <TableHead className="text-right">{t("pdata.admin.users")}</TableHead>
                    <TableHead className="text-right">{t("pdata.admin.events")}</TableHead>
                    <TableHead className="text-right">{t("pdata.admin.searches")}</TableHead>
                    <TableHead className="text-right">{t("pdata.admin.likes")}</TableHead>
                    <TableHead className="text-right">{t("pdata.admin.dislikes")}</TableHead>
                    <TableHead className="text-right">{t("pdata.admin.likeRate")}</TableHead>
                    <TableHead className="text-right">{t("pdata.admin.saves")}</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {data.byArm.length === 0 && (
                    <TableRow>
                      <TableCell colSpan={8} className="text-muted-foreground">
                        {t("pdata.admin.noData")}
                      </TableCell>
                    </TableRow>
                  )}
                  {data.byArm.map((r) => (
                    <TableRow key={r.arm}>
                      <TableCell>{armLabel(r.arm)}</TableCell>
                      <TableCell className="text-right">{r.users}</TableCell>
                      <TableCell className="text-right">{r.events}</TableCell>
                      <TableCell className="text-right">{r.searches}</TableCell>
                      <TableCell className="text-right">{r.likes}</TableCell>
                      <TableCell className="text-right">{r.dislikes}</TableCell>
                      <TableCell className="text-right">{pct(r.likeRate)}</TableCell>
                      <TableCell className="text-right">{r.saves}</TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </CardContent>
          </Card>

          <div className="grid gap-4 lg:grid-cols-2">
            <Card>
              <CardHeader>
                <CardTitle className="text-base">{t("pdata.admin.byType")}</CardTitle>
              </CardHeader>
              <CardContent className="overflow-x-auto">
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>{t("pdata.admin.type")}</TableHead>
                      <TableHead className="text-right">{t("pdata.admin.events")}</TableHead>
                      <TableHead className="text-right">{t("pdata.admin.users")}</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {data.byType.map((r) => (
                      <TableRow key={r.type}>
                        <TableCell className="font-mono text-xs">{r.type}</TableCell>
                        <TableCell className="text-right">{r.events}</TableCell>
                        <TableCell className="text-right">{r.users}</TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </CardContent>
            </Card>
            <Card>
              <CardHeader>
                <CardTitle className="text-base">{t("pdata.admin.byDay")}</CardTitle>
              </CardHeader>
              <CardContent className="max-h-80 overflow-auto">
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>{t("pdata.admin.day")}</TableHead>
                      <TableHead className="text-right">{t("pdata.admin.events")}</TableHead>
                      <TableHead className="text-right">{t("pdata.admin.users")}</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {data.byDay.map((r) => (
                      <TableRow key={r.day}>
                        <TableCell>{r.day}</TableCell>
                        <TableCell className="text-right">{r.events}</TableCell>
                        <TableCell className="text-right">{r.users}</TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </CardContent>
            </Card>
          </div>
        </>
      )}

      <Card>
        <CardHeader>
          <CardTitle className="text-base">{t("pdata.admin.exportTitle")}</CardTitle>
          <CardDescription>{t("pdata.admin.exportHelp")}</CardDescription>
        </CardHeader>
        <CardContent className="space-y-3">
          <label className="flex items-start gap-2 text-sm">
            <input type="checkbox" className="mt-1" checked={includeQueries} onChange={(e) => setIncludeQueries(e.target.checked)} />
            <span>
              {t("pdata.admin.includeQueries")}
              <span className="block text-xs text-muted-foreground">{t("pdata.admin.includeQueriesWarn")}</span>
            </span>
          </label>
          <Button onClick={() => void onExport()} disabled={exporting}>
            {exporting ? <Loader2 className="mr-1 h-4 w-4 animate-spin" /> : <Download className="mr-1 h-4 w-4" />}
            {t("pdata.admin.exportCsv")}
          </Button>
        </CardContent>
      </Card>
    </div>
  )
}
