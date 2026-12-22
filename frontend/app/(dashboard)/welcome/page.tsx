import { getInitialBranding, getInitialGuestEnabled, getInitialLanguage, getInitialWelcomeConfig } from "@/lib/server-branding"
import { WelcomeClient } from "./welcome-client"

/** Số câu hỏi mẫu hiện ở trang chào. */
const SAMPLE_COUNT = 4

/** Chọn ngẫu nhiên ở máy chủ: trang dựng lại mỗi 5 phút nên câu mẫu vẫn đổi, mà chữ không nhảy khi trang đang hiện. */
function pickSamples(prompts: string[]): string[] {
  const copy = prompts.map((p) => p.trim()).filter(Boolean)
  for (let i = copy.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1))
    ;[copy[i], copy[j]] = [copy[j], copy[i]]
  }
  return copy.slice(0, SAMPLE_COUNT)
}

// Trang tĩnh, dựng lại mỗi 5 phút (theo revalidate của các fetch). Nội dung lấy sẵn ở máy chủ để HTML đầu tiên đã có
// tiêu đề và phần giới thiệu; backend không trả lời thì trình duyệt tự tải như trước.
export default async function WelcomePage() {
  const [branding, language] = await Promise.all([getInitialBranding(), getInitialLanguage()])
  const locale = language?.defaultLocale || "en"
  const [config, guestEnabled] = await Promise.all([getInitialWelcomeConfig(locale), getInitialGuestEnabled()])
  return (
    <WelcomeClient
      initialConfig={config}
      initialGuestEnabled={guestEnabled}
      initialSamplePrompts={pickSamples(branding?.centralSamplePrompts ?? [])}
    />
  )
}
