"use client"

import dynamic from "next/dynamic"
import Image from "next/image"
import { useState, useEffect, useCallback } from "react"
import { useRouter } from "next/navigation"
import { User, Bell, Settings, HelpCircle, LogOut, Shield, MessageSquare, FileText, LogIn, MessageSquarePlus, Download, Search, UserCog, Heart, Bookmark, CalendarClock, ShieldCheck, Menu } from "lucide-react"
import {
    DropdownMenu,
    DropdownMenuContent,
    DropdownMenuItem,
    DropdownMenuLabel,
    DropdownMenuSeparator,
    DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu"
import { Button } from "@/components/ui/button"
import { ThemeToggle } from "@/components/theme-toggle"
import { signOut } from "next-auth/react"
import { useStableSession } from "@/lib/use-stable-session"
import { GUEST_USER_ID } from "@/lib/chat"
import { Dialog, DialogContent, DialogTitle, DialogDescription } from "@/components/ui/dialog"
import { OPEN_PROFILE_DIALOG_EVENT, openProfileDialog, type ProfileTab } from "@/lib/profile-dialog"
import { FeedbackHubLauncher, useFeedbackHub } from "@/components/feedback-hub-launcher"
import { API_CONFIG } from "@/lib/config"
import { fetchWithTimeout } from "@/lib/fetch-utils"
import { getNotifications } from "@/lib/api/notifications"

import { useActiveProject } from "@/contexts/active-project-context"
import { useLanguage } from "@/contexts/language-context"
import { useBranding } from "@/contexts/branding-context"
import { usePathname } from "next/navigation"
import { getDesktopBridge } from "@/lib/desktop-bridge"

// Nội dung các hộp thoại chỉ tải khi người dùng mở (Dialog chỉ dựng nội dung lúc open).
const ProfileSettingsView = dynamic(() => import("@/components/profile-settings-view").then((m) => m.ProfileSettingsView), { ssr: false })
const NotificationsView = dynamic(() => import("@/components/notifications-view").then((m) => m.NotificationsView), { ssr: false })
const SystemSettingsView = dynamic(() => import("@/components/system-settings-view").then((m) => m.SystemSettingsView), { ssr: false })
const HelpGuideView = dynamic(() => import("@/components/help-guide-view").then((m) => m.HelpGuideView), { ssr: false })
const FeedbackDialog = dynamic(() => import("@/components/feedback-dialog").then((m) => m.FeedbackDialog), { ssr: false })

/** `onOpenMenu`: có thì điện thoại hiện nút mở menu thay cho thanh dọc bên trái. */
export function Header({ onOpenMenu }: { onOpenMenu?: () => void }) {
    const router = useRouter()
    const { data: session } = useStableSession()
    const { activeProject, setActiveProject } = useActiveProject()
    const { t, locale } = useLanguage()
    const { branding, loaded: brandingLoaded, known: brandingKnown } = useBranding()
    const appShortName = t("app.shortName")
    const nameFromBranding = branding.systemName?.trim()
    const displayName = nameFromBranding || (appShortName && appShortName !== "app.shortName" ? appShortName : "AI Portal")
    // branding.systemSubtitle is free-text admin content with no per-locale storage yet;
    // translate a few known recurring notices client-side rather than showing raw Vietnamese in English mode.
    const KNOWN_SUBTITLE_TRANSLATIONS: Record<string, string> = {
        "Hệ thống đang trong quá trình hoàn thiện": "The system is still being refined",
        "⚠️ Hệ thống đang trong quá trình hoàn thiện": "⚠️ The system is still being refined",
        "Hệ thống đang trong giai đoạn thử nghiệm": "The system is in a testing phase",
        "⚠️ Hệ thống đang trong giai đoạn thử nghiệm": "⚠️ The system is in a testing phase",
        "Hệ thống hỗ trợ nghiên cứu khoa học dựa trên trí tuệ nhân tạo (AI)": "AI-based Scientific Research Support System",
    }
    const rawSubtitle = branding.systemSubtitle?.trim() ?? ""
    const displaySubtitle = locale === "en" ? (KNOWN_SUBTITLE_TRANSLATIONS[rawSubtitle] ?? branding.systemSubtitle) : branding.systemSubtitle
    const [isAdminFromApi, setIsAdminFromApi] = useState<boolean | null>(null)

    // Dialog state
    const [isProfileDialogOpen, setIsProfileDialogOpen] = useState(false)
    const [profileDialogTab, setProfileDialogTab] = useState<ProfileTab>("personal")
    // Mở hộp Hồ sơ từ nơi khác (vd. banner nhắc hồ sơ nghiên cứu) đúng tab được yêu cầu.
    useEffect(() => {
        const onOpen = (e: Event) => {
            const tab = (e as CustomEvent<{ tab?: ProfileTab }>).detail?.tab
            setProfileDialogTab(tab === "research" ? "research" : "personal")
            setIsProfileDialogOpen(true)
        }
        window.addEventListener(OPEN_PROFILE_DIALOG_EVENT, onOpen)
        return () => window.removeEventListener(OPEN_PROFILE_DIALOG_EVENT, onOpen)
    }, [])
    const [isNotificationsDialogOpen, setIsNotificationsDialogOpen] = useState(false)
    const [isSettingsDialogOpen, setIsSettingsDialogOpen] = useState(false)
    const [isHelpDialogOpen, setIsHelpDialogOpen] = useState(false)
    const [isFeedbackDialogOpen, setIsFeedbackDialogOpen] = useState(false)
    // Có Feedback Hub (cấu hình ở Admin → Cài đặt) thì dùng hộp góp ý của hub thay cho hộp góp ý cũ.
    const feedbackHub = useFeedbackHub()
    /** Đang chạy trong ứng dụng máy tính thì không hiện nút «Tải ứng dụng». */
    const [inDesktopApp, setInDesktopApp] = useState(false)
    useEffect(() => { setInDesktopApp(!!getDesktopBridge()) }, [])
    const pathname = usePathname()
    const currentAssistantAlias = pathname?.match(/^\/assistants\/([^/?]+)/)?.[1] ?? null
    const isGuest = !!(session?.user && (session.user as { id?: string }).id === GUEST_USER_ID)

    // Số thông báo chưa đọc (vd nhắc hạn giai đoạn vòng đời): chấm đỏ trên ảnh đại diện + số ở mục «Thông báo».
    const [unreadCount, setUnreadCount] = useState(0)
    const sessionUserId = (session?.user as { id?: string } | undefined)?.id
    const refreshUnread = useCallback(() => {
        if (!sessionUserId || sessionUserId === GUEST_USER_ID) {
            setUnreadCount(0)
            return
        }
        getNotifications({ unreadOnly: true, limit: 20 })
            .then((list) => setUnreadCount(list.length))
            .catch(() => {})
    }, [sessionUserId])
    useEffect(() => {
        const id = setInterval(refreshUnread, 10 * 60 * 1000)
        return () => clearInterval(id)
    }, [refreshUnread])
    // Lần đầu + mỗi khi đóng hộp Thông báo (đã đánh dấu đọc) thì cập nhật lại.
    useEffect(() => {
        if (!isNotificationsDialogOpen) refreshUnread()
    }, [isNotificationsDialogOpen, refreshUnread])

    // Admin: only show Admin link when API admin-check allows entering the admin page (admin or view-only)
    useEffect(() => {
        if (!session?.user) {
            setIsAdminFromApi(null)
            return
        }
        // Call same origin (proxy to backend in dev) to send session cookie; với basePath gọi đúng /basePath/api/auth/admin-check
        const apiBase = API_CONFIG.baseUrl || ""
        fetchWithTimeout(apiBase ? `${apiBase}/api/auth/admin-check` : "/api/auth/admin-check", {
            credentials: "include",
            timeoutMs: 8000,
        })
            .then((res) => res.json())
            .then((data) => setIsAdminFromApi(!!data?.is_admin || !!data?.can_view_admin))
            .catch(() => setIsAdminFromApi(false))
    }, [session?.user])
    // Only show Admin/Dev link when API confirms (avoid normal users seeing link)
    const canShowAdminLink = isAdminFromApi === true

    const goHome = () => {
        if (activeProject != null) setActiveProject(null)
        router.push("/welcome")
    }
    return (
        <header className="bg-brand text-white shadow-md z-10 w-full min-w-0">
            <div className="px-3 sm:px-6 lg:px-8 w-full min-w-0 max-w-full">
                {/* Điện thoại: khối tên co lại (min-w-0 flex-1) để các nút bên phải không bị đẩy ra ngoài màn hình. */}
                <div className="flex items-center justify-between gap-1 sm:gap-2 h-16">
                    {onOpenMenu && (
                        <Button
                            variant="ghost"
                            size="icon"
                            className="-ml-1 h-10 w-10 shrink-0 rounded-full hover:bg-white/10 sm:hidden"
                            onClick={onOpenMenu}
                            aria-label={t("sidebar.openMenu")}
                            aria-controls="app-sidebar"
                        >
                            <Menu className="h-5 w-5" />
                        </Button>
                    )}
                    <div className="flex min-w-0 flex-1 items-center space-x-2 sm:space-x-4 cursor-pointer hover:opacity-90 transition-opacity" onClick={goHome} title={t("nav.home")}>
                        {!brandingLoaded ? (
                            <div className="w-8 h-8 sm:w-10 sm:h-10 flex-shrink-0" aria-hidden />
                        ) : branding.logoDataUrl ? (
                            <Image src={branding.logoDataUrl} alt="" width={40} height={40} className="h-8 w-8 shrink-0 object-contain sm:h-10 sm:w-10" unoptimized />
                        ) : (
                            <Image src="/NEU.svg" alt="Logo" width={40} height={40} className="h-8 w-8 shrink-0 sm:h-10 sm:w-10" />
                        )}
                        <div className="flex flex-col leading-tight min-w-0 flex-1 overflow-hidden">
                            {/* Tên hệ thống không phải h1: mỗi trang tự có h1 nói đúng nội dung của mình. */}
                            <p className="text-base sm:text-xl font-bold tracking-tight truncate" title={brandingKnown && displaySubtitle ? `${displayName} — ${displaySubtitle}` : displayName}>
                                {brandingKnown ? displayName : "\u00A0"}
                            </p>
                            <p className="hidden sm:block text-xs text-yellow-200 truncate" title={brandingKnown ? displaySubtitle : undefined}>
                                {brandingKnown ? displaySubtitle : "\u00A0"}

                            </p>
                        </div>
                    </div>

                    <div className="flex shrink-0 items-center space-x-0.5 sm:space-x-2">
                        {!inDesktopApp && !branding.hideDesktopDownload && (
                            <Button
                                variant="ghost"
                                size="icon"
                                className="hidden sm:inline-flex h-10 w-10 rounded-full hover:bg-white/10"
                                onClick={() => router.push("/tai-ung-dung")}
                                title={t("desktopDownload.navLabel")}
                                aria-label={t("desktopDownload.navLabel")}
                            >
                                <Download className="h-5 w-5" />
                            </Button>
                        )}
                        {!branding.hideUserGuide && (
                        <Button
                            variant="ghost"
                            size="icon"
                            className="h-10 w-10 rounded-full hover:bg-white/10"
                            onClick={() => window.open(`${process.env.NEXT_PUBLIC_BASE_PATH || ""}/huong-dan.html`, "_blank", "noopener,noreferrer")}
                            title={t("header.help")}
                            aria-label={t("header.help")}
                        >
                            <HelpCircle className="h-5 w-5" />
                        </Button>
                        )}
                        {session?.user && feedbackHub?.enabled && <FeedbackHubLauncher cfg={feedbackHub} />}
                        {session?.user && feedbackHub && !feedbackHub.enabled && (
                            <Button
                                variant="ghost"
                                size="icon"
                                className="h-10 w-10 rounded-full hover:bg-white/10"
                                onClick={() => setIsFeedbackDialogOpen(true)}
                                title={t("header.feedback")}
                                aria-label={t("header.feedback")}
                            >
                                <MessageSquarePlus className="h-5 w-5" />
                            </Button>
                        )}
                        <ThemeToggle />
                        {session?.user ? (
                            <DropdownMenu>
                                <DropdownMenuTrigger asChild>
                                    <Button variant="ghost" size="icon" className="relative h-10 w-10 rounded-full hover:bg-white/10">
                                        {session.user.image ? (
                                            <Image
                                                src={session.user.image}
                                                alt="Avatar"
                                                width={35}
                                                height={35}
                                                className="rounded-full object-cover"
                                            />
                                        ) : (
                                            <User className="h-8 w-8" />
                                        )}
                                        {!isGuest && unreadCount > 0 && !branding?.hideMenuNotifications && (
                                            <span
                                                className="absolute right-0.5 top-0.5 h-3 w-3 rounded-full border-2 border-brand bg-red-500"
                                                aria-label={t("header.unreadNotifications").replace("{n}", String(unreadCount))}
                                            />
                                        )}
                                    </Button>
                                </DropdownMenuTrigger>
                                <DropdownMenuContent className="w-56" align="end" forceMount>
                                    <DropdownMenuLabel className="font-normal">
                                        <div className="flex flex-col space-y-1">
                                            <p className="text-sm font-medium leading-none">{session.user.name || (isGuest ? "" : session.user.email) || "User"}</p>
                                            {!isGuest && session.user.email && <p className="text-xs leading-none text-muted-foreground">{session.user.email}</p>}
                                        </div>
                                    </DropdownMenuLabel>
                                    <DropdownMenuSeparator />
                                    {!branding?.hideMenuProfile && (
                                    <DropdownMenuItem onClick={() => openProfileDialog("personal")}>
                                        <User className="mr-2 h-4 w-4" />
                                        <span>{t("header.profile")}</span>
                                    </DropdownMenuItem>
                                    )}
                                    {!isGuest && !branding?.hideMenuNotifications && (
                                    <DropdownMenuItem onClick={() => setIsNotificationsDialogOpen(true)}>
                                        <Bell className="mr-2 h-4 w-4" />
                                        <span>{t("header.notifications")}</span>
                                        {unreadCount > 0 && (
                                            <span className="ml-auto rounded-full bg-red-500 px-1.5 py-0.5 text-[10px] font-semibold leading-none text-white tabular-nums">
                                                {unreadCount > 9 ? "9+" : unreadCount}
                                            </span>
                                        )}
                                    </DropdownMenuItem>
                                    )}
                                    {!isGuest && (
                                        <>
                                            <DropdownMenuSeparator />
                                            <DropdownMenuLabel className="text-xs font-normal text-muted-foreground">{t("pnav.group")}</DropdownMenuLabel>
                                            <DropdownMenuItem onClick={() => router.push("/literature")}>
                                                <Search className="mr-2 h-4 w-4" />
                                                <span>{t("pnav.literature")}</span>
                                            </DropdownMenuItem>
                                            <DropdownMenuItem onClick={() => openProfileDialog("research")}>
                                                <UserCog className="mr-2 h-4 w-4" />
                                                <span>{t("pnav.researchProfile")}</span>
                                            </DropdownMenuItem>
                                            <DropdownMenuItem onClick={() => router.push("/interests")}>
                                                <Heart className="mr-2 h-4 w-4" />
                                                <span>{t("pnav.interests")}</span>
                                            </DropdownMenuItem>
                                            <DropdownMenuItem onClick={() => router.push("/saved-papers")}>
                                                <Bookmark className="mr-2 h-4 w-4" />
                                                <span>{t("pnav.savedPapers")}</span>
                                            </DropdownMenuItem>
                                            <DropdownMenuItem onClick={() => router.push("/deadlines")}>
                                                <CalendarClock className="mr-2 h-4 w-4" />
                                                <span>{t("pnav.deadlines")}</span>
                                            </DropdownMenuItem>
                                            <DropdownMenuItem onClick={() => router.push("/privacy-data")}>
                                                <ShieldCheck className="mr-2 h-4 w-4" />
                                                <span>{t("pnav.privacyData")}</span>
                                            </DropdownMenuItem>
                                            <DropdownMenuSeparator />
                                        </>
                                    )}
                                    {!isGuest && !branding?.hideMenuSettings && (
                                    <DropdownMenuItem onClick={() => setIsSettingsDialogOpen(true)}>
                                        <Settings className="mr-2 h-4 w-4" />
                                        <span>{t("header.settings")}</span>
                                    </DropdownMenuItem>
                                    )}
                                    {canShowAdminLink && (!branding?.hideMenuAdmin || !branding?.hideMenuDevDocs) && (
                                        <>
                                            <DropdownMenuSeparator />
                                            {!branding?.hideMenuAdmin && (
                                            <DropdownMenuItem
                                                onClick={() => {
                                                    const basePath = (typeof process.env.NEXT_PUBLIC_BASE_PATH === "string" ? process.env.NEXT_PUBLIC_BASE_PATH : "").replace(/\/+$/, "") || ""
                                                    window.open(basePath ? `${basePath}/admin` : "/admin", "_blank", "noopener,noreferrer")
                                                }}
                                            >
                                                <Shield className="mr-2 h-4 w-4 text-primary" />
                                                <span className="font-semibold text-primary">{t("header.adminPage")}</span>
                                            </DropdownMenuItem>
                                            )}
                                            {!branding?.hideMenuDevDocs && (
                                            <DropdownMenuItem
                                                onClick={() => router.push("/devs/docs")}
                                            >
                                                <FileText className="mr-2 h-4 w-4 text-primary" />
                                                <span className="font-semibold text-primary">{t("header.devDocs")}</span>
                                            </DropdownMenuItem>
                                            )}
                                        </>
                                    )}
                                    <DropdownMenuSeparator />
                                    <DropdownMenuItem onClick={() => {
                                        const basePath = (typeof process.env.NEXT_PUBLIC_BASE_PATH === "string" ? process.env.NEXT_PUBLIC_BASE_PATH : "").replace(/\/+$/, "") || ""
                                        const loginPath = basePath ? `${basePath}/login` : "/login"
                                        const callbackUrl = typeof window !== "undefined" ? `${window.location.origin}${loginPath}` : loginPath
                                        signOut({ callbackUrl })
                                    }}>
                                        <LogOut className="mr-2 h-4 w-4" />
                                        <span>{t("header.logout")}</span>
                                    </DropdownMenuItem>
                                </DropdownMenuContent>
                            </DropdownMenu>
                        ) : !branding?.hideLoginButtonOnHeader ? (
                            <Button
                                size="sm"
                                className="h-11 px-2 rounded-full bg-brand hover:bg-brand/90 text-white font-medium sm:h-9 sm:px-3"
                                onClick={() => router.push("/login")}
                                title={t("header.login")}
                            >
                                <LogIn className="mr-1.5 hidden h-4 w-4 sm:block" />
                                {t("header.login")}
                            </Button>
                        ) : null
                        }
                    </div>
                </div>
            </div>

            {/* Dialogs */}
            <Dialog open={isProfileDialogOpen} onOpenChange={setIsProfileDialogOpen}>
                <DialogContent className="sm:max-w-4xl max-h-[90dvh] flex flex-col overflow-hidden justify-start" aria-describedby="profile-dialog-desc">
                    <DialogTitle className="sr-only">{t("header.profile")}</DialogTitle>
                    <DialogDescription id="profile-dialog-desc" className="sr-only">{t("header.profile")}</DialogDescription>
                    <div className="flex-1 min-h-0 overflow-y-auto overscroll-contain">
                        <ProfileSettingsView initialTab={profileDialogTab} onSaveSuccess={() => setIsProfileDialogOpen(false)} />
                    </div>
                </DialogContent>
            </Dialog>

            <Dialog open={isNotificationsDialogOpen} onOpenChange={setIsNotificationsDialogOpen}>
                <DialogContent className="sm:max-w-2xl max-h-[85vh] flex flex-col overflow-hidden" aria-describedby="notifications-dialog-desc">
                    <DialogTitle className="sr-only">{t("header.notifications")}</DialogTitle>
                    <DialogDescription id="notifications-dialog-desc" className="sr-only">{t("header.notifications")}</DialogDescription>
                    <div className="flex-1 min-h-0 overflow-y-auto py-4">
                        <NotificationsView onNavigate={() => setIsNotificationsDialogOpen(false)} />
                    </div>
                </DialogContent>
            </Dialog>

            <Dialog open={isSettingsDialogOpen} onOpenChange={setIsSettingsDialogOpen}>
                <DialogContent className="sm:max-w-4xl max-h-[90dvh] h-[80vh] flex flex-col overflow-hidden" aria-describedby="settings-dialog-desc">
                    <DialogTitle className="sr-only">{t("header.settings")}</DialogTitle>
                    <DialogDescription id="settings-dialog-desc" className="sr-only">{t("header.settings")}</DialogDescription>
                    <div className="flex-1 min-h-0 overflow-y-auto overscroll-contain">
                        <SystemSettingsView />
                    </div>
                </DialogContent>
            </Dialog>

            <Dialog open={isHelpDialogOpen} onOpenChange={setIsHelpDialogOpen}>
                <DialogContent className="sm:max-w-4xl max-h-[90dvh] h-[80vh] flex flex-col overflow-hidden" aria-describedby="help-dialog-desc">
                    <DialogTitle className="sr-only">{t("header.help")}</DialogTitle>
                    <DialogDescription id="help-dialog-desc" className="sr-only">{t("header.help")}</DialogDescription>
                    <div className="flex-1 min-h-0 overflow-y-auto overscroll-contain">
                        <HelpGuideView />
                    </div>
                </DialogContent>
            </Dialog>

            <Dialog open={isFeedbackDialogOpen} onOpenChange={setIsFeedbackDialogOpen}>
                <DialogContent className="sm:max-w-lg" aria-describedby="feedback-dialog-desc">
                    <DialogTitle>{t("header.feedback")}</DialogTitle>
                    <DialogDescription id="feedback-dialog-desc" className="sr-only">{t("header.feedback")}</DialogDescription>
                    <div className="pt-2">
                        <FeedbackDialog currentAssistantAlias={currentAssistantAlias} />
                    </div>
                </DialogContent>
            </Dialog>

        </header>
    )
}
