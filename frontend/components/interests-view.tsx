"use client"

import { useCallback, useEffect, useMemo, useState } from "react"
import Link from "next/link"
import { Check, ChevronDown, ChevronRight, Loader2, Pencil, Plus, RefreshCw, Trash2, Undo2, X } from "lucide-react"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { Input } from "@/components/ui/input"
import { useToast } from "@/hooks/use-toast"
import { useLanguage } from "@/contexts/language-context"
import {
  addInterest,
  deleteInterest,
  listInterests,
  refreshInterests,
  priorityOf,
  updateInterest,
  type Interest,
  type InterestPriority,
} from "@/lib/api/interests"

/** «Sở thích của tôi»: xem, xác nhận, bỏ, sửa nhãn, thêm; hiện lý do hệ thống suy luận. */
export function InterestsView() {
  const { t } = useLanguage()
  const { toast } = useToast()
  const [items, setItems] = useState<Interest[]>([])
  const [loading, setLoading] = useState(true)
  const [busy, setBusy] = useState<string | null>(null)
  const [newLabel, setNewLabel] = useState("")
  const [editing, setEditing] = useState<{ id: string; label: string } | null>(null)
  const [showRejected, setShowRejected] = useState(false)
  const [refreshing, setRefreshing] = useState(false)

  const fail = useCallback(
    (e: unknown) => toast({ title: t("pdata.common.error"), description: (e as Error)?.message || String(e), variant: "destructive" }),
    [t, toast]
  )

  const load = useCallback(async () => {
    setLoading(true)
    try {
      setItems(await listInterests())
    } catch (e) {
      fail(e)
    } finally {
      setLoading(false)
    }
  }, [fail])

  useEffect(() => {
    void load()
  }, [load])

  const { mine, suggested, rejected } = useMemo(() => {
    return {
      mine: items.filter((i) => i.status !== "rejected" && (i.source === "declared" || i.status === "confirmed")),
      suggested: items.filter((i) => i.status === "active" && i.source === "inferred"),
      rejected: items.filter((i) => i.status === "rejected"),
    }
  }, [items])

  const replace = (item: Interest) => setItems((prev) => prev.map((x) => (x.id === item.id ? item : x)))

  const act = async (id: string, fn: () => Promise<void>) => {
    setBusy(id)
    try {
      await fn()
    } catch (e) {
      fail(e)
    } finally {
      setBusy(null)
    }
  }

  const onAdd = async () => {
    const label = newLabel.trim()
    if (label.length < 2) return
    setBusy("add")
    try {
      await addInterest(label)
      setNewLabel("")
      await load()
    } catch (e) {
      fail(e)
    } finally {
      setBusy(null)
    }
  }

  const onRefresh = async () => {
    setRefreshing(true)
    try {
      const r = await refreshInterests()
      setItems(r.items)
      toast({ title: t("pdata.interests.refreshed") })
    } catch (e) {
      fail(e)
    } finally {
      setRefreshing(false)
    }
  }

  const row = (it: Interest, mode: "mine" | "suggested" | "rejected") => {
    const isEditing = editing?.id === it.id
    return (
      <li key={it.id} className="rounded-lg border p-3">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="min-w-0 flex-1">
            {isEditing ? (
              <div className="flex items-center gap-2">
                <Input
                  value={editing.label}
                  maxLength={80}
                  autoFocus
                  aria-label={t("pdata.interests.editLabel")}
                  onChange={(e) => setEditing({ id: it.id, label: e.target.value })}
                  onKeyDown={(e) => {
                    if (e.key === "Enter") document.getElementById(`save-${it.id}`)?.click()
                    if (e.key === "Escape") setEditing(null)
                  }}
                />
                <Button
                  id={`save-${it.id}`}
                  size="sm"
                  disabled={busy === it.id || editing.label.trim().length < 2}
                  onClick={() =>
                    act(it.id, async () => {
                      replace(await updateInterest(it.id, { label: editing.label.trim() }))
                      setEditing(null)
                    })
                  }
                >
                  {t("pdata.common.save")}
                </Button>
                <Button size="sm" variant="ghost" onClick={() => setEditing(null)}>
                  {t("pdata.common.cancel")}
                </Button>
              </div>
            ) : (
              <div className="flex flex-wrap items-center gap-2">
                <span className="font-medium">{it.label}</span>
                <Badge variant={it.source === "declared" ? "default" : "secondary"}>
                  {it.source === "declared" ? t("pdata.interests.srcDeclared") : t("pdata.interests.srcInferred")}
                </Badge>
                {it.source === "inferred" && it.status === "confirmed" && <Badge variant="outline">{t("pdata.interests.confirmed")}</Badge>}
              </div>
            )}
            {!isEditing && mode === "mine" && (
              <label className="mt-2 flex items-center gap-2 text-xs text-muted-foreground">
                {t("pdata.interests.priority")}
                <select
                  className="rounded-md border bg-background px-2 py-1 text-xs text-foreground"
                  value={priorityOf(it.weight)}
                  disabled={busy === it.id}
                  onChange={(e) => {
                    const priority = e.target.value as InterestPriority
                    void act(it.id, async () => replace(await updateInterest(it.id, { priority })))
                  }}
                >
                  {(["high", "medium", "low"] as const).map((p) => (
                    <option key={p} value={p}>
                      {t(`pdata.interests.priority.${p}`)}
                    </option>
                  ))}
                </select>
              </label>
            )}
            {!isEditing && mode !== "mine" && (
              <div className="mt-2 flex items-center gap-2" aria-label={t("pdata.interests.weight")}>
                <div className="h-1.5 w-28 overflow-hidden rounded-full bg-muted">
                  <div className="h-full rounded-full bg-primary" style={{ width: `${Math.round(Math.max(0, Math.min(1, it.weight)) * 100)}%` }} />
                </div>
                <span className="text-xs text-muted-foreground">{Math.round(it.weight * 100)}%</span>
              </div>
            )}
            {!isEditing && it.evidence.length > 0 && (
              <div className="mt-2 text-xs text-muted-foreground">
                <span className="font-medium">{t("pdata.interests.why")}</span>{" "}
                {it.evidence.join("; ")}
              </div>
            )}
          </div>
          {!isEditing && (
            <div className="flex flex-wrap items-center gap-1">
              {mode === "suggested" && (
                <Button size="sm" variant="outline" disabled={busy === it.id} onClick={() => act(it.id, async () => replace(await updateInterest(it.id, { status: "confirmed" })))}>
                  <Check className="mr-1 h-4 w-4" />
                  {t("pdata.interests.confirm")}
                </Button>
              )}
              {mode === "suggested" && (
                <Button size="sm" variant="ghost" disabled={busy === it.id} onClick={() => act(it.id, async () => replace(await updateInterest(it.id, { status: "rejected" })))}>
                  <X className="mr-1 h-4 w-4" />
                  {t("pdata.interests.reject")}
                </Button>
              )}
              {mode === "rejected" && (
                <Button size="sm" variant="outline" disabled={busy === it.id} onClick={() => act(it.id, async () => replace(await updateInterest(it.id, { status: "active" })))}>
                  <Undo2 className="mr-1 h-4 w-4" />
                  {t("pdata.interests.restore")}
                </Button>
              )}
              {mode !== "rejected" && (
                <Button size="sm" variant="ghost" aria-label={t("pdata.interests.edit")} onClick={() => setEditing({ id: it.id, label: it.label })}>
                  <Pencil className="h-4 w-4" />
                </Button>
              )}
              {mode === "mine" && it.source === "inferred" && (
                <Button size="sm" variant="ghost" aria-label={t("pdata.interests.reject")} disabled={busy === it.id} onClick={() => act(it.id, async () => replace(await updateInterest(it.id, { status: "rejected" })))}>
                  <X className="h-4 w-4" />
                </Button>
              )}
              <Button
                size="sm"
                variant="ghost"
                aria-label={t("pdata.interests.delete")}
                disabled={busy === it.id}
                onClick={() =>
                  act(it.id, async () => {
                    await deleteInterest(it.id)
                    setItems((prev) => prev.filter((x) => x.id !== it.id))
                  })
                }
              >
                <Trash2 className="h-4 w-4" />
              </Button>
            </div>
          )}
        </div>
      </li>
    )
  }

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold">{t("pdata.interests.title")}</h1>
        <p className="mt-1 text-sm text-muted-foreground">{t("pdata.interests.intro")}</p>
      </div>

      <div className="rounded-lg border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900 dark:border-amber-700 dark:bg-amber-950 dark:text-amber-100">
        {t("pdata.interests.caution")}{" "}
        <Link href="/privacy-data" className="underline">
          {t("pdata.interests.privacyLink")}
        </Link>
      </div>

      <Card>
        <CardHeader>
          <CardTitle className="text-base">{t("pdata.interests.addTitle")}</CardTitle>
          <CardDescription>{t("pdata.interests.addHelp")}</CardDescription>
        </CardHeader>
        <CardContent>
          <form
            className="flex gap-2"
            onSubmit={(e) => {
              e.preventDefault()
              void onAdd()
            }}
          >
            <Input value={newLabel} maxLength={80} placeholder={t("pdata.interests.addPlaceholder")} aria-label={t("pdata.interests.addTitle")} onChange={(e) => setNewLabel(e.target.value)} />
            <Button type="submit" disabled={busy === "add" || newLabel.trim().length < 2}>
              {busy === "add" ? <Loader2 className="mr-1 h-4 w-4 animate-spin" /> : <Plus className="mr-1 h-4 w-4" />}
              {t("pdata.interests.add")}
            </Button>
          </form>
        </CardContent>
      </Card>

      {loading ? (
        <p className="text-sm text-muted-foreground">{t("pdata.loading")}</p>
      ) : (
        <>
          <section className="space-y-2">
            <h2 className="text-lg font-semibold">{t("pdata.interests.mineTitle")}</h2>
            {mine.length ? <ul className="space-y-2">{mine.map((i) => row(i, "mine"))}</ul> : <p className="text-sm text-muted-foreground">{t("pdata.interests.mineEmpty")}</p>}
          </section>

          <section className="space-y-2">
            <div className="flex items-center justify-between gap-2">
              <h2 className="text-lg font-semibold">{t("pdata.interests.suggestedTitle")}</h2>
              <Button size="sm" variant="outline" disabled={refreshing} onClick={() => void onRefresh()}>
                {refreshing ? <Loader2 className="mr-1 h-4 w-4 animate-spin" /> : <RefreshCw className="mr-1 h-4 w-4" />}
                {t("pdata.interests.refresh")}
              </Button>
            </div>
            <p className="text-xs text-muted-foreground">{t("pdata.interests.suggestedHelp")}</p>
            {suggested.length ? <ul className="space-y-2">{suggested.map((i) => row(i, "suggested"))}</ul> : <p className="text-sm text-muted-foreground">{t("pdata.interests.suggestedEmpty")}</p>}
          </section>

          {rejected.length > 0 && (
            <section className="space-y-2">
              <button type="button" className="flex items-center gap-1 text-sm font-medium text-muted-foreground hover:text-foreground" aria-expanded={showRejected} onClick={() => setShowRejected((v) => !v)}>
                {showRejected ? <ChevronDown className="h-4 w-4" /> : <ChevronRight className="h-4 w-4" />}
                {t("pdata.interests.rejectedTitle")} ({rejected.length})
              </button>
              {showRejected && (
                <>
                  <p className="text-xs text-muted-foreground">{t("pdata.interests.rejectedHelp")}</p>
                  <ul className="space-y-2">{rejected.map((i) => row(i, "rejected"))}</ul>
                </>
              )}
            </section>
          )}
        </>
      )}
    </div>
  )
}
