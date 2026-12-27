"use client"

/**
 * «Vì sao gợi ý»: mỗi lý do dẫn tới đúng chỗ gây ra nó để người dùng sửa, và bảng liệt kê mọi nguồn đang tạo gợi ý
 * để tắt/bật từng nguồn.
 */
import Link from "next/link"
import { useCallback, useEffect, useState } from "react"
import { Loader2 } from "lucide-react"
import { useLanguage } from "@/contexts/language-context"
import { useToast } from "@/hooks/use-toast"
import { forgetSearchSignal, getSignals, setSignalMuted, setSignalPinned, type PaperMatch, type RecBecause, type SignalEntry, type SignalKind } from "@/lib/api/literature"
import { getProjects } from "@/lib/api/projects"
import { reasonSource } from "@/lib/reason-source"

export type ProjectDialog = "open-project-context" | "open-project-lifecycle"

/** Nơi sửa của những nguồn có trang riêng. Dự án mở hộp chỉnh sửa tại chỗ; câu đã tìm thì chạy lại hoặc xoá. */
const SOURCE_PAGE: Partial<Record<SignalKind, string>> = {
  writing: "/tools/writium",
  saved: "/saved-papers",
  interest: "/interests",
  map: "/tools/bibliomap",
  work: "/research-profile",
}

const actionClass = "text-primary underline underline-offset-2 hover:no-underline disabled:opacity-50"
const chipClass = "rounded-full bg-primary/10 px-2 py-0.5 text-xs text-primary"
const editableChipClass = `${chipClass} underline decoration-dotted underline-offset-2 hover:bg-primary/20`

const put = (s: string, name: string, value: string) => s.split(`{${name}}`).join(value)
const short = (label: string) => (label.length > 70 ? `${label.slice(0, 70)}…` : label)

function useOpenProject() {
  const { t } = useLanguage()
  const { toast } = useToast()
  return useCallback(
    async (event: ProjectDialog, projectId: string) => {
      const project = (await getProjects().catch(() => [])).find((p) => String(p.id) === projectId)
      // Hộp chỉnh sửa do khung bảng điều khiển giữ; trang chỉ phát sự kiện kèm dự án.
      if (project) window.dispatchEvent(new CustomEvent(event, { detail: project }))
      else toast({ title: t("lit.src.noProject"), variant: "destructive" })
    },
    [t, toast]
  )
}

export function MatchText({ match }: { match: PaperMatch }) {
  const { t } = useLanguage()
  return <>{put(t(match.inTitle ? "lit.match.title" : "lit.match.abstract"), "terms", match.terms.map((x) => `«${x}»`).join(", "))}</>
}

/** Lý do xếp hạng; lý do nào do dữ liệu của người dùng gây ra thì bấm vào là tới chỗ sửa. */
export function ReasonChips({ reasons, projectId }: { reasons: string[]; projectId?: string }) {
  const { t } = useLanguage()
  const openProject = useOpenProject()
  if (!reasons.length) return null
  return (
    <div className="flex flex-wrap items-center gap-1.5" aria-label={t("lit.why")}>
      {reasons.map((r) => {
        const source = reasonSource(r)
        const page = source === "interest" ? "/interests" : source === "profile" ? "/research-profile" : null
        if (page)
          return (
            <Link key={r} href={page} className={editableChipClass} title={t("lit.reason.edit")}>
              {r}
            </Link>
          )
        if (projectId && (source === "projectContext" || source === "lifecycle"))
          return (
            <button key={r} type="button" className={editableChipClass} title={t("lit.reason.edit")} onClick={() => void openProject(source === "lifecycle" ? "open-project-lifecycle" : "open-project-context", projectId)}>
              {r}
            </button>
          )
        return (
          <span key={r} className={chipClass}>
            {r}
          </span>
        )
      })}
    </div>
  )
}

function SourceLink({ kind, sourceRef, label, onSearch }: { kind: SignalKind; sourceRef: string; label: string; onSearch: (query: string) => void }) {
  const { t } = useLanguage()
  const openProject = useOpenProject()
  const text = t(`lit.src.open.${kind}`)
  const page = SOURCE_PAGE[kind]
  if (page)
    return (
      <Link href={page} className={actionClass}>
        {text}
      </Link>
    )
  return (
    <button type="button" className={actionClass} onClick={() => (kind === "project" ? void openProject("open-project-context", sourceRef) : onSearch(label))}>
      {text}
    </button>
  )
}

/** Tắt/bật một nguồn, xoá một câu đã tìm. onChanged báo cho trang để lấy lại gợi ý. */
export function useSignalActions(onChanged: (id: string, hidden: boolean) => void) {
  const { t } = useLanguage()
  const { toast } = useToast()
  const [busy, setBusy] = useState<string | null>(null)
  const act = async (id: string, hidden: boolean, call: () => Promise<unknown>, done: string) => {
    setBusy(id)
    try {
      await call()
      toast({ title: t(done) })
      onChanged(id, hidden)
    } catch (e) {
      // 409: đã đủ số mục ghim.
      toast({ title: t((e as { status?: number }).status === 409 ? "lit.src.pinLimit" : "lit.src.failed"), variant: "destructive" })
    } finally {
      setBusy(null)
    }
  }
  return {
    busy,
    setMuted: (id: string, label: string, muted: boolean) => act(id, muted, () => setSignalMuted({ id, label, muted }), muted ? "lit.src.mutedToast" : "lit.src.unmutedToast"),
    setPinned: (id: string, label: string, pinned: boolean) => act(id, false, () => setSignalPinned({ id, label, pinned }), pinned ? "lit.src.pinnedToast" : "lit.src.unpinnedToast"),
    forget: (id: string, sourceRef: string) => act(id, true, () => forgetSearchSignal(sourceRef), "lit.src.forgetToast"),
  }
}

