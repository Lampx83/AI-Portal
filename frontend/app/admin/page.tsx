"use client"

import { useEffect, useState } from "react"
import Image from "next/image"
import Link from "next/link"
import { useRouter, useSearchParams } from "next/navigation"
import { ArrowLeft, Loader2, User } from "lucide-react"
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs"
import { Button } from "@/components/ui/button"
import { ThemeToggle } from "@/components/theme-toggle"
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuLabel,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu"
import { useSession } from "next-auth/react"
import { useLanguage } from "@/contexts/language-context"
import { useAdminReadOnly } from "@/contexts/admin-read-only-context"
import { getAppSettings } from "@/lib/api/admin"
import { OverviewTab } from "@/components/admin/OverviewTab"
import { UsersTab } from "@/components/admin/UsersTab"
import { AgentsTab } from "@/components/admin/AgentsTab"
import { LimitsTab } from "@/components/admin/LimitsTab"
import { DatabaseTab } from "@/components/admin/DatabaseTab"
import { StorageTab } from "@/components/admin/StorageTab"
import { FeedbackTab } from "@/components/admin/FeedbackTab"
import { SettingsTab } from "@/components/admin/SettingsTab"
import { ApplicationsTab } from "@/components/admin/ApplicationsTab"
import { CategoriesTab } from "@/components/admin/CategoriesTab"
import { QdrantTab } from "@/components/admin/QdrantTab"
import { PluginsTab } from "@/components/admin/PluginsTab"
import { PagesTab } from "@/components/admin/PagesTab"
import { UsageStatsTab } from "@/components/admin/UsageStatsTab"
import { ServiceHealthTab } from "@/components/admin/ServiceHealthTab"
import { CentralRegressionTab } from "@/components/admin/CentralRegressionTab"
import { ProfileSyncTab } from "@/components/admin/ProfileSyncTab"
import { ResearchDataTab } from "@/components/admin/ResearchDataTab"
import { LiteratureTab } from "@/components/admin/LiteratureTab"
import { DeadlinesTab } from "@/components/admin/DeadlinesTab"
import { AdminAlertsBadge } from "@/components/admin/AdminAlerts"

const baseTabs = [
  { value: "overview", labelKey: "admin.tabs.overview", icon: "📊" },
  { value: "usage", labelKey: "admin.tabs.usage", icon: "📈" },
  { value: "health", labelKey: "admin.tabs.health", icon: "🩺" },
  { value: "regression", labelKey: "admin.tabs.regression", icon: "🧪" },
  { value: "agents", labelKey: "admin.tabs.agents", icon: "🤖" },
  { value: "tools", labelKey: "admin.tabs.applications", icon: "📱" },
  { value: "categories", labelKey: "admin.tabs.categories", icon: "📂" },
  { value: "limits", labelKey: "admin.tabs.limits", icon: "📬" },
  { value: "users", labelKey: "admin.tabs.users", icon: "👥" },
  { value: "feedback", labelKey: "admin.tabs.feedback", icon: "💬" },
  { value: "database", labelKey: "admin.tabs.database", icon: "🗄️" },
  { value: "storage", labelKey: "admin.tabs.storage", icon: "💾" },
  { value: "plugins", labelKey: "admin.tabs.plugins", icon: "🧩" },
  { value: "qdrant", labelKey: "admin.tabs.qdrant", icon: "🔮" },
  { value: "pages", labelKey: "admin.tabs.pages", icon: "📄" },
  { value: "profilesync", labelKey: "admin.tabs.profileSync", icon: "🪪" },
  { value: "researchdata", labelKey: "admin.tabs.researchData", icon: "🔬" },
  { value: "literature", labelKey: "admin.tabs.literature", icon: "📚" },
  { value: "deadlines", labelKey: "admin.tabs.deadlines", icon: "🗓️" },
  { value: "settings", labelKey: "admin.tabs.settings", icon: "⚙️" },
] as const

/** Tab có khoá, dữ liệu thô hoặc bản sao lưu: người chỉ xem không vào. */
const ADMIN_ONLY_TABS = new Set<string>(["database", "storage", "plugins", "qdrant", "settings"])

