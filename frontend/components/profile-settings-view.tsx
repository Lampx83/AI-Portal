"use client"

import { useCallback, useEffect, useRef, useState } from "react"
import { useSession } from "next-auth/react"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Textarea } from "@/components/ui/textarea"
import { Badge } from "@/components/ui/badge"
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar"
import { User, Target, Plus, X, CheckCircle2 } from "lucide-react"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { getProfile, getDepartments, patchProfile, type UserProfile, type Department } from "@/lib/api/users"
import { useLanguage } from "@/contexts/language-context"
import { ResearchProfileView, type ResearchProfileSave } from "@/components/research-profile-view"

export type ProfileTab = "personal" | "research"

/** Sự kiện toàn cục để mở hộp Hồ sơ; "research" cuộn tới mục hồ sơ nghiên cứu (dùng từ header, banner nhắc hồ sơ…). */
export const OPEN_PROFILE_DIALOG_EVENT = "open-profile-dialog"
export function openProfileDialog(tab: ProfileTab = "personal") {
  if (typeof window !== "undefined") window.dispatchEvent(new CustomEvent(OPEN_PROFILE_DIALOG_EVENT, { detail: { tab } }))
}

type ProfileSettingsViewProps = { onSaveSuccess?: () => void; initialTab?: ProfileTab }

/** Giá trị sentinel cho "Chưa chọn" - Radix Select không cho phép value="" */
const POSITION_NONE = "__none__"

/** Các lựa chọn cho trường Trình độ (value gửi API giữ tiếng Việt để tương thích backend) */
const POSITION_OPTIONS: { value: string; labelKey: string }[] = [
  { value: POSITION_NONE, labelKey: "profile.positionNone" },
  { value: "Sinh viên", labelKey: "profile.positionStudent" },
  { value: "Cử nhân", labelKey: "profile.positionBachelor" },
  { value: "Thạc sĩ", labelKey: "profile.positionMaster" },
  { value: "Tiến sĩ", labelKey: "profile.positionPhd" },
  { value: "Học viên sau đại học", labelKey: "profile.positionPostgrad" },
  { value: "Giảng viên", labelKey: "profile.positionLecturer" },
  { value: "Phó Giáo sư", labelKey: "profile.positionAssocProf" },
  { value: "Giáo sư", labelKey: "profile.positionProf" },
]

