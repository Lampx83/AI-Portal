"use client"

import { useMemo, useState } from "react"
import { ChevronDown, Search, X } from "lucide-react"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { usePadvText, useIsVi } from "@/lib/padv-text"
import { searchMethods } from "@/lib/method-search"
import type { MethodsCatalog } from "@/lib/api/project-context"
import { cn } from "@/lib/utils"

type Method = MethodsCatalog["methods"][number]

interface Props {
  catalog: MethodsCatalog | null
  failed: boolean
  value: string[]
  onChange: (next: string[]) => void
  max: number
  readOnly?: boolean
}

/**
 * Chọn phương pháp dự kiến: trên cùng là những mục đã chọn, dưới là ô tìm và các nhóm thu gọn
 * (mỗi lần mở một nhóm) để không đổ cả danh mục ra màn hình.
 */
export function ProjectMethodPicker({ catalog, failed, value, onChange, max, readOnly = false }: Props) {
  const p = usePadvText()
  const isVi = useIsVi()
  const [query, setQuery] = useState("")
  const [openGroup, setOpenGroup] = useState<string | null>(null)
  const full = value.length >= max

  const name = (m: Method) => (isVi ? m.labelVi : m.labelEn)
  const groupName = (g: string) => catalog?.groups[g]?.[isVi ? "vi" : "en"] ?? g

  const groups = useMemo(() => {
    const out = new Map<string, Method[]>()
    for (const m of catalog?.methods ?? []) out.set(m.group, [...(out.get(m.group) ?? []), m])
    return [...out.entries()]
  }, [catalog])

  const searching = query.trim() !== ""
  const matches = catalog && searching ? searchMethods(catalog.methods, query, (g) => `${catalog.groups[g]?.vi ?? g} ${catalog.groups[g]?.en ?? ""}`) : []

  const toggle = (code: string) => {
    if (value.includes(code)) onChange(value.filter((c) => c !== code))
    else if (!full) onChange([...value, code])
  }

  const chip = (m: Method) => {
    const on = value.includes(m.code)
    return (
      <button
        key={m.code}
        type="button"
        aria-pressed={on}
        disabled={!on && full}
        onClick={() => toggle(m.code)}
        className={cn(
          "rounded-full border px-2.5 py-1 text-xs transition-colors disabled:cursor-not-allowed disabled:opacity-50",
          on ? "border-primary bg-primary/10 font-medium text-primary" : "border-input bg-background hover:bg-muted"
        )}
      >
        {on ? "✓ " : ""}
        {name(m)}
      </button>
    )
  }

  const selected = value.map((code) => ({ code, label: catalog?.methods.find((m) => m.code === code) }))

  return (
    <div className="grid gap-2" data-testid="project-method-picker">
      <div className="flex items-baseline justify-between gap-2">
        <Label htmlFor="prc-method-search">{p("padv.ctx.methods")}</Label>
        <span className="text-xs tabular-nums text-muted-foreground">
          {value.length}/{max}
        </span>
      </div>

      {selected.length > 0 ? (
        <div className="flex flex-wrap gap-1.5">
          {selected.map(({ code, label }) => (
            <span key={code} className="flex items-center gap-1 rounded-full border border-primary bg-primary/10 py-1 pl-2.5 pr-1.5 text-xs font-medium text-primary">
              {label ? name(label) : code}
              {!readOnly && (
                <button type="button" onClick={() => toggle(code)} className="rounded-full p-0.5 hover:bg-primary/20" aria-label={`${label ? name(label) : code} ×`}>
                  <X className="h-3 w-3" />
                </button>
              )}
            </span>
          ))}
        </div>
      ) : (
        <p className="text-sm text-muted-foreground">{p("padv.ctx.methodsNone")}</p>
      )}

      {failed && <p className="text-sm text-red-600">{p("padv.ctx.catalogFailed")}</p>}
      {!catalog && !failed && <p className="text-sm text-muted-foreground">{p("padv.loading")}</p>}

      {catalog && !readOnly && (
        <div className="overflow-hidden rounded-md border border-input">
          <div className="relative border-b border-input">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" aria-hidden="true" />
            <Input
              id="prc-method-search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder={p("padv.ctx.methodsSearch")}
              className="h-10 rounded-none border-0 pl-9 shadow-none focus-visible:ring-1 focus-visible:ring-inset focus-visible:ring-offset-0"
            />
          </div>
          {full && <p className="border-b border-input px-3 py-2 text-xs text-amber-700 dark:text-amber-300">{p("padv.ctx.methodsFull", { max })}</p>}
          {searching ? (
            <div className="flex flex-wrap gap-1.5 p-3" aria-live="polite">
              {matches.length ? matches.map(chip) : <p className="text-sm text-muted-foreground">{p("padv.ctx.methodsNoMatch")}</p>}
            </div>
          ) : (
            <ul className="divide-y divide-input">
              {groups.map(([group, items]) => {
                const open = openGroup === group
                const picked = items.filter((m) => value.includes(m.code)).length
                return (
                  <li key={group}>
                    <button
                      type="button"
                      aria-expanded={open}
                      onClick={() => setOpenGroup(open ? null : group)}
                      className="flex w-full items-center gap-2 px-3 py-2 text-left text-sm hover:bg-muted/60"
                    >
                      <span className={cn("min-w-0 flex-1 truncate", open && "font-medium")}>{groupName(group)}</span>
                      {picked > 0 && <span className="rounded-full bg-primary/10 px-2 text-xs font-medium text-primary">{picked}</span>}
                      <ChevronDown className={cn("h-4 w-4 shrink-0 text-muted-foreground transition-transform", open && "rotate-180")} aria-hidden="true" />
                    </button>
                    {open && <div className="flex flex-wrap gap-1.5 px-3 pb-3 pt-1">{items.map(chip)}</div>}
                  </li>
                )
              })}
            </ul>
          )}
        </div>
      )}
    </div>
  )
}
