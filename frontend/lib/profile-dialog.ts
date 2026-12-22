/** Mở hộp Hồ sơ từ bất kỳ đâu. Tách khỏi components/profile-settings-view để gọi mà không phải tải cả hộp thoại. */
export type ProfileTab = "personal" | "research"

export const OPEN_PROFILE_DIALOG_EVENT = "open-profile-dialog"

export function openProfileDialog(tab: ProfileTab = "personal") {
  if (typeof window !== "undefined") window.dispatchEvent(new CustomEvent(OPEN_PROFILE_DIALOG_EVENT, { detail: { tab } }))
}
