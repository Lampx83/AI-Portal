"use client"

import { useState, useEffect, useMemo, useRef } from "react"
import { useRouter } from "next/navigation"
import { useSession } from "next-auth/react"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog"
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
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Textarea } from "@/components/ui/textarea"
import { X, Trash2, ChevronDown } from "lucide-react"
import { Tabs, TabsList, TabsTrigger, TabsContent } from "@/components/ui/tabs"
import { ProjectLifecyclePanel } from "@/components/project-lifecycle-panel"
import { ProjectMembersPanel, type MemberDraft } from "@/components/project-members-panel"
import { ProjectFilesPanel } from "@/components/project-files-panel"
import { ProjectActivityPanel } from "@/components/project-activity-panel"
import { ProjectResearchContext } from "@/components/project-research-context"
import { ProjectAdvicePanel } from "@/components/project-advice-panel"
import { usePadvText } from "@/lib/padv-text"
import { useTeamText } from "@/lib/team-text"
import { normalizeLifecycle } from "@/lib/project-lifecycle"
import { applySaved, buildProjectPatch, contextToForm, createAutosaver, type Autosaver, type ProjectDraft, type ProjectPatch, type SaveState } from "@/lib/project-autosave"
import { PROJECT_ICON_LIST, getProjectIcon, type ProjectIconName } from "@/lib/project-icons"
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover"
import { useToast } from "@/hooks/use-toast"
import { useLanguage } from "@/contexts/language-context"
import type { Project } from "@/types"
import { patchProject, deleteProject, getProjects } from "@/lib/api/projects"

interface EditProjectDialogProps {
  isOpen: boolean
  onOpenChange: (isOpen: boolean) => void
  project: Project | null
  onDelete?: (project: Project) => void
  onSuccess?: () => void
  /** Tab mở khi hộp thoại bật lên (mặc định: thông tin dự án) */
  initialTab?: DialogTab
}

type DialogTab = "info" | "lifecycle" | "context" | "members" | "files" | "activity"
const TAB_VALUES: DialogTab[] = ["info", "lifecycle", "context", "members", "files", "activity"]

const AUTOSAVE_DELAY_MS = 800

type Role = "owner" | "editor" | "viewer"
type Draft = Omit<ProjectDraft, "members"> & { members: MemberDraft[] }

/** Một lần mở hộp thoại: bản đã lưu, bản đang sửa và hàng đợi tự lưu của đúng dự án đó. */
interface EditSession {
  id: string
  role: Role
  base: ProjectDraft
  draft: Draft
  changed: boolean
  saver: Autosaver
}

const roleOf = (p: Project | null): Role => p?.my_role ?? (p?.is_shared ? "viewer" : "owner")

function draftFromProject(p: Project | null): Draft {
  return {
    name: p?.name ?? "",
    description: p?.description ?? "",
    tags: p?.tags ?? [],
    icon: p?.icon?.trim() || "FolderKanban",
    members: p?.members?.length
      ? p.members.map((m) => ({ email: m.email, role: m.role, display_name: m.display_name, has_account: m.has_account }))
      : (p?.team_members ?? []).map((e) => ({ email: e.toLowerCase(), role: "viewer" as const })),
    lifecycle: normalizeLifecycle(p?.lifecycle),
    context: contextToForm(p?.research_context),
  }
}

