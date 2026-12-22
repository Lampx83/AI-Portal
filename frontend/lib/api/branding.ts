// Public API: system name and logo (from DB app_settings or file during setup)
import { API_CONFIG } from "@/lib/config"
import { fetchWithTimeout } from "@/lib/fetch-utils"

const base = () => API_CONFIG.baseUrl.replace(/\/+$/, "")
const BRANDING_TIMEOUT_MS = 10_000

export type Branding = {
  systemName: string
  logoDataUrl?: string
  systemSubtitle?: string
  themeColor?: string
  projectsEnabled?: boolean
  hideNewChatOnAdmin?: boolean
  hideToolsOnAdmin?: boolean
  hideAssistantsOnAdmin?: boolean
  hideChatHistoryOnAdmin?: boolean
  hideAppsAllOnAdmin?: boolean
  hideAssistantsAllOnAdmin?: boolean
  hideWelcomeStartButton?: boolean
  hideLoginButtonOnHeader?: boolean
  hideMenuProfile?: boolean
  hideMenuNotifications?: boolean
  hideMenuSettings?: boolean
  hideMenuAdmin?: boolean
  hideMenuDevDocs?: boolean
  /** Ẩn nút/liên kết «Tải ứng dụng cho máy tính» (app_settings.hide_desktop_download). */
  hideDesktopDownload?: boolean
  /** Ẩn nút «Hướng dẫn sử dụng»/Trợ giúp (app_settings.hide_user_guide). */
  hideUserGuide?: boolean
  /** Câu gợi ý màn hình chào của Central — cấu hình theo instance; rỗng → frontend dùng mặc định. */
  centralSamplePrompts?: string[]
}

export async function getBranding(): Promise<Branding> {
  const res = await fetchWithTimeout(`${base()}/api/setup/branding`, {
    cache: "no-store",
    timeoutMs: BRANDING_TIMEOUT_MS,
  })
  const data = await res.json().catch(() => ({}))
  if (!res.ok) return { systemName: "", projectsEnabled: true }
  return parseBranding(data)
}

/** Đọc phản hồi /api/setup/branding (dùng chung cho trình duyệt và máy chủ). */
export function parseBranding(data: unknown): Branding {
  const d = data as {
    systemName?: string
    logoDataUrl?: string
    systemSubtitle?: string
    themeColor?: string
    projectsEnabled?: boolean
    hideNewChatOnAdmin?: boolean
    hideToolsOnAdmin?: boolean
    hideAssistantsOnAdmin?: boolean
    hideChatHistoryOnAdmin?: boolean
    hideAppsAllOnAdmin?: boolean
    hideAssistantsAllOnAdmin?: boolean
    hideWelcomeStartButton?: boolean
    hideLoginButtonOnHeader?: boolean
    hideMenuProfile?: boolean
    hideMenuNotifications?: boolean
    hideMenuSettings?: boolean
    hideMenuAdmin?: boolean
    hideMenuDevDocs?: boolean
    hideDesktopDownload?: boolean
    hideUserGuide?: boolean
    centralSamplePrompts?: string[]
  }
  return {
    systemName: typeof d.systemName === "string" ? d.systemName.trim() : "",
    logoDataUrl: typeof d.logoDataUrl === "string" && d.logoDataUrl ? d.logoDataUrl : undefined,
    systemSubtitle: typeof d.systemSubtitle === "string" && d.systemSubtitle.trim() ? d.systemSubtitle.trim() : undefined,
    themeColor: typeof d.themeColor === "string" && /^#[0-9A-Fa-f]{6}$/.test(d.themeColor) ? d.themeColor : undefined,
    projectsEnabled: d.projectsEnabled !== false,
    hideNewChatOnAdmin: d.hideNewChatOnAdmin === true,
    hideToolsOnAdmin: d.hideToolsOnAdmin === true,
    hideAssistantsOnAdmin: d.hideAssistantsOnAdmin === true,
    hideChatHistoryOnAdmin: d.hideChatHistoryOnAdmin === true,
    hideAppsAllOnAdmin: d.hideAppsAllOnAdmin === true,
    hideAssistantsAllOnAdmin: d.hideAssistantsAllOnAdmin === true,
    hideWelcomeStartButton: d.hideWelcomeStartButton === true,
    hideLoginButtonOnHeader: d.hideLoginButtonOnHeader === true,
    hideMenuProfile: d.hideMenuProfile === true,
    hideMenuNotifications: d.hideMenuNotifications === true,
    hideMenuSettings: d.hideMenuSettings === true,
    hideMenuAdmin: d.hideMenuAdmin === true,
    hideMenuDevDocs: d.hideMenuDevDocs === true,
    hideDesktopDownload: d.hideDesktopDownload === true,
    hideUserGuide: d.hideUserGuide === true,
    centralSamplePrompts: Array.isArray(d.centralSamplePrompts)
      ? d.centralSamplePrompts.filter((p): p is string => typeof p === "string" && p.trim().length > 0)
      : undefined,
  }
}
