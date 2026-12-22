import { getPublicTool } from "@/lib/seo"
import { ToolClient } from "./tool-client"

/**
 * Công cụ chạy trong iframe nên bản thân trang không có chữ nào. Lấy tên và mô tả thật của công cụ (manifest.json) ở máy
 * chủ để HTML có h1 và đoạn giới thiệu; người dùng thấy phần này trong lúc công cụ đang tải.
 */
export default async function ToolPage({ params }: { params: Promise<{ alias: string }> }) {
  const { alias } = await params
  const tool = await getPublicTool(alias)
  return <ToolClient intro={tool ? { name: tool.name, description: tool.description ?? "" } : null} />
}