export function EditProjectDialog({ isOpen, onOpenChange, project, onDelete, onSuccess, initialTab = "info" }: EditProjectDialogProps) {
  const { t } = useLanguage()
  const tt = useTeamText()
  const pt = usePadvText()
  const { data: session } = useSession()
  const currentEmail = String((session?.user as { email?: string | null } | undefined)?.email ?? "").toLowerCase()
  const router = useRouter()
  const { toast } = useToast()
  const [form, setForm] = useState<Draft>(() => draftFromProject(null))
  const [live, setLive] = useState<Project | null>(null)
  const [loaded, setLoaded] = useState(false)
  const [loadFailed, setLoadFailed] = useState(false)
  const [saveState, setSaveState] = useState<SaveState>("idle")
  const [saveError, setSaveError] = useState("")
  const [closing, setClosing] = useState(false)
  const [discardOpen, setDiscardOpen] = useState(false)
  const [activityVersion, setActivityVersion] = useState(0)
  const [ctxVersion, setCtxVersion] = useState(0)
  const [newTag, setNewTag] = useState("")
  const [tab, setTab] = useState<DialogTab>("info")
  const [deleting, setDeleting] = useState(false)
  const [deleteConfirmOpen, setDeleteConfirmOpen] = useState(false)
  const sessionRef = useRef<EditSession | null>(null)
  const closingRef = useRef(false)
  const onSuccessRef = useRef(onSuccess)
  onSuccessRef.current = onSuccess

  const projectId = project?.id != null ? String(project.id) : ""

  // Mỗi lần mở: tải bản mới nhất (người khác trong nhóm có thể vừa sửa) rồi mới cho sửa.
  useEffect(() => {
    if (!isOpen || !projectId || !project) return
    let alive = true
    setLoaded(false)
    setLoadFailed(false)
    setSaveState("idle")
    setSaveError("")
    setNewTag("")
    setDiscardOpen(false)
    setLive(project)

    const start = (p: Project, failed: boolean) => {
      if (!alive) return
      const draft = draftFromProject(p)
      const s: EditSession = { id: projectId, role: roleOf(p), base: draft, draft, changed: false, saver: null as unknown as Autosaver }
      s.saver = createAutosaver<ProjectPatch>({
        delayMs: AUTOSAVE_DELAY_MS,
        next: () => {
          const sent = s.draft
          const patch = buildProjectPatch(s.base, sent, s.role)
          return patch ? { patch, commit: () => void (s.base = applySaved(s.base, sent, patch)) } : null
        },
        send: async (patch) => {
          const saved = (await patchProject(s.id, patch)) as unknown as Project
          s.changed = true
          if (sessionRef.current !== s) return
          setLive((prev) => ({ ...(prev ?? p), ...saved }))
          if (patch.members) {
            // Chỉ lấy thêm tên hiển thị; không ghi đè nội dung đang gõ bằng bản server trả về.
            s.draft = {
              ...s.draft,
              members: s.draft.members.map((m) => {
                const f = saved.members?.find((x) => x.email === m.email)
                return f ? { ...m, display_name: f.display_name, has_account: f.has_account } : m
              }),
            }
            setForm(s.draft)
          }
          if (patch.research_context_patch || patch.lifecycle) setCtxVersion((v) => v + 1)
          if (patch.members || patch.lifecycle) setActivityVersion((v) => v + 1)
        },
        onState: (state, error) => {
          if (sessionRef.current !== s) return
          setSaveState(state)
          setSaveError(error?.message ?? "")
        },
      })
      sessionRef.current = s
      setLive(p)
      setForm(draft)
      setLoadFailed(failed)
      setLoaded(true)
    }

    getProjects()
      .then((list) => {
        const fresh = list.find((p) => String(p.id) === projectId)
        start((fresh ? { ...project, ...fresh } : project) as Project, !fresh)
      })
      .catch(() => start(project, true))

    return () => {
      alive = false
      const s = sessionRef.current
      if (!s) return
      // Hộp thoại bị đóng từ bên ngoài: vẫn lưu nốt phần đang chờ.
      sessionRef.current = null
      void s.saver.flush().then(() => s.changed && onSuccessRef.current?.())
      s.saver.dispose()
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isOpen, projectId])

  useEffect(() => {
    if (isOpen) setTab(initialTab)
  }, [isOpen, initialTab])

  // Đóng/tải lại trang khi còn phần chưa lưu: lưu ngay và nhắc người dùng.
  useEffect(() => {
    if (!isOpen) return
    const warn = (e: BeforeUnloadEvent) => {
      const s = sessionRef.current
      if (!s || !buildProjectPatch(s.base, s.draft, s.role)) return
      void s.saver.flush()
      e.preventDefault()
      e.returnValue = ""
    }
    window.addEventListener("beforeunload", warn)
    return () => window.removeEventListener("beforeunload", warn)
  }, [isOpen])

  const update = (change: Partial<Draft>) => {
    const s = sessionRef.current
    if (!s) return
    s.draft = { ...s.draft, ...change }
    setForm(s.draft)
    s.saver.schedule()
  }

  const cur = live && String(live.id) === projectId ? live : project
  const ready = loaded && String(live?.id) === projectId
  const myRole = roleOf(cur)
  const isOwner = myRole === "owner"
  const canEditContent = myRole === "owner" || myRole === "editor"
  const members = form.members
  const tags = form.tags
  const icon = form.icon as ProjectIconName
  const assignees = useMemo(() => {
    const list: { email: string; label: string }[] = []
    const ownerEmail = (cur?.owner_email ?? (isOwner ? currentEmail : "")) || ""
    if (ownerEmail) list.push({ email: ownerEmail.toLowerCase(), label: cur?.owner_display_name || ownerEmail })
    for (const m of members) list.push({ email: m.email, label: m.display_name || m.email })
    return list
  }, [cur, members, isOwner, currentEmail])

  /** Tải lại dự án sau khi tải/đổi tên/xoá tệp để danh sách hiển thị tên gốc, thư mục, người tải. */
  const reloadProject = async () => {
    if (!project) return
    const s = sessionRef.current
    if (s) s.changed = true
    try {
      const list = await getProjects()
      const fresh = list.find((p) => String(p.id) === String(project.id))
      if (fresh) setLive({ ...project, ...fresh } as Project)
      setActivityVersion((v) => v + 1)
    } catch {
      /* giữ nguyên dữ liệu hiện có */
    }
  }

  const addTag = () => {
    const tag = newTag.trim()
    if (tag && !tags.includes(tag)) {
      update({ tags: [...tags, tag] })
      setNewTag("")
    }
  }

  const removeTag = (tag: string) => update({ tags: tags.filter((x) => x !== tag) })

  const finishClose = () => {
    const s = sessionRef.current
    sessionRef.current = null
    s?.saver.dispose()
    setDiscardOpen(false)
    onOpenChange(false)
    // Tải lại danh sách cả khi mình không sửa gì: lúc mở có thể đã thấy phần người khác vừa lưu.
    if (s) onSuccess?.()
  }

  /** Đóng hộp thoại: lưu nốt phần đang chờ trước; lưu lỗi thì hỏi lại chứ không âm thầm bỏ. */
  const requestClose = async (): Promise<boolean> => {
    if (closingRef.current) return false
    closingRef.current = true
    setClosing(true)
    try {
      // Rời ô đang gõ để chữ chưa bấm «Thêm» (nhãn, biến, việc cần làm) cũng được nhận.
      ;(document.activeElement as HTMLElement | null)?.blur?.()
      await new Promise((r) => setTimeout(r, 0))
      const ok = (await sessionRef.current?.saver.flush()) ?? true
      if (!ok) {
        setDiscardOpen(true)
        return false
      }
      finishClose()
      return true
    } finally {
      closingRef.current = false
      setClosing(false)
    }
  }

  /** Mở công cụ của một giai đoạn: lưu xong rồi chuyển sang /tools/<alias>. */
  const handleOpenTool = async (alias: string) => {
    if (await requestClose()) router.push(`/tools/${encodeURIComponent(alias)}`)
  }

  const handleDeleteClick = () => setDeleteConfirmOpen(true)

  const handleDeleteConfirm = async () => {
    if (!project || typeof project.id !== "string") return
    setDeleteConfirmOpen(false)
    setDeleting(true)
    try {
      await deleteProject(project.id)
      sessionRef.current?.saver.dispose()
      sessionRef.current = null
      onDelete?.(project)
      onOpenChange(false)
      onSuccess?.()
      toast({ title: t("projectEdit.projectDeleted") })
    } catch (e) {
      toast({ title: t("common.error"), description: (e as Error)?.message ?? t("common.deleteFailed"), variant: "destructive" })
    } finally {
      setDeleting(false)
    }
  }

  const statusText = !ready
    ? pt("padv.auto.loading")
    : saveState === "pending" || saveState === "saving"
      ? pt("padv.auto.saving")
      : saveState === "saved"
        ? `✓ ${pt("padv.auto.saved")}`
        : saveState === "error"
          ? `${pt("padv.auto.failed")}${saveError ? `: ${saveError}` : ""}`
          : canEditContent
            ? pt("padv.auto.hint")
            : ""
  const loadingBlock = <p className="py-8 text-center text-sm text-muted-foreground">{pt("padv.auto.loading")}</p>

  if (!project) return null

  return (
    <Dialog open={isOpen} onOpenChange={(open) => (open ? onOpenChange(true) : void requestClose())}>
      <DialogContent className="sm:max-w-[880px] max-h-[90vh] flex flex-col p-0 gap-0">
        <DialogHeader className="px-6 pt-6 pb-2 shrink-0">
          <DialogTitle>{t("projectEdit.title")}</DialogTitle>
        </DialogHeader>
        <Tabs
          value={tab}
          onValueChange={(v) => setTab((TAB_VALUES as string[]).includes(v) ? (v as DialogTab) : "info")}
          className="flex min-h-0 flex-1 flex-col"
        >
        <TabsList className="mx-6 shrink-0">
          <TabsTrigger value="info" className="normal-case" data-testid="edit-project-tab-info">{t("lifecycle.infoTab")}</TabsTrigger>
          <TabsTrigger value="lifecycle" className="normal-case" data-testid="edit-project-tab-lifecycle">{t("lifecycle.tab")}</TabsTrigger>
          <TabsTrigger value="context" className="normal-case" data-testid="edit-project-tab-context">{pt("padv.tab")}</TabsTrigger>
          <TabsTrigger value="members" className="normal-case" data-testid="edit-project-tab-members">{tt("tab.members")}</TabsTrigger>
          <TabsTrigger value="files" className="normal-case" data-testid="edit-project-tab-files">{tt("tab.files")}</TabsTrigger>
          <TabsTrigger value="activity" className="normal-case" data-testid="edit-project-tab-activity">{tt("tab.activity")}</TabsTrigger>
        </TabsList>
        {!isOwner && (
          <p className="mx-6 mt-2 shrink-0 rounded-md border border-amber-200 bg-amber-50 px-3 py-1.5 text-xs text-amber-800 dark:border-amber-900/50 dark:bg-amber-900/20 dark:text-amber-200">
            {myRole === "editor" ? tt("readOnly.editor") : tt("readOnly.viewer")}
          </p>
        )}
        {loadFailed && <p className="mx-6 mt-2 shrink-0 text-xs text-amber-700 dark:text-amber-300">{pt("padv.auto.stale")}</p>}
        <TabsContent value="lifecycle" className="mt-0 min-h-0 flex-1 overflow-y-auto px-6 py-4">
          {!ready ? loadingBlock : (
            <ProjectLifecyclePanel
              value={form.lifecycle}
              onChange={(next) => update({ lifecycle: next })}
              readOnly={!canEditContent}
              onOpenTool={handleOpenTool}
              assignees={assignees}
              currentEmail={currentEmail}
            />
          )}
        </TabsContent>
        <TabsContent value="context" className="mt-0 min-h-0 flex-1 overflow-y-auto px-6 py-4">
          {!ready ? loadingBlock : cur && (
            <div className="space-y-8">
              <ProjectResearchContext
                value={form.context}
                readOnly={!canEditContent}
                onChange={(change) => update({ context: { ...(sessionRef.current?.draft.context ?? form.context), ...change } })}
              />
              <ProjectAdvicePanel projectId={String(cur.id)} refreshKey={ctxVersion} onNavigate={() => void requestClose()} />
            </div>
          )}
        </TabsContent>
        <TabsContent value="members" className="mt-0 min-h-0 flex-1 overflow-y-auto px-6 py-4">
          {!ready ? loadingBlock : (
            <ProjectMembersPanel
              ownerLabel={cur?.owner_display_name || cur?.owner_email || (isOwner ? currentEmail : "—") || "—"}
              ownerEmail={cur?.owner_email ?? (isOwner ? currentEmail : null)}
              members={members}
              onChange={(next) => update({ members: next })}
              canManage={isOwner}
            />
          )}
        </TabsContent>
        <TabsContent value="files" className="mt-0 min-h-0 flex-1 overflow-y-auto px-6 py-4">
          {cur && <ProjectFilesPanel project={{ ...cur, my_role: myRole }} canUpload={canEditContent} currentEmail={currentEmail} onChanged={reloadProject} />}
        </TabsContent>
        <TabsContent value="activity" className="mt-0 min-h-0 flex-1 overflow-y-auto px-6 py-4">
          {cur && <ProjectActivityPanel projectId={String(cur.id)} members={cur.members ?? []} ownerEmail={cur.owner_email ?? (isOwner ? currentEmail : null)} ownerName={cur.owner_display_name} version={activityVersion} />}
        </TabsContent>
        <TabsContent value="info" className="mt-0 min-h-0 flex-1 overflow-y-auto">
        {!ready ? loadingBlock : (
        <div className="grid gap-6 py-4 px-6">
          <div className="grid gap-2">
            <Label htmlFor="edit-title">{t("projectEdit.projectNameLabel")}</Label>
            <Input
              id="edit-title"
              value={form.name}
              disabled={!isOwner}
              onChange={(e) => update({ name: e.target.value })}
              placeholder={t("projectEdit.projectNamePlaceholder")}
            />
            {isOwner && !form.name.trim() && <p className="text-xs text-red-600">{pt("padv.auto.nameEmpty")}</p>}
          </div>
          <div className="grid gap-2">
            <Label htmlFor="edit-description">{t("projectEdit.descriptionLabel")}</Label>
            <Textarea
              id="edit-description"
              value={form.description}
              disabled={!isOwner}
              rows={4}
              onChange={(e) => update({ description: e.target.value })}
              placeholder={t("projectEdit.descriptionPlaceholder")}
            />
          </div>
          <div className="grid gap-2">
            <Label>{t("projectEdit.tagLabel")}</Label>
            <div className="flex flex-wrap items-center gap-2 rounded-md border border-input bg-background px-3 py-2 min-h-10 focus-within:ring-2 focus-within:ring-ring focus-within:ring-offset-2">
              {tags.map((tag) => (
                <div
                  key={tag}
                  className="flex items-center gap-1 bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 px-2.5 py-0.5 rounded-full text-sm shrink-0"
                >
                  <span>{tag}</span>
                  {isOwner && (
                    <button
                      type="button"
                      className="hover:bg-slate-200 dark:hover:bg-slate-700 rounded-full p-0.5"
                      onClick={() => removeTag(tag)}
                      aria-label={t("projectEdit.removeAria").replace("{name}", tag)}
                    >
                      <X className="w-3 h-3" />
                    </button>
                  )}
                </div>
              ))}
              {isOwner && (
                <>
                  <Input
                    value={newTag}
                    onChange={(e) => setNewTag(e.target.value)}
                    placeholder={tags.length === 0 ? t("projectEdit.addTagPlaceholderEmpty") : t("projectEdit.addTagPlaceholder")}
                    onKeyDown={(e) => e.key === "Enter" && (e.preventDefault(), addTag())}
                    onBlur={addTag}
                    className="flex-1 min-w-[120px] border-0 p-0 h-8 shadow-none focus-visible:ring-0 focus-visible:ring-offset-0"
                  />
                  <Button type="button" onClick={addTag} variant="outline" size="sm" className="shrink-0 h-8">
                    {t("projectEdit.addTagButton")}
                  </Button>
                </>
              )}
            </div>
          </div>
          <div className="grid gap-2 w-fit">
            <Label>{t("projectEdit.projectIconLabel")}</Label>
            <Popover>
              <PopoverTrigger asChild>
                <Button
                  type="button"
                  variant="outline"
                  disabled={!isOwner}
                  className="w-full min-w-[140px] justify-start gap-2 h-10 px-3"
                >
                  <div className="flex items-center justify-center w-8 h-8 rounded-lg bg-muted shrink-0">
                    {(() => {
                      const IconComp = getProjectIcon(icon)
                      return <IconComp className="w-4 h-4 text-primary" />
                    })()}
                  </div>
                  <span className="text-sm text-muted-foreground">{t("projectEdit.selectIcon")}</span>
                  <ChevronDown className="h-4 w-4 shrink-0 opacity-50" />
                </Button>
              </PopoverTrigger>
              <PopoverContent className="w-[320px] p-0" align="start">
                <div className="max-h-[300px] overflow-y-auto p-2">
                  <div className="grid grid-cols-8 gap-1">
                    {PROJECT_ICON_LIST.map((name) => {
                      const IconComp = getProjectIcon(name)
                      const sel = icon === name
                      return (
                        <button
                          key={name}
                          type="button"
                          onClick={() => update({ icon: name })}
                          className={`flex items-center justify-center w-9 h-9 rounded-lg transition-colors ${sel ? "border-2 border-primary bg-primary/10 text-primary" : "border border-transparent hover:bg-muted"}`}
                          title={name}
                        >
                          <IconComp className="w-4 h-4" />
                        </button>
                      )
                    })}
                  </div>
                </div>
              </PopoverContent>
            </Popover>
          </div>
        </div>
        )}
        </TabsContent>
        </Tabs>
        <DialogFooter className="flex justify-between sm:flex-row flex-col gap-2 px-6 py-4 border-t shrink-0">
          {isOwner ? (
            <Button
              type="button"
              variant="destructive"
              onClick={handleDeleteClick}
              disabled={deleting}
              className="flex items-center gap-2 order-2 sm:order-1"
            >
              <Trash2 className="w-4 h-4" />
              {deleting ? t("projectEdit.deletingProject") : t("projectEdit.deleteProject")}
            </Button>
          ) : (
            <span />
          )}
          <div className="flex flex-wrap items-center justify-end gap-3 order-1 sm:order-2">
            <span
              role="status"
              data-testid="project-autosave-status"
              className={`text-xs ${saveState === "error" ? "text-red-600" : "text-muted-foreground"}`}
            >
              {statusText}
            </span>
            {saveState === "error" && (
              <Button type="button" variant="outline" size="sm" onClick={() => void sessionRef.current?.saver.flush()}>
                {pt("padv.auto.retry")}
              </Button>
            )}
            <Button type="button" variant="outline" onClick={() => void requestClose()} disabled={closing}>
              {pt("padv.auto.close")}
            </Button>
          </div>
        </DialogFooter>
      </DialogContent>

      <AlertDialog open={discardOpen} onOpenChange={setDiscardOpen}>
        <AlertDialogContent className="max-w-md">
          <AlertDialogHeader>
            <AlertDialogTitle>{pt("padv.auto.discardTitle")}</AlertDialogTitle>
            <AlertDialogDescription>
              {pt("padv.auto.discardText")}
              {saveError ? ` (${saveError})` : ""}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>{pt("padv.auto.stay")}</AlertDialogCancel>
            <AlertDialogAction className="bg-red-600 hover:bg-red-700 focus:ring-red-600" onClick={finishClose}>
              {pt("padv.auto.discard")}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <AlertDialog open={deleteConfirmOpen} onOpenChange={setDeleteConfirmOpen}>
        <AlertDialogContent className="max-w-md">
          <AlertDialogHeader>
            <AlertDialogTitle>{t("projectEdit.deleteConfirmTitle")}</AlertDialogTitle>
            <AlertDialogDescription>
              {t("projectEdit.deleteConfirmDescription").replace("{name}", project?.name ?? "")}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>{t("common.cancel")}</AlertDialogCancel>
            <AlertDialogAction
              className="bg-red-600 hover:bg-red-700 focus:ring-red-600"
              onClick={handleDeleteConfirm}
            >
              {t("common.delete")}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </Dialog>
  )
}
