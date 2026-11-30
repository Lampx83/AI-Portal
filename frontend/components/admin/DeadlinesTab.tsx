"use client"

import { useCallback, useEffect, useState } from "react"
import { Archive, ArchiveRestore, ExternalLink, Pencil, Plus } from "lucide-react"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Textarea } from "@/components/ui/textarea"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { Switch } from "@/components/ui/switch"
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table"
import { useToast } from "@/hooks/use-toast"
import { usePadvText } from "@/lib/padv-text"
import { formatDueDate } from "@/lib/project-lifecycle"
import { getDepartments, type Department } from "@/lib/api/users"
import {
  adminArchiveDeadline,
  adminCreateDeadline,
  adminListDeadlines,
  adminUpdateDeadline,
  type AdminDeadline,
  type DeadlineScope,
} from "@/lib/api/deadlines"

interface FormState {
  id: string | null
  title: string
  description: string
  due_date: string
  scope: DeadlineScope
  unit_key: string
  project_type: string
  link_url: string
}

const EMPTY: FormState = { id: null, title: "", description: "", due_date: "", scope: "school", unit_key: "", project_type: "", link_url: "" }

/** Quản trị lịch hạn theo trường/khoa/đơn vị (CRUD; «lưu trữ» thay cho xoá). */
export function DeadlinesTab() {
  const p = usePadvText()
  const { toast } = useToast()
  const [rows, setRows] = useState<AdminDeadline[]>([])
  const [departments, setDepartments] = useState<Department[]>([])
  const [includeArchived, setIncludeArchived] = useState(false)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [form, setForm] = useState<FormState | null>(null)
  const [saving, setSaving] = useState(false)

  const load = useCallback(async () => {
    setLoading(true)
    setError(null)
    try {
      setRows(await adminListDeadlines(includeArchived))
    } catch (e) {
      setError((e as Error)?.message || p("padv.dl.loadFailed"))
    } finally {
      setLoading(false)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [includeArchived])

  useEffect(() => {
    void load()
  }, [load])

  useEffect(() => {
    getDepartments().then(setDepartments).catch(() => setDepartments([]))
  }, [])

  const edit = (r: AdminDeadline) =>
    setForm({
      id: r.id,
      title: r.title,
      description: r.description ?? "",
      due_date: r.due_date,
      scope: r.scope,
      unit_key: r.unit_key ?? "",
      project_type: r.project_type ?? "",
      link_url: r.link_url ?? "",
    })

  const save = async () => {
    if (!form) return
    setSaving(true)
    try {
      const body = {
        title: form.title.trim(),
        description: form.description.trim() || null,
        due_date: form.due_date,
        scope: form.scope,
        unit_key: form.scope === "school" ? null : form.unit_key.trim(),
        project_type: form.project_type.trim() || null,
        link_url: form.link_url.trim() || null,
      }
      if (form.id) await adminUpdateDeadline(form.id, body)
      else await adminCreateDeadline(body)
      toast({ title: p("padv.dla.saved") })
      setForm(null)
      await load()
    } catch (e) {
      toast({ title: p("padv.dla.saveFailed"), description: (e as Error)?.message, variant: "destructive" })
    } finally {
      setSaving(false)
    }
  }

  const archive = async (r: AdminDeadline, archived: boolean) => {
    try {
      await adminArchiveDeadline(r.id, archived)
      await load()
    } catch (e) {
      toast({ title: p("padv.dla.saveFailed"), description: (e as Error)?.message, variant: "destructive" })
    }
  }

  const scopeText = (r: AdminDeadline) =>
    r.scope === "school" ? p("padv.dl.scope.school") : `${r.scope === "faculty" ? p("padv.dla.scope.faculty") : p("padv.dla.scope.department")}: ${r.unit_key ?? "—"}`

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="text-lg font-semibold">{p("padv.dla.title")}</h2>
          <p className="mt-1 max-w-2xl text-sm text-muted-foreground">{p("padv.dla.subtitle")}</p>
        </div>
        <div className="flex items-center gap-4">
          <label className="flex items-center gap-2 text-sm">
            <Switch checked={includeArchived} onCheckedChange={setIncludeArchived} aria-label={p("padv.dla.showArchived")} />
            {p("padv.dla.showArchived")}
          </label>
          <Button type="button" onClick={() => setForm({ ...EMPTY })} className="gap-1.5">
            <Plus className="h-4 w-4" />
            {p("padv.dla.add")}
          </Button>
        </div>
      </div>

      {form && (
        <div className="space-y-4 rounded-lg border bg-card p-4" data-testid="deadline-form">
          <h3 className="font-medium">{form.id ? p("padv.dla.edit") : p("padv.dla.add")}</h3>
          <div className="grid gap-4 md:grid-cols-2">
            <div className="grid gap-2 md:col-span-2">
              <Label htmlFor="dl-title">{p("padv.dla.fTitle")}</Label>
              <Input id="dl-title" value={form.title} maxLength={200} onChange={(e) => setForm({ ...form, title: e.target.value })} />
            </div>
            <div className="grid gap-2 md:col-span-2">
              <Label htmlFor="dl-desc">{p("padv.dla.fDescription")}</Label>
              <Textarea id="dl-desc" rows={2} maxLength={2000} value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} />
            </div>
            <div className="grid gap-2">
              <Label htmlFor="dl-date">{p("padv.dla.fDate")}</Label>
              <Input id="dl-date" type="date" value={form.due_date} onChange={(e) => setForm({ ...form, due_date: e.target.value })} />
            </div>
            <div className="grid gap-2">
              <Label>{p("padv.dla.fScope")}</Label>
              <Select value={form.scope} onValueChange={(v) => setForm({ ...form, scope: v as DeadlineScope })}>
                <SelectTrigger aria-label={p("padv.dla.fScope")}>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="school">{p("padv.dl.scope.school")}</SelectItem>
                  <SelectItem value="faculty">{p("padv.dla.scope.faculty")}</SelectItem>
                  <SelectItem value="department">{p("padv.dla.scope.department")}</SelectItem>
                </SelectContent>
              </Select>
            </div>
            {form.scope !== "school" && (
              <div className="grid gap-2 md:col-span-2">
                <Label htmlFor="dl-unit">{p("padv.dla.fUnit")}</Label>
                <Input id="dl-unit" list="dl-units" value={form.unit_key} maxLength={200} onChange={(e) => setForm({ ...form, unit_key: e.target.value })} />
                <datalist id="dl-units">
                  {departments.map((d) => (
                    <option key={d.id} value={d.name} />
                  ))}
                </datalist>
                <p className="text-xs text-muted-foreground">{p("padv.dla.unitHelp")}</p>
              </div>
            )}
            <div className="grid gap-2">
              <Label htmlFor="dl-type">{p("padv.dla.fProjectType")}</Label>
              <Input id="dl-type" value={form.project_type} maxLength={60} onChange={(e) => setForm({ ...form, project_type: e.target.value })} />
            </div>
            <div className="grid gap-2">
              <Label htmlFor="dl-link">{p("padv.dla.fLink")}</Label>
              <Input id="dl-link" type="url" value={form.link_url} maxLength={500} placeholder="https://" onChange={(e) => setForm({ ...form, link_url: e.target.value })} />
            </div>
          </div>
          <div className="flex gap-2">
            <Button type="button" onClick={save} disabled={saving || !form.title.trim() || !form.due_date || (form.scope !== "school" && !form.unit_key.trim())}>
              {saving ? p("padv.ctx.saving") : p("padv.dla.save")}
            </Button>
            <Button type="button" variant="outline" onClick={() => setForm(null)} disabled={saving}>
              {p("padv.dla.cancel")}
            </Button>
          </div>
        </div>
      )}

      {error && <p className="text-sm text-red-600">{error}</p>}
      {loading && <p className="text-sm text-muted-foreground">{p("padv.loading")}</p>}
      {!loading && !error && rows.length === 0 && <p className="rounded-md border border-dashed px-4 py-8 text-center text-sm text-muted-foreground">{p("padv.dla.empty")}</p>}

      {rows.length > 0 && (
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>{p("padv.dla.colDate")}</TableHead>
              <TableHead>{p("padv.dla.fTitle")}</TableHead>
              <TableHead>{p("padv.dla.fScope")}</TableHead>
              <TableHead className="text-right">{p("padv.dla.colActions")}</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {rows.map((r) => (
              <TableRow key={r.id} className={r.archived_at ? "opacity-60" : ""}>
                <TableCell className="whitespace-nowrap">{formatDueDate(r.due_date)}</TableCell>
                <TableCell>
                  <div className="font-medium">{r.title}</div>
                  {r.archived_at && <div className="text-xs text-muted-foreground">{p("padv.dla.archivedBadge")}</div>}
                  {r.link_url && (
                    <a href={r.link_url} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 text-xs text-primary hover:underline">
                      <ExternalLink className="h-3 w-3" />
                      {p("padv.dl.openLink")}
                    </a>
                  )}
                </TableCell>
                <TableCell className="text-sm">
                  {scopeText(r)}
                  {r.project_type ? <div className="text-xs text-muted-foreground">{r.project_type}</div> : null}
                </TableCell>
                <TableCell className="whitespace-nowrap text-right">
                  <Button type="button" size="sm" variant="ghost" onClick={() => edit(r)} aria-label={p("padv.dla.edit")}>
                    <Pencil className="h-4 w-4" />
                  </Button>
                  {r.archived_at ? (
                    <Button type="button" size="sm" variant="ghost" onClick={() => void archive(r, false)} aria-label={p("padv.dla.restore")}>
                      <ArchiveRestore className="h-4 w-4" />
                    </Button>
                  ) : (
                    <Button type="button" size="sm" variant="ghost" onClick={() => void archive(r, true)} aria-label={p("padv.dla.archive")}>
                      <Archive className="h-4 w-4" />
                    </Button>
                  )}
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      )}
    </div>
  )
}
