// lib/orchestrator/agent-client.ts
import type { AgentMetadata } from "../agent-types"

export type AgentReply = {
    alias: string
    ok: boolean
    timeMs: number
    data?: any
    error?: string
}

/**
 * Thời gian Trợ lý chính chờ một trợ lý con. Trợ lý con thường gọi mô hình 2–3 lần nên 20 giây là quá ngắn khi mô hình bận;
 * giữ dưới 110 giây để vẫn còn thời gian trả lời thay trước khi giao diện hết hạn chờ (120 giây).
 */
export const AGENT_ASK_TIMEOUT_MS = 75_000
async function fetchWithTimeout(url: string, init: RequestInit, ms: number): Promise<Response> {
    const ctrl = new AbortController()
    const id = setTimeout(() => ctrl.abort(), ms)
    try {
        return await fetch(url, { ...init, signal: ctrl.signal })
    } finally {
        clearTimeout(id)
    }
}

export async function callAgentAsk(alias: string, baseUrl: string, payload: any, retry = 1, timeoutMs = AGENT_ASK_TIMEOUT_MS): Promise<AgentReply> {
    if (!baseUrl) return { alias, ok: false, timeMs: 0, error: "Agent not found or no baseUrl" }

    const base = baseUrl.replace(/\/+$/, "")
    async function doAsk(path: "/ask" | "v1/ask"): Promise<{ res: Response; data?: any }> {
        const url = path === "/ask" ? `${base}/ask` : `${base}/v1/ask`
        const t0 = Date.now()
        const res = await fetchWithTimeout(url, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify(payload),
        }, timeoutMs)
        const timeMs = Date.now() - t0
        if (!res.ok) return { res }
        const data = await res.json().catch(() => ({}))
        return { res, data }
    }

    const t0 = Date.now()
    try {
        let out = await doAsk("/ask")
        if (out.res.status === 404) {
            out = await doAsk("v1/ask")
        }
        const timeMs = Date.now() - t0
        if (!out.res.ok) {
            const msg = `HTTP ${out.res.status}`
            if (retry > 0) return callAgentAsk(alias, baseUrl, payload, retry - 1, timeoutMs)
            return { alias, ok: false, timeMs, error: msg }
        }
        return { alias, ok: true, timeMs, data: out.data }
    } catch (e: any) {
        const timeMs = Date.now() - t0
        // Hết giờ thì không gọi lại: trợ lý con vẫn đang xử lý lượt đầu, gọi thêm chỉ làm mô hình bận gấp đôi.
        if (e?.name === "AbortError") return { alias, ok: false, timeMs, error: "timeout" }
        if (retry > 0) return callAgentAsk(alias, baseUrl, payload, retry - 1, timeoutMs)
        return { alias, ok: false, timeMs, error: e?.message ?? "Fetch error" }
    }
}

/** Get text content from agent response (supports content_markdown, answer, content) */
export function getAgentReplyContent(data: any): string {
    if (!data || typeof data !== "object") return ""
    const raw =
        data.content_markdown ?? data.answer ?? data.content
    return typeof raw === "string" ? raw.trim() : ""
}
