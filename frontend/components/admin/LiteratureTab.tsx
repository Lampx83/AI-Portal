"use client"

import { useCallback, useEffect, useState } from "react"
import { Loader2, RefreshCw } from "lucide-react"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table"
import { LiteratureKeys } from "@/components/admin/LiteratureKeys"
import { useLanguage } from "@/contexts/language-context"
import { getLiteratureStatus, testLiteratureSource, type AdminLiteratureStatus, type LitSourceId, type SourceTestResult } from "@/lib/api/literature"

function fill(s: string, vars: Record<string, string | number>): string {
  let out = s
  for (const [k, v] of Object.entries(vars)) out = out.split(`{${k}}`).join(String(v))
  return out
}

export function LiteratureTab() {
  const { t } = useLanguage()
  const [status, setStatus] = useState<AdminLiteratureStatus | null>(null)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [testing, setTesting] = useState<LitSourceId | null>(null)
  const [results, setResults] = useState<Partial<Record<LitSourceId, SourceTestResult>>>({})

  const load = useCallback(async () => {
    setLoading(true)
    setError(null)
    try {
      setStatus(await getLiteratureStatus())
    } catch {
      setError(t("lit.admin.loadFailed"))
    } finally {
      setLoading(false)
    }
  }, [t])

  useEffect(() => {
    void load()
  }, [load])

  const test = async (id: LitSourceId) => {
    setTesting(id)
    try {
      const r = await testLiteratureSource(id)
      setResults((prev) => ({ ...prev, [id]: r }))
    } catch (e) {
      setResults((prev) => ({ ...prev, [id]: { ok: false, ms: 0, count: 0, error: (e as Error).message } }))
    } finally {
      setTesting(null)
      void load() // mạch ngắt có thể vừa đổi trạng thái
    }
  }

  return (
    <Card>
      <CardHeader className="flex flex-row items-start justify-between gap-4">
        <div>
          <CardTitle>{t("lit.admin.title")}</CardTitle>
          <p className="mt-1 text-sm text-muted-foreground">{t("lit.admin.desc")}</p>
        </div>
        <Button variant="outline" size="sm" onClick={() => void load()} disabled={loading}>
          {loading ? <Loader2 className="mr-2 h-4 w-4 animate-spin" aria-hidden /> : <RefreshCw className="mr-2 h-4 w-4" aria-hidden />}
          {t("lit.admin.refresh")}
        </Button>
      </CardHeader>
      <CardContent className="space-y-4">
        {error && (
          <p role="alert" className="text-sm text-destructive">
            {error}
          </p>
        )}
        {status && (
          <>
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>{t("lit.admin.colSource")}</TableHead>
                  <TableHead>{t("lit.admin.colState")}</TableHead>
                  <TableHead>{t("lit.admin.colKeys")}</TableHead>
                  <TableHead>{t("lit.admin.colTest")}</TableHead>
                  <TableHead />
                </TableRow>
              </TableHeader>
              <TableBody>
                {status.sources.map((s) => {
                  const r = results[s.id]
                  return (
                    <TableRow key={s.id}>
                      <TableCell className="font-medium">{s.label}</TableCell>
                      <TableCell>
                        <div className="flex flex-col items-start gap-1">
                          {s.configured ? (
                            <Badge variant="outline" className="border-emerald-500/40 text-emerald-700 dark:text-emerald-400">
                              {t("lit.admin.configured")}
                            </Badge>
                          ) : (
                            <Badge variant="outline" className="border-amber-500/50 text-amber-700 dark:text-amber-400">
                              {s.requiresKey ? t("lit.admin.needsKey") : t("lit.admin.disabled")}
                            </Badge>
                          )}
                          {s.turnedOff && <span className="text-xs text-amber-700 dark:text-amber-400">{t("lit.admin.turnedOff")}</span>}
                          {s.paused && <span className="text-xs text-amber-700 dark:text-amber-400">{fill(t("lit.admin.paused"), { n: s.retryInSeconds })}</span>}
                        </div>
                      </TableCell>
                      <TableCell className="text-sm">
                        {s.settingKeys.length ? (
                          <>
                            <code className="text-xs">{s.settingKeys.join(", ")}</code>
                            {!s.requiresKey && <div className="text-xs text-muted-foreground">{t("lit.admin.keyOptional")}</div>}
                          </>
                        ) : (
                          <span className="text-muted-foreground">{t("lit.admin.noKeys")}</span>
                        )}
                      </TableCell>
                      <TableCell className="text-sm">
                        {r ? (
                          r.ok ? (
                            <span className="text-emerald-700 dark:text-emerald-400">{fill(t("lit.admin.testOk"), { n: r.count, ms: r.ms })}</span>
                          ) : (
                            <span className="text-destructive">{fill(t("lit.admin.testFail"), { err: r.error ?? "" })}</span>
                          )
                        ) : (
                          "—"
                        )}
                      </TableCell>
                      <TableCell className="text-right">
                        <Button size="sm" variant="outline" disabled={testing !== null} onClick={() => void test(s.id)}>
                          {testing === s.id ? t("lit.admin.testing") : t("lit.admin.test")}
                        </Button>
                      </TableCell>
                    </TableRow>
                  )
                })}
              </TableBody>
            </Table>
            {/* Lưu xong thì gọi thử ngay để biết khoá có dùng được không */}
            <LiteratureKeys sources={status.sources} onSaved={(id) => void test(id)} />
            <p className="text-xs text-muted-foreground">{fill(t("lit.admin.cache"), { total: status.cache.total, expired: status.cache.expired })}</p>
            <p className="text-xs text-muted-foreground">{t("lit.admin.libraryNote")}</p>
          </>
        )}
      </CardContent>
    </Card>
  )
}