type Actions = ReturnType<typeof useSignalActions>

/** Dưới mỗi bài gợi ý: nguồn nào gây ra, khớp chữ gì, và hai cách thay đổi. */
export function RecommendationWhy({ because, match, actions, onSearch }: { because: RecBecause; match?: PaperMatch; actions: Actions; onSearch: (query: string) => void }) {
  const { t } = useLanguage()
  const id = `${because.kind}:${because.ref}`
  return (
    <div className="space-y-1 rounded-md border border-primary/20 bg-primary/5 px-2.5 py-1.5 text-xs">
      <p>
        <span className="font-semibold">{t("lit.why")}: </span>
        {because.with ? put(put(t("lit.because.both"), "a", short(because.label)), "b", short(because.with.label)) : put(t(`lit.because.${because.kind}`), "label", short(because.label))}
        {match && (
          <span className="text-muted-foreground">
            {" · "}
            <MatchText match={match} />
          </span>
        )}
      </p>
      {/* Bài khớp cả hai mục ghim: bỏ ghim ở bảng «Nguồn gợi ý», không tắt lẻ từng mục ở đây. */}
      {!because.with && (
        <p className="flex flex-wrap gap-x-3 gap-y-1">
          <SourceLink kind={because.kind} sourceRef={because.ref} label={because.label} onSearch={onSearch} />
          <button type="button" className={actionClass} disabled={actions.busy === id} onClick={() => void actions.setMuted(id, because.label, true)}>
            {t("lit.src.mute")}
          </button>
        </p>
      )}
    </div>
  )
}

/** Bảng «Nguồn gợi ý». refreshKey đổi thì tải lại. */
export function SuggestionSources({ projectId, refreshKey, actions, onSearch }: { projectId?: string; refreshKey: number; actions: Actions; onSearch: (query: string) => void }) {
  const { t } = useLanguage()
  const [signals, setSignals] = useState<SignalEntry[] | null>(null)
  const [failed, setFailed] = useState(false)

  useEffect(() => {
    let off = false
    setFailed(false)
    getSignals(projectId)
      .then((r) => !off && setSignals(r.signals))
      .catch(() => !off && setFailed(true))
    return () => {
      off = true
    }
  }, [projectId, refreshKey])

  return (
    <div className="space-y-2 rounded-md border p-3 text-sm">
      <p className="text-xs text-muted-foreground">{t("lit.src.panelHelp")}</p>
      {failed && (
        <p role="alert" className="text-destructive">
          {t("lit.src.loadFailed")}
        </p>
      )}
      {!failed && !signals && (
        <p role="status" className="flex items-center gap-2 text-muted-foreground">
          <Loader2 className="h-4 w-4 animate-spin" aria-hidden />
          {t("common.loading")}
        </p>
      )}
      {signals?.length === 0 && <p className="text-muted-foreground">{t("lit.src.empty")}</p>}
      <ul className="max-h-80 divide-y overflow-y-auto">
        {signals?.map((s) => (
          <li key={s.id} className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 py-1.5">
            <span className={s.muted ? "min-w-0 text-muted-foreground line-through" : "min-w-0"}>
              {put(t(`lit.because.${s.kind}`), "label", short(s.label))}
              {(s.muted || s.pinned || s.used) && (
                <span className="ml-2 inline-block rounded-full border px-1.5 text-[11px] text-muted-foreground">{t(s.muted ? "lit.src.muted" : s.inactive ? "lit.src.pinnedInactive" : s.pinned ? "lit.src.pinned" : "lit.src.used")}</span>
              )}
            </span>
            <span className="flex flex-wrap gap-x-3 text-xs">
              {!s.muted && <SourceLink kind={s.kind} sourceRef={s.ref} label={s.label} onSearch={onSearch} />}
              {!s.muted && (
                <button type="button" className={actionClass} disabled={actions.busy === s.id} onClick={() => void actions.setPinned(s.id, s.label, !s.pinned)}>
                  {t(s.pinned ? "lit.src.unpin" : "lit.src.pin")}
                </button>
              )}
              <button type="button" className={actionClass} disabled={actions.busy === s.id} onClick={() => void actions.setMuted(s.id, s.label, !s.muted)}>
                {t(s.muted ? "lit.src.unmute" : "lit.src.mute")}
              </button>
              {s.kind === "search" && !s.muted && (
                <button type="button" className={actionClass} disabled={actions.busy === s.id} onClick={() => void actions.forget(s.id, s.ref)}>
                  {t("lit.src.forget")}
                </button>
              )}
            </span>
          </li>
        ))}
      </ul>
    </div>
  )
}
