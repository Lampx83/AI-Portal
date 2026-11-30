"use client"

import { useCallback, useEffect, useMemo, useState } from "react"
import Link from "next/link"
import { ExternalLink, Loader2, Search, Trash2, Unlock } from "lucide-react"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Card, CardContent } from "@/components/ui/card"
import { Input } from "@/components/ui/input"
import { Textarea } from "@/components/ui/textarea"
import { useToast } from "@/hooks/use-toast"
import { useLanguage } from "@/contexts/language-context"
import { getProjects, type ProjectRow } from "@/lib/api/projects"
import { listSavedPapers, removeSavedPaper, updateSavedPaper, type SavedPaper } from "@/lib/api/saved-papers"
import { trackEvent } from "@/lib/events"

/** «Bài báo đã lưu»: tìm, lọc theo dự án, ghi chú, thẻ, gán dự án, bỏ lưu. */
export function SavedPapersView() {
  const { t } = useLanguage()
  const { toast } = useToast()
  const [items, setItems] = useState<SavedPaper[]>([])
  const [total, setTotal] = useState(0)
  const [projects, setProjects] = useState<ProjectRow[]>([])
  const [q, setQ] = useState("")
  const [query, setQuery] = useState("")
  const [projectId, setProjectId] = useState("")
  const [loading, setLoading] = useState(true)
  const [openAbs, setOpenAbs] = useState<string | null>(null)
  const [draft, setDraft] = useState<Record<string, { note: string; tags: string }>>({})
  const [busy, setBusy] = useState<string | null>(null)

  const fail = useCallback(
    (e: unknown) => toast({ title: t("pdata.common.error"), description: (e as Error)?.message || String(e), variant: "destructive" }),
    [t, toast]
  )

  useEffect(() => {
    getProjects().then(setProjects).catch(() => setProjects([]))
  }, [])

  const load = useCallback(async () => {
    setLoading(true)
    try {
      const r = await listSavedPapers({ q: query || undefined, projectId: projectId || undefined, limit: 100 })
      setItems(r.items)
      setTotal(r.total)
    } catch (e) {
      fail(e)
    } finally {
      setLoading(false)
    }
  }, [query, projectId, fail])

  useEffect(() => {
    void load()
  }, [load])

  const projectName = useMemo(() => new Map(projects.map((p) => [p.id, p.name])), [projects])
  const draftOf = (p: SavedPaper) => draft[p.id] ?? { note: p.note ?? "", tags: p.tags.join(", ") }
  const setDraftOf = (p: SavedPaper, patch: Partial<{ note: string; tags: string }>) =>
    setDraft((d) => ({ ...d, [p.id]: { ...draftOf(p), ...patch } }))

  const patch = async (p: SavedPaper, body: Parameters<typeof updateSavedPaper>[1]) => {
    setBusy(p.id)
    try {
      const upd = await updateSavedPaper(p.id, body)
      setItems((prev) => prev.map((x) => (x.id === p.id ? upd : x)))
      setDraft((d) => {
        const { [p.id]: _drop, ...rest } = d
        return rest
      })
      toast({ title: t("pdata.common.saved") })
    } catch (e) {
      fail(e)
    } finally {
      setBusy(null)
    }
  }

  const unsave = async (p: SavedPaper) => {
    setBusy(p.id)
    try {
      await removeSavedPaper(p.id)
      setItems((prev) => prev.filter((x) => x.id !== p.id))
      setTotal((n) => Math.max(0, n - 1))
    } catch (e) {
      fail(e)
    } finally {
      setBusy(null)
    }
  }

  const trackOpen = (p: SavedPaper) => trackEvent({ type: "paper_open", objectType: "paper", objectId: p.key, payload: { title: p.title.slice(0, 200), from: "saved" } })

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold">{t("pdata.saved.title")}</h1>
          <p className="mt-1 text-sm text-muted-foreground">{t("pdata.saved.intro")}</p>
        </div>
        <Button asChild variant="outline">
          <Link href="/literature">
            <Search className="mr-1 h-4 w-4" />
            {t("pdata.saved.goSearch")}
          </Link>
        </Button>
      </div>

      <form
        className="flex flex-wrap gap-2"
        onSubmit={(e) => {
          e.preventDefault()
          setQuery(q.trim())
        }}
      >
        <Input className="min-w-[14rem] flex-1" value={q} maxLength={100} placeholder={t("pdata.saved.searchPlaceholder")} aria-label={t("pdata.saved.searchPlaceholder")} onChange={(e) => setQ(e.target.value)} />
        <select
          className="h-10 rounded-md border border-input bg-background px-3 text-sm"
          value={projectId}
          aria-label={t("pdata.saved.projectFilter")}
          onChange={(e) => setProjectId(e.target.value)}
        >
          <option value="">{t("pdata.saved.allProjects")}</option>
          {projects.map((p) => (
            <option key={p.id} value={p.id}>
              {p.name}
            </option>
          ))}
        </select>
        <Button type="submit">{t("pdata.saved.search")}</Button>
      </form>

      {loading ? (
        <p className="flex items-center gap-2 text-sm text-muted-foreground">
          <Loader2 className="h-4 w-4 animate-spin" />
          {t("pdata.loading")}
        </p>
      ) : items.length === 0 ? (
        <p className="text-sm text-muted-foreground">{t("pdata.saved.empty")}</p>
      ) : (
        <>
          <p className="text-xs text-muted-foreground">
            {t("pdata.saved.count").split("{n}").join(String(total))}
          </p>
          <ul className="space-y-3">
            {items.map((p) => {
              const d = draftOf(p)
              const dirty = d.note !== (p.note ?? "") || d.tags !== p.tags.join(", ")
              return (
                <li key={p.id}>
                  <Card>
                    <CardContent className="space-y-3 p-4">
                      <div className="flex flex-wrap items-start justify-between gap-3">
                        <div className="min-w-0 flex-1">
                          <h2 className="font-semibold leading-snug">{p.title}</h2>
                          <p className="mt-1 text-sm text-muted-foreground">
                            {[p.authors.slice(0, 4).join(", ") + (p.authors.length > 4 ? " …" : ""), p.year, p.venue].filter(Boolean).join(" · ")}
                          </p>
                          <div className="mt-2 flex flex-wrap items-center gap-2">
                            {p.projectId && projectName.get(p.projectId) && <Badge variant="secondary">{projectName.get(p.projectId)}</Badge>}
                            {p.oaUrl && (
                              <Badge variant="outline" className="gap-1">
                                <Unlock className="h-3 w-3" />
                                {t("pdata.saved.openAccess")}
                              </Badge>
                            )}
                            {p.tags.map((tg) => (
                              <Badge key={tg} variant="outline">
                                {tg}
                              </Badge>
                            ))}
                          </div>
                        </div>
                        <div className="flex flex-wrap items-center gap-1">
                          {(p.oaUrl || p.url) && (
                            <Button asChild size="sm" variant="outline">
                              <a href={(p.oaUrl || p.url) as string} target="_blank" rel="noopener noreferrer" onClick={() => trackOpen(p)}>
                                <ExternalLink className="mr-1 h-4 w-4" />
                                {t("pdata.saved.open")}
                              </a>
                            </Button>
                          )}
                          <Button size="sm" variant="ghost" disabled={busy === p.id} onClick={() => void unsave(p)} aria-label={t("pdata.saved.unsave")}>
                            <Trash2 className="h-4 w-4" />
                          </Button>
                        </div>
                      </div>

                      {p.abstract && (
                        <div>
                          <button type="button" className="text-xs font-medium text-primary hover:underline" aria-expanded={openAbs === p.id} onClick={() => setOpenAbs(openAbs === p.id ? null : p.id)}>
                            {openAbs === p.id ? t("pdata.saved.hideAbstract") : t("pdata.saved.showAbstract")}
                          </button>
                          {openAbs === p.id && <p className="mt-1 whitespace-pre-line text-sm text-muted-foreground">{p.abstract}</p>}
                        </div>
                      )}

                      <div className="grid gap-2 md:grid-cols-2">
                        <label className="text-xs font-medium">
                          {t("pdata.saved.note")}
                          <Textarea className="mt-1" rows={2} maxLength={2000} value={d.note} onChange={(e) => setDraftOf(p, { note: e.target.value })} />
                        </label>
                        <div className="space-y-2">
                          <label className="block text-xs font-medium">
                            {t("pdata.saved.tags")}
                            <Input className="mt-1" value={d.tags} maxLength={400} placeholder={t("pdata.saved.tagsPlaceholder")} onChange={(e) => setDraftOf(p, { tags: e.target.value })} />
                          </label>
                          <label className="block text-xs font-medium">
                            {t("pdata.saved.project")}
                            <select
                              className="mt-1 h-10 w-full rounded-md border border-input bg-background px-3 text-sm"
                              value={p.projectId ?? ""}
                              disabled={busy === p.id}
                              onChange={(e) => void patch(p, { projectId: e.target.value || null })}
                            >
                              <option value="">{t("pdata.saved.noProject")}</option>
                              {projects.map((pr) => (
                                <option key={pr.id} value={pr.id}>
                                  {pr.name}
                                </option>
                              ))}
                            </select>
                          </label>
                        </div>
                      </div>
                      {dirty && (
                        <div className="flex justify-end">
                          <Button
                            size="sm"
                            disabled={busy === p.id}
                            onClick={() =>
                              void patch(p, {
                                note: d.note.trim() || null,
                                tags: d.tags.split(",").map((s) => s.trim()).filter(Boolean),
                              })
                            }
                          >
                            {busy === p.id && <Loader2 className="mr-1 h-4 w-4 animate-spin" />}
                            {t("pdata.common.save")}
                          </Button>
                        </div>
                      )}
                    </CardContent>
                  </Card>
                </li>
              )
            })}
          </ul>
        </>
      )}
    </div>
  )
}
