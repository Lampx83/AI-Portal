// lib/agent-routing.ts — quy tắc chọn trợ lý mặc định khi điều phối ở Trợ lý chính.

type RoutableAgent = { alias: string; routing_default?: boolean }

/** Có tệp đính kèm thì để Trợ lý chính đọc tệp, không chuyển cho trợ lý mặc định. */
export function hasAttachedDocuments(context: unknown): boolean {
  const docs = (context as any)?.extra_data?.document
  return Array.isArray(docs) ? docs.length > 0 : Boolean(docs)
}

/**
 * Trợ lý mặc định (config_json.routing_default = true) cho lượt này, hoặc null.
 * Dùng cho Portal chuyên một việc: bộ định tuyến chỉ nhìn câu hiện tại nên câu nối tiếp («còn giảng viên thì sao?»)
 * hay bị giữ lại ở Trợ lý chính, nơi không có dữ liệu để trả lời.
 */
export function defaultAgentAlias(agents: RoutableAgent[], context: unknown): string | null {
  if (hasAttachedDocuments(context)) return null
  return agents.find((a) => a.routing_default === true)?.alias ?? null
}

/** Chỉ có đúng một trợ lý và nó là mặc định → không cần gọi mô hình định tuyến. */
export function canSkipRouter(agents: RoutableAgent[], context: unknown): boolean {
  return agents.length === 1 && defaultAgentAlias(agents, context) !== null
}