export default function AdminPage() {
  const readOnly = useAdminReadOnly()
  const router = useRouter()
  const searchParams = useSearchParams()
  const { data: session } = useSession()
  const { t } = useLanguage()
  const [pluginQdrantEnabled, setPluginQdrantEnabled] = useState(false)
  /** Tab đích khi đang chờ `router.replace` cập nhật URL — giữ highlight tab + hiện loading vùng nội dung */
  const [optimisticTab, setOptimisticTab] = useState<string | null>(null)

  useEffect(() => {
    const onPopState = () => setOptimisticTab(null)
    window.addEventListener("popstate", onPopState)
    return () => window.removeEventListener("popstate", onPopState)
  }, [])

  useEffect(() => {
    getAppSettings().then((s) => setPluginQdrantEnabled(!!s?.plugin_qdrant_enabled)).catch(() => {})
    const onUpdate = () => {
      getAppSettings().then((s) => setPluginQdrantEnabled(!!s?.plugin_qdrant_enabled)).catch(() => {})
    }
    window.addEventListener("plugin-qdrant-updated", onUpdate)
    return () => window.removeEventListener("plugin-qdrant-updated", onUpdate)
  }, [])

  const tabs = baseTabs.filter((tab) => (pluginQdrantEnabled || tab.value !== "qdrant") && !(readOnly && ADMIN_ONLY_TABS.has(tab.value)))

  const validTabValues = tabs.map((tab) => tab.value)
  const tabFromUrl = searchParams.get("tab")
  const activeTab =
    tabFromUrl && (validTabValues as readonly string[]).includes(tabFromUrl) ? tabFromUrl : "overview"

  const tabsValue = optimisticTab ?? activeTab
  const showPanelLoader = optimisticTab !== null && activeTab !== optimisticTab

  useEffect(() => {
    if (optimisticTab === null) return
    if (activeTab !== optimisticTab) return
    let cancelled = false
    const id = requestAnimationFrame(() => {
      requestAnimationFrame(() => {
        if (!cancelled) setOptimisticTab(null)
      })
    })
    return () => {
      cancelled = true
      cancelAnimationFrame(id)
    }
  }, [activeTab, optimisticTab])

  const setActiveTab = (value: string) => {
    if (value === activeTab) {
      setOptimisticTab(null)
      return
    }
    setOptimisticTab(value)
    const params = new URLSearchParams(searchParams.toString())
    params.set("tab", value)
    router.replace(`/admin?${params.toString()}`, { scroll: false })
  }

  // Đồng bộ URL khi đang ở overview nhưng chưa có ?tab (để F5 luôn giữ tab)
  useEffect(() => {
    if (activeTab === "overview" && !searchParams.get("tab")) {
      router.replace("/admin?tab=overview", { scroll: false })
    }
  }, [activeTab, searchParams, router])

  return (
    <div className="w-full h-full min-h-[calc(100vh-2rem)] bg-white dark:bg-slate-900 overflow-hidden flex flex-col">
      <div className="grid grid-cols-[1fr_auto_1fr] items-center gap-2 sm:gap-4 bg-slate-900 text-white px-4 sm:px-6 py-2.5 sm:py-3.5">
        <div>
          <Button variant="ghost" size="sm" className="text-white border border-white/30 bg-white/5 hover:bg-white/15 hover:border-white/50 hover:text-white gap-1.5" asChild>
            <Link href="/">
              <ArrowLeft className="h-4 w-4" />
              <span className="hidden sm:inline">{t("nav.home")}</span>
            </Link>
          </Button>
        </div>
        <div className="text-center min-w-0">
          <h1 className="text-base sm:text-xl font-semibold tracking-tight truncate">
            <span className="sm:hidden">{t("nav.adminShort")}</span>
            <span className="hidden sm:inline">{t("nav.adminTitle")}</span>
          </h1>
        </div>
        <div className="flex justify-end items-center gap-2">
          <AdminAlertsBadge onClick={() => setActiveTab("health")} />
          <ThemeToggle />
          {session?.user && (
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button variant="ghost" size="icon" className="h-10 w-10 rounded-full hover:bg-white/10 text-white border-0">
                  {session.user.image ? (
                    <Image
                      src={session.user.image}
                      alt="Avatar"
                      width={36}
                      height={36}
                      className="rounded-full object-cover"
                    />
                  ) : (
                    <User className="h-5 w-5" />
                  )}
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end" className="w-56">
                <DropdownMenuLabel className="font-normal">
                  <div className="flex flex-col space-y-1">
                    <p className="text-sm font-medium">{session.user.name || "—"}</p>
                    <p className="text-xs text-muted-foreground">{session.user.email || "—"}</p>
                  </div>
                </DropdownMenuLabel>
              </DropdownMenuContent>
            </DropdownMenu>
          )}
        </div>
      </div>
      <Tabs value={tabsValue} onValueChange={setActiveTab} className="w-full flex-1 min-h-0 flex flex-col">
        <TabsList className="w-full justify-start gap-0 rounded-none border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900/50 px-2 sm:px-4 pt-2 pb-0 min-h-[48px] overflow-x-auto overflow-y-hidden flex flex-nowrap">
          {tabs.map((tab) => (
            <TabsTrigger
              key={tab.value}
              id={tab.value === "database" ? "admin-tab-database" : undefined}
              value={tab.value}
              className="flex-shrink-0 whitespace-nowrap rounded-t-lg data-[state=active]:bg-white dark:data-[state=active]:bg-slate-900 data-[state=active]:shadow-[0_-1px_0_0_hsl(var(--border))] -mb-px"
            >
              <span className="mr-1.5">{tab.icon}</span>
              {t(tab.labelKey)}
            </TabsTrigger>
          ))}
        </TabsList>
        <div
          className="p-6 mt-0 flex-1 min-h-0 overflow-auto relative"
          role="tabpanel"
          id={`admin-tab-panel-${tabsValue}`}
          aria-busy={showPanelLoader}
        >
          {readOnly && (
            <p role="status" className="mb-4 rounded-md border border-amber-300 bg-amber-50 px-3 py-2 text-sm text-amber-900 dark:border-amber-800 dark:bg-amber-950/40 dark:text-amber-200">
              {t("admin.page.readOnly")}
            </p>
          )}
          {showPanelLoader ? (
            <div className="flex flex-col items-center justify-center gap-3 min-h-[280px] text-muted-foreground">
              <Loader2 className="h-10 w-10 animate-spin text-primary" aria-hidden />
              <p className="text-sm">{t("admin.page.loadingTab")}</p>
            </div>
          ) : (
            <>
              {activeTab === "overview" && <OverviewTab />}
              {activeTab === "usage" && <UsageStatsTab />}
              {activeTab === "health" && <ServiceHealthTab onOpenTab={setActiveTab} />}
              {activeTab === "regression" && <CentralRegressionTab />}
              {activeTab === "users" && <UsersTab />}
              {activeTab === "agents" && <AgentsTab />}
              {activeTab === "tools" && <ApplicationsTab />}
              {activeTab === "categories" && <CategoriesTab />}
              {activeTab === "limits" && <LimitsTab />}
              {activeTab === "feedback" && <FeedbackTab />}
              {activeTab === "database" && <DatabaseTab />}
              {activeTab === "storage" && <StorageTab />}
              {activeTab === "plugins" && <PluginsTab />}
              {pluginQdrantEnabled && activeTab === "qdrant" && <QdrantTab />}
              {activeTab === "pages" && <PagesTab />}
              {activeTab === "profilesync" && <ProfileSyncTab />}
              {activeTab === "researchdata" && <ResearchDataTab />}
              {activeTab === "literature" && <LiteratureTab />}
              {activeTab === "deadlines" && <DeadlinesTab />}
              {activeTab === "settings" && <SettingsTab />}
            </>
          )}
        </div>
      </Tabs>
    </div>
  )
}
