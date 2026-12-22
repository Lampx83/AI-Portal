/**
 * POST /api/ai/complete — completion đơn cho tools nhúng (dùng cấu hình Central LLM).
 * Học từ Quantis: tools gọi endpoint này khi chạy trong Portal để có trợ lý AI.
 */
import { Router, Request, Response } from "express"
import OpenAI from "openai"
import rateLimit from "express-rate-limit"
import { getCentralLlmCredentials, llmExtraBody } from "../lib/central-agent-config"
import { rateLimitKey } from "../lib/rate-limit-key"

type Credentials = NonNullable<Awaited<ReturnType<typeof getCentralLlmCredentials>>>

async function callModel(params: OpenAI.Chat.Completions.ChatCompletionCreateParamsNonStreaming, cred: Credentials): Promise<string> {
  const defaultHeaders = cred.extraHeaders && Object.keys(cred.extraHeaders).length > 0 ? cred.extraHeaders : undefined
  const client = new OpenAI({ apiKey: cred.apiKey, ...(cred.baseUrl ? { baseURL: cred.baseUrl } : {}), ...(defaultHeaders ? { defaultHeaders } : {}) })
  const completion = await client.chat.completions.create({ ...params, ...llmExtraBody(cred) } as typeof params)
  return completion.choices?.[0]?.message?.content ?? ""
}

/** Tham số chỉ để kiểm thử; bản chạy dùng mặc định. */
export function createAiCompleteRouter({ identify = rateLimitKey, credentials = getCentralLlmCredentials, complete = callModel } = {}) {
  const router = Router()

  // Nhận lời nhắc hệ thống tùy ý nên chỉ dành cho người đã đăng nhập (khoá "u:<id>" = phiên có chữ ký hợp lệ).
  router.use(async (req, res, next) => {
    if ((await identify(req)).startsWith("u:")) return next()
    res.status(401).json({ error: "Cần đăng nhập", message: "Vui lòng đăng nhập để dùng tính năng này." })
  })
  router.use(
    rateLimit({
      windowMs: 60_000,
      limit: Number(process.env.AI_COMPLETE_RATE_LIMIT || 60), // mỗi tài khoản
      keyGenerator: (req) => identify(req),
      standardHeaders: true,
      legacyHeaders: false,
      message: { error: "Quá nhiều yêu cầu, vui lòng thử lại sau." },
    })
  )

  /** POST /api/ai/complete — body: { prompt: string, system?: string }. Mô hình lấy theo cấu hình Central. */
  router.post("/complete", async (req: Request, res: Response) => {
    try {
      const cred = await credentials()
      if (!cred) {
        return res.status(503).json({
          error: "Chưa cấu hình LLM",
          message:
            "Vào Admin → Central (Trợ lý chính): chọn provider (Ollama hoặc OpenAI-compatible), nhập Base URL và model.",
        })
      }

      const { prompt, system } = req.body ?? {}
      if (typeof prompt !== "string" || !prompt.trim()) {
        return res.status(400).json({ error: "prompt là bắt buộc và phải là chuỗi không rỗng" })
      }
      if (prompt.length > 60_000) {
        return res.status(413).json({ error: "prompt quá dài" })
      }

      const messages: OpenAI.Chat.Completions.ChatCompletionMessageParam[] = []
      if (typeof system === "string" && system.trim()) {
        messages.push({ role: "system", content: system.trim() })
      }
      messages.push({ role: "user", content: prompt.trim() })

      const answer = await complete({ model: cred.model || "gpt-4o-mini", messages, max_tokens: 1024 }, cred)
      const content = answer.replace(/<think>[\s\S]*?<\/think>\s*/gi, "").trim()
      res.json({ content: content || "(không có nội dung)" })
    } catch (err: any) {
      const status = Number(err?.status) || 500
      const message = err?.message || "Lỗi gọi LLM"
      res.status(status).json({
        error: "Lỗi AI",
        message: message,
      })
    }
  })

  return router
}

export default createAiCompleteRouter()
