"use client"

import { useEffect, useMemo, useState } from "react"
import { X } from "lucide-react"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Textarea } from "@/components/ui/textarea"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { useToast } from "@/hooks/use-toast"
import { usePadvText, useIsVi } from "@/lib/padv-text"
import { getMethodsCatalog, type MethodsCatalog, type ProjectResearchContext as ResearchContextValue, type DataType, type DependentType } from "@/lib/api/project-context"
import { patchProject } from "@/lib/api/projects"

const NONE = "__none__"
const MAX_METHODS = 12

interface Props {
  projectId: string
  /** Bối cảnh đã lưu (từ dự án) */
  value: ResearchContextValue | null | undefined
  /** Chỉ xem (người xem hoặc chưa đủ quyền) */
  readOnly?: boolean
  /** Gọi sau khi lưu thành công (để làm mới gợi ý và dữ liệu dự án) */
  onSaved?: (ctx: ResearchContextValue | null) => void
}

function ChipList(props: {
  id: string
  values: string[]
  onChange: (v: string[]) => void
  max: number
  maxLen: number
  placeholder: string
  addLabel: string
  disabled?: boolean
}) {
  const { id, values, onChange, max, maxLen, placeholder, addLabel, disabled } = props
  const [draft, setDraft] = useState("")
  const add = () => {
    const v = draft.trim().slice(0, maxLen)
    if (!v || values.some((x) => x.toLowerCase() === v.toLowerCase()) || values.length >= max) return
    onChange([...values, v])
    setDraft("")
  }
  return (
    <div className="flex flex-wrap items-center gap-2 rounded-md border border-input bg-background px-3 py-2 min-h-10 focus-within:ring-2 focus-within:ring-ring focus-within:ring-offset-2">
      {values.map((v) => (
        <span key={v} className="flex items-center gap-1 rounded-full bg-slate-100 px-2.5 py-0.5 text-sm text-slate-700 dark:bg-slate-800 dark:text-slate-300">
          {v}
          {!disabled && (
            <button
              type="button"
              className="rounded-full p-0.5 hover:bg-slate-200 dark:hover:bg-slate-700"
              onClick={() => onChange(values.filter((x) => x !== v))}
              aria-label={`${v} ×`}
            >
              <X className="h-3 w-3" />
            </button>
          )}
        </span>
      ))}
      {!disabled && values.length < max && (
        <>
          <Input
            id={id}
            value={draft}
            maxLength={maxLen}
            onChange={(e) => setDraft(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter") {
                e.preventDefault()
                add()
              }
            }}
            placeholder={placeholder}
            className="h-8 min-w-[140px] flex-1 border-0 p-0 shadow-none focus-visible:ring-0 focus-visible:ring-offset-0"
          />
          <Button type="button" variant="outline" size="sm" className="h-8 shrink-0" onClick={add}>
            {addLabel}
          </Button>
        </>
      )}
    </div>
  )
}

/** Khoá so sánh ổn định để biết có thay đổi chưa lưu. */
function snapshot(c: ResearchContextValue): string {
  return JSON.stringify([c.researchQuestion ?? "", c.independentVars ?? [], c.dependentVars ?? [], c.dataType ?? "", c.dependentType ?? "", [...(c.methods ?? [])].sort(), c.plannedData ?? "", c.keywords ?? [], c.sampleSize ?? ""])
}