export function ProfileSettingsView({ onSaveSuccess, initialTab }: ProfileSettingsViewProps) {
  const { data: session } = useSession()
  const { t } = useLanguage()
  const researchRef = useRef<HTMLElement>(null)
  const researchSave = useRef<ResearchProfileSave | null>(null)
  const [researchReady, setResearchReady] = useState(false)
  const [saved, setSaved] = useState(false)
  const onResearchReady = useCallback(() => setResearchReady(true), [])
  // Cả hai phần nằm trên một trang cuộn; mở từ "Hồ sơ nghiên cứu" thì cuộn tới mục đó khi dữ liệu đã tải xong.
  useEffect(() => {
    if (initialTab === "research" && researchReady) researchRef.current?.scrollIntoView({ block: "start" })
  }, [initialTab, researchReady])
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [profile, setProfile] = useState<UserProfile | null>(null)
  const [departments, setDepartments] = useState<Department[]>([])
  const [position, setPosition] = useState("")
  const [departmentId, setDepartmentId] = useState<string>("")
  const [intro, setIntro] = useState("")
  const [directions, setDirections] = useState<string[]>([])
  const [newInterest, setNewInterest] = useState("")

  const load = async () => {
    setLoading(true)
    setError(null)
    try {
      const [profileRes, departmentsList] = await Promise.all([getProfile(), getDepartments()])
      setProfile(profileRes.profile)
      setDepartments(departmentsList)
      setPosition(profileRes.profile.position?.trim() || POSITION_NONE)
      setDepartmentId(profileRes.profile.department_id ?? "")
      setIntro(profileRes.profile.intro ?? "")
      setDirections(Array.isArray(profileRes.profile.direction) ? profileRes.profile.direction : [])
    } catch (e) {
      setError((e as Error)?.message ?? t("profile.loadError"))
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    load()
  }, [])

  const addDirection = () => {
    if (newInterest.trim() && !directions.includes(newInterest.trim())) {
      setDirections([...directions, newInterest.trim()])
      setNewInterest("")
    }
  }

  const removeDirection = (interest: string) => {
    setDirections(directions.filter((item) => item !== interest))
  }

  const onSave = async () => {
    if (!profile) return
    setSaving(true)
    setSaved(false)
    setError(null)
    try {
      const body: { position?: string | null; department_id?: string | null; intro?: string | null; direction?: string[] | null; full_name?: string | null } = {
        position: (position === POSITION_NONE || !position?.trim()) ? null : position.trim(),
        department_id: departmentId || null,
        intro: intro.trim() || null,
        direction: directions.length ? directions : null,
      }
      if (profile.full_name !== undefined) body.full_name = profile.full_name?.trim() || null
      const res = await patchProfile(body)
      setProfile(res.profile)
      setPosition(res.profile.position?.trim() || POSITION_NONE)
      setDepartmentId(res.profile.department_id ?? "")
      setIntro(res.profile.intro ?? "")
      setDirections(Array.isArray(res.profile.direction) ? res.profile.direction : [])
      // Một nút lưu cho cả trang: còn lỗi ở phần nghiên cứu thì giữ hộp mở để không mất nội dung vừa nhập.
      const researchError = (await researchSave.current?.()) ?? null
      if (researchError) {
        setError(researchError)
        return
      }
      setSaved(true)
      onSaveSuccess?.()
    } catch (e) {
      setError((e as Error)?.message ?? t("profile.saveError"))
    } finally {
      setSaving(false)
    }
  }

  if (loading) {
    return (
      <div className="p-4 sm:p-6 lg:p-8">
        <p className="text-muted-foreground text-center py-8">{t("profile.loading")}</p>
      </div>
    )
  }

  if (error && !profile) {
    return (
      <div className="p-4 sm:p-6 lg:p-8">
        <div className="rounded-md border border-red-200 bg-red-50 dark:bg-red-950/30 dark:border-red-900 p-4 text-red-800 dark:text-red-200">
          {error}
        </div>
      </div>
    )
  }

  return (
    <div className="p-4 sm:p-6 lg:p-8">
      <div className="max-w-4xl mx-auto space-y-6">
        <div className="flex items-center gap-4 mb-8">
          <Avatar className="w-20 h-20">
            {profile?.sso_provider && (session?.user as { image?: string | null })?.image ? (
              <AvatarImage src={(session?.user as { image?: string | null }).image ?? undefined} alt="Avatar" />
            ) : (
              <AvatarImage src="/placeholder-avatar.jpg" />
            )}
            <AvatarFallback className="text-2xl">
              <User className="w-10 h-10" />
            </AvatarFallback>
          </Avatar>
          <div>
            <h1 className="text-2xl font-bold text-gray-900 dark:text-gray-100">{t("profile.title")}</h1>
            <p className="text-gray-500 dark:text-gray-400">
              {t("profile.subtitle")}
            </p>
          </div>
        </div>

        <div className="space-y-6">
          <Card>
            <CardHeader>
              <CardTitle className="flex items-center gap-2">
                <User className="w-5 h-5" />
                {t("profile.personalInfo")}
              </CardTitle>
            </CardHeader>
            <CardContent className="space-y-4">
              <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                <div className="grid gap-2">
                  <Label htmlFor="name">{t("profile.fullName")}</Label>
                  <Input
                    id="name"
                    value={profile?.full_name ?? ""}
                    onChange={(e) => profile && setProfile({ ...profile, full_name: e.target.value })}
                    placeholder={t("profile.fullNamePlaceholder")}
                  />
                </div>
                <div className="grid gap-2">
                  <Label htmlFor="position">{t("profile.position")}</Label>
                  <Select value={position || POSITION_NONE} onValueChange={setPosition}>
                    <SelectTrigger id="position">
                      <SelectValue placeholder={t("profile.selectPosition")} />
                    </SelectTrigger>
                    <SelectContent>
                      {POSITION_OPTIONS.map((p) => (
                        <SelectItem key={p.value} value={p.value}>
                          {t(p.labelKey)}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
                <div className="grid gap-2">
                  <Label htmlFor="department">{t("profile.department")}</Label>
                  <Select value={departmentId} onValueChange={setDepartmentId}>
                    <SelectTrigger id="department">
                      <SelectValue placeholder={t("profile.selectDepartment")} />
                    </SelectTrigger>
                    <SelectContent>
                      {departments.map((d) => (
                        <SelectItem key={d.id} value={d.id}>
                          {d.name}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
              </div>
              <div className="grid gap-2">
                <Label htmlFor="bio">{t("profile.intro")}</Label>
                <Textarea
                  id="bio"
                  value={intro}
                  onChange={(e) => setIntro(e.target.value)}
                  placeholder={t("profile.introPlaceholder")}
                />
              </div>
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle className="flex items-center gap-2">
                <Target className="w-5 h-5" />
                {t("profile.directions")}
              </CardTitle>
            </CardHeader>
            <CardContent className="space-y-4">
              <div className="flex gap-2">
                <Input
                  value={newInterest}
                  onChange={(e) => setNewInterest(e.target.value)}
                  placeholder={t("profile.addDirectionPlaceholder")}
                  onKeyPress={(e) => e.key === "Enter" && (e.preventDefault(), addDirection())}
                />
                <Button onClick={addDirection} size="icon" variant="outline">
                  <Plus className="w-4 h-4" />
                </Button>
              </div>
              <div className="flex flex-wrap gap-2">
                {directions.map((interest, index) => {
                  const colors = [
                    "bg-blue-100 text-blue-800 dark:bg-blue-900/30 dark:text-blue-300",
                    "bg-green-100 text-green-800 dark:bg-green-900/30 dark:text-green-300",
                    "bg-purple-100 text-purple-800 dark:bg-purple-900/30 dark:text-purple-300",
                    "bg-orange-100 text-orange-800 dark:bg-orange-900/30 dark:text-orange-300",
                    "bg-pink-100 text-pink-800 dark:bg-pink-900/30 dark:text-pink-300",
                    "bg-indigo-100 text-indigo-800 dark:bg-indigo-900/30 dark:text-indigo-300",
                    "bg-teal-100 text-teal-800 dark:bg-teal-900/30 dark:text-teal-300",
                    "bg-red-100 text-red-800 dark:bg-red-900/30 dark:text-red-300",
                  ]
                  const colorClass = colors[index % colors.length]
                  return (
                    <Badge key={index} className={`flex items-center gap-1 ${colorClass}`}>
                      {interest}
                      <Button
                        variant="ghost"
                        size="icon"
                        className="h-4 w-4 hover:bg-black/10 dark:hover:bg-white/10"
                        onClick={() => removeDirection(interest)}
                      >
                        <X className="w-3 h-3" />
                      </Button>
                    </Badge>
                  )
                })}
              </div>
              {directions.length === 0 && (
                <p className="text-sm text-gray-500 dark:text-gray-400 italic">{t("profile.noDirections")}</p>
              )}
            </CardContent>
          </Card>
        </div>

        <section ref={researchRef} aria-labelledby="research-profile-heading" className="space-y-4 border-t pt-6">
          <h2 id="research-profile-heading" className="text-xl font-bold text-gray-900 dark:text-gray-100">
            {t("rprofile.title")}
          </h2>
          <ResearchProfileView embedded saveRef={researchSave} onReady={onResearchReady} />
        </section>

        <div className="sticky bottom-0 z-10 -mx-1 flex flex-wrap items-center justify-end gap-3 border-t bg-background px-1 py-3">
          {error && (
            <p role="alert" className="mr-auto text-sm text-red-700 dark:text-red-300">
              {error}
            </p>
          )}
          {saved && !error && (
            <span className="mr-auto flex items-center gap-1 text-sm text-emerald-700 dark:text-emerald-400">
              <CheckCircle2 className="h-4 w-4" aria-hidden />
              {t("rprofile.saved")}
            </span>
          )}
          <Button className="bg-brand hover:bg-brand/90" onClick={onSave} disabled={saving}>
            {saving ? t("profile.saving") : t("profile.saveChanges")}
          </Button>
        </div>
      </div>
    </div>
  )
}