export function ProjectResearchContext({ projectId, value, readOnly = false, onSaved }: Props) {
  const p = usePadvText()
  const isVi = useIsVi()
  const { toast } = useToast()
  const [catalog, setCatalog] = useState<MethodsCatalog | null>(null)
  const [catalogError, setCatalogError] = useState(false)
  const [rq, setRq] = useState("")
  const [iv, setIv] = useState<string[]>([])
  const [dv, setDv] = useState<string[]>([])
  const [dataType, setDataType] = useState<DataType | "">("")
  const [dependentType, setDependentType] = useState<DependentType | "">("")
  const [methods, setMethods] = useState<string[]>([])
  const [plannedData, setPlannedData] = useState("")
  const [keywords, setKeywords] = useState<string[]>([])
  const [sampleSize, setSampleSize] = useState("")
  const [saving, setSaving] = useState(false)
  const [saved, setSaved] = useState<ResearchContextValue>({})

  useEffect(() => {
    let alive = true
    getMethodsCatalog()
      .then((c) => alive && setCatalog(c))
      .catch(() => alive && setCatalogError(true))
    return () => {
      alive = false
    }
  }, [])

  // Nạp từ bản đã lưu khi đổi dự án (không ghi đè khi người dùng đang sửa cùng dự án)
  useEffect(() => {
    const v = value ?? {}
    setRq(v.researchQuestion ?? "")
    setIv(v.independentVars ?? [])
    setDv(v.dependentVars ?? [])
    setDataType(v.dataType ?? "")
    setDependentType(v.dependentType ?? "")
    setMethods(v.methods ?? [])
    setPlannedData(v.plannedData ?? "")
    setKeywords(v.keywords ?? [])
    setSampleSize(v.sampleSize != null ? String(v.sampleSize) : "")
    setSaved(v)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [projectId])

  const draft: ResearchContextValue = useMemo(() => {
    const n = sampleSize.trim() === "" ? undefined : Math.floor(Number(sampleSize))
    return {
      ...(rq.trim() ? { researchQuestion: rq.trim() } : {}),
      ...(iv.length ? { independentVars: iv } : {}),
      ...(dv.length ? { dependentVars: dv } : {}),
      ...(dataType ? { dataType } : {}),
      ...(dependentType ? { dependentType } : {}),
      ...(methods.length ? { methods } : {}),
      ...(plannedData.trim() ? { plannedData: plannedData.trim() } : {}),
      ...(keywords.length ? { keywords } : {}),
      ...(n !== undefined && Number.isFinite(n) ? { sampleSize: n } : {}),
    }
  }, [rq, iv, dv, dataType, dependentType, methods, plannedData, keywords, sampleSize])

  const dirty = snapshot(draft) !== snapshot(saved)
  const sampleInvalid = sampleSize.trim() !== "" && !(Number(sampleSize) >= 1 && Number(sampleSize) <= 10_000_000)

  const groups = useMemo(() => {
    if (!catalog) return []
    const order: string[] = []
    for (const m of catalog.methods) if (!order.includes(m.group)) order.push(m.group)
    return order.map((g) => ({ id: g, label: catalog.groups[g]?.[isVi ? "vi" : "en"] ?? g, items: catalog.methods.filter((m) => m.group === g) }))
  }, [catalog, isVi])

  const toggleMethod = (code: string) => {
    setMethods((cur) => (cur.includes(code) ? cur.filter((c) => c !== code) : cur.length >= MAX_METHODS ? cur : [...cur, code]))
  }

  const save = async () => {
    if (readOnly || sampleInvalid) return
    setSaving(true)
    try {
      const row = await patchProject(projectId, { research_context: draft })
      const next = row.research_context ?? {}
      setSaved(next)
      toast({ title: p("padv.ctx.saved") })
      onSaved?.(row.research_context ?? null)
    } catch (e) {
      toast({ title: p("padv.ctx.saveFailed"), description: (e as Error)?.message, variant: "destructive" })
    } finally {
      setSaving(false)
    }
  }

  const label = (m: { labelVi: string; labelEn: string }) => (isVi ? m.labelVi : m.labelEn)

  return (
    <div className="space-y-5" data-testid="project-research-context">
      <div>
        <h3 className="text-base font-semibold">{p("padv.ctx.title")}</h3>
        <p className="mt-1 text-sm text-muted-foreground">{p("padv.ctx.intro")}</p>
        {readOnly && <p className="mt-2 text-xs text-amber-700 dark:text-amber-300">{p("padv.ctx.readOnly")}</p>}
      </div>

      <div className="grid gap-2">
        <Label htmlFor="prc-rq">{p("padv.ctx.rq")}</Label>
        <Textarea id="prc-rq" value={rq} maxLength={600} rows={2} disabled={readOnly} onChange={(e) => setRq(e.target.value)} placeholder={p("padv.ctx.rqPlaceholder")} />
      </div>

      <div className="grid gap-4 md:grid-cols-2">
        <div className="grid gap-2">
          <Label htmlFor="prc-iv">{p("padv.ctx.iv")}</Label>
          <ChipList id="prc-iv" values={iv} onChange={setIv} max={25} maxLen={120} placeholder={p("padv.ctx.varPlaceholder")} addLabel={p("padv.ctx.add")} disabled={readOnly} />
        </div>
        <div className="grid gap-2">
          <Label htmlFor="prc-dv">{p("padv.ctx.dv")}</Label>
          <ChipList id="prc-dv" values={dv} onChange={setDv} max={10} maxLen={120} placeholder={p("padv.ctx.varPlaceholder")} addLabel={p("padv.ctx.add")} disabled={readOnly} />
        </div>
      </div>

      <div className="grid gap-4 md:grid-cols-3">
        <div className="grid gap-2">
          <Label>{p("padv.ctx.dataType")}</Label>
          <Select value={dataType || NONE} onValueChange={(v) => setDataType(v === NONE ? "" : (v as DataType))} disabled={readOnly}>
            <SelectTrigger aria-label={p("padv.ctx.dataType")}>
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value={NONE}>{p("padv.ctx.notChosen")}</SelectItem>
              {catalog &&
                Object.entries(catalog.dataTypes).map(([k, v]) => (
                  <SelectItem key={k} value={k}>
                    {isVi ? v.vi : v.en}
                  </SelectItem>
                ))}
            </SelectContent>
          </Select>
        </div>
        <div className="grid gap-2">
          <Label>{p("padv.ctx.dependentType")}</Label>
          <Select value={dependentType || NONE} onValueChange={(v) => setDependentType(v === NONE ? "" : (v as DependentType))} disabled={readOnly}>
            <SelectTrigger aria-label={p("padv.ctx.dependentType")}>
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value={NONE}>{p("padv.ctx.notChosen")}</SelectItem>
              {catalog &&
                Object.entries(catalog.dependentTypes).map(([k, v]) => (
                  <SelectItem key={k} value={k}>
                    {isVi ? v.vi : v.en}
                  </SelectItem>
                ))}
            </SelectContent>
          </Select>
        </div>
        <div className="grid gap-2">
          <Label htmlFor="prc-n">{p("padv.ctx.sampleSize")}</Label>
          <Input id="prc-n" type="number" inputMode="numeric" min={1} value={sampleSize} disabled={readOnly} onChange={(e) => setSampleSize(e.target.value)} aria-invalid={sampleInvalid} />
          {sampleInvalid && <p className="text-xs text-red-600">{p("padv.ctx.sampleInvalid")}</p>}
        </div>
      </div>

      <div className="grid gap-2">
        <div className="flex items-baseline justify-between gap-2">
          <Label>{p("padv.ctx.methods")}</Label>
          <span className="text-xs text-muted-foreground">
            {methods.length}/{MAX_METHODS}
          </span>
        </div>
        {catalogError && <p className="text-sm text-red-600">{p("padv.ctx.catalogFailed")}</p>}
        {!catalog && !catalogError && <p className="text-sm text-muted-foreground">{p("padv.loading")}</p>}
        <div className="space-y-3">
          {groups.map((g) => (
            <div key={g.id}>
              <div className="mb-1 text-xs font-medium text-muted-foreground">{g.label}</div>
              <div className="flex flex-wrap gap-1.5">
                {g.items.map((m) => {
                  const on = methods.includes(m.code)
                  return (
                    <button
                      key={m.code}
                      type="button"
                      aria-pressed={on}
                      disabled={readOnly || (!on && methods.length >= MAX_METHODS)}
                      onClick={() => toggleMethod(m.code)}
                      className={`rounded-full border px-2.5 py-1 text-xs transition-colors disabled:cursor-not-allowed disabled:opacity-50 ${
                        on ? "border-primary bg-primary/10 font-medium text-primary" : "border-input bg-background hover:bg-muted"
                      }`}
                    >
                      {on ? "✓ " : ""}
                      {label(m)}
                    </button>
                  )
                })}
              </div>
            </div>
          ))}
        </div>
      </div>

      <div className="grid gap-2">
        <Label htmlFor="prc-data">{p("padv.ctx.plannedData")}</Label>
        <Textarea id="prc-data" value={plannedData} maxLength={600} rows={2} disabled={readOnly} onChange={(e) => setPlannedData(e.target.value)} placeholder={p("padv.ctx.plannedDataPlaceholder")} />
      </div>

      <div className="grid gap-2">
        <Label htmlFor="prc-kw">{p("padv.ctx.keywords")}</Label>
        <ChipList id="prc-kw" values={keywords} onChange={setKeywords} max={15} maxLen={60} placeholder={p("padv.ctx.keywordPlaceholder")} addLabel={p("padv.ctx.add")} disabled={readOnly} />
      </div>

      {!readOnly && (
        <div className="flex items-center gap-3">
          <Button type="button" onClick={save} disabled={saving || !dirty || sampleInvalid} data-testid="project-research-context-save">
            {saving ? p("padv.ctx.saving") : p("padv.ctx.save")}
          </Button>
          {dirty && !saving && <span className="text-xs text-muted-foreground">{p("padv.ctx.unsaved")}</span>}
        </div>
      )}
    </div>
  )
}
