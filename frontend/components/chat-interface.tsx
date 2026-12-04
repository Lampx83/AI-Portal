// Chat interface
"use client"
import { useSession } from "next-auth/react"
import type React from "react"
import { useState, useRef, useEffect, useImperativeHandle, forwardRef } from "react"
import { Button } from "@/components/ui/button"
import { ChatMessages } from "./ui/chat-messages"
import { usePadvText } from "@/lib/padv-text"
import ChatComposer, { type UIModel } from "@/components/chat-composer"
import { ChatSuggestions } from "@/components/chat-suggestions"
import type { Project } from "@/types"
import { getIconComponent, type IconName } from "@/lib/assistants"
import { useLanguage } from "@/contexts/language-context"
import { clearPendingPrefill, peekPendingPrefill } from "@/lib/chat-prefill"
import { fetchFollowupSuggestions } from "@/lib/api/followups"
import { FollowupSuggestions } from "@/components/followup-suggestions"
// SpeechRecognition typings & helper
type SpeechRecognitionConstructor = new () => SpeechRecognitionInstance

interface SpeechRecognitionAlternative {
  transcript: string
  confidence?: number
}
interface SpeechRecognitionResult {
  isFinal: boolean
  0: SpeechRecognitionAlternative
  length: number
}
interface SpeechRecognitionEventLike {
  resultIndex: number
  results: SpeechRecognitionResult[]
}

interface SpeechRecognitionInstance {
  lang: string
  continuous: boolean
  interimResults: boolean
  onstart: (() => void) | null
  onend: (() => void) | null
  onerror: ((ev: { error: string; message?: string }) => void) | null
  onresult: ((ev: SpeechRecognitionEventLike) => void) | null
  start(): void
  stop(): void
  abort(): void
}

function getSpeechRecognitionCtor(): SpeechRecognitionConstructor | null {
  if (typeof window === "undefined") return null
  const w = window as any
  return (w.SpeechRecognition || w.webkitSpeechRecognition) ?? null
}
// ───────────────────────────────────────────────────────────────────────────────

export type MessageAgent = { alias: string; name: string; icon: string }

interface Message {
  id: string
  content: string
  sender: "user" | "assistant"
  timestamp: Date
  model?: string
  attachments?: File[]
  format?: "text" | "markdown"
  /** Typewriter effect for new AI message */
  typingEffect?: boolean
  /** Agent(s) that replied (from orchestrator) */
  meta?: { agents?: MessageAgent[]; tools_used?: string[] }
  /** User like/dislike for assistant reply */
  feedback?: "like" | "dislike"
  /** Tin trả lời không bình thường: error = trợ lý lỗi/hết giờ, partial = người dùng đã dừng (messages.status) */
  status?: "error" | "partial"
}

interface ChatInterfaceProps {
  assistantName: string
  projectContext: Project | null
  onChatStart?: () => void
  onSendMessage: (prompt: string, modelId: string, signal?: AbortSignal, onStreamUpdate?: (accumulated: string) => void) => Promise<string | { content: string; meta?: { agents?: MessageAgent[]; tools_used?: string[] }; messageId?: string; sessionId?: string }>
  models: UIModel[]
  onMessagesChange?: (count: number) => void
  className?: string
  /** Session id for loading messages */
  sessionId?: string
  onFileUploaded?: (file: { name: string; url: string }) => void; // optional callback when file is uploaded
  /** Uploaded file URLs to show in message */
  uploadedFiles?: Array<{ name: string; url: string; status?: string }>
  /** Callback to clear uploaded files after send */
  onClearUploadedFiles?: () => void
  /** Override loading message (e.g. "Agents are replying...") */
  loadingMessage?: string
  /** Embed: agent icon and color (URL params) */
  embedIcon?: IconName
  embedTheme?: string
  /** Embed layout: input fixed bottom, messages scroll above */
  embedLayout?: boolean
  /** Composer layout: "stacked" = model top, input middle, send bottom */
  composerLayout?: "default" | "stacked"
  /** Sample prompts (max 3) when no messages (embed / floating) */
  sampleSuggestions?: string[]
  /** Assistant alias: for guest 1 message/assistant limit (localStorage) */
  assistantAlias?: string
  /** In project: selected assistant for chat — icon + name above input */
  selectedAssistantForDisplay?: { alias: string; name: string; icon?: string } | null
  /** Called when user clears assistant selection (project only) */
  onClearSelectedAssistant?: () => void
  /** Hide model selector and always use first model. */
  forceFirstModel?: boolean
  /** Compact mode: merge mic action into the submit button. */
  mergeMicIntoSendButton?: boolean
  /** Compact mode: reduce message font size a bit. */
  compactMessageText?: boolean
  /** Compact mode for suggestions: generic title + single column. */
  compactSuggestions?: boolean
}

export type ChatInterfaceHandle = {
  applySuggestion: (text: string) => void
}

type DbAttachment = { file_name?: string; file_url?: string }

type DbMessage = {
  id: string
  session_id: string
  role: "user" | "assistant" | "system"
  content: string
  created_at: string
  attachments?: DbAttachment[]
  feedback?: "like" | "dislike"
  status?: "ok" | "error" | "partial" | string
}

// Helper map DB → UI. Attachments: { file_name, file_url } → { name, url } cho ChatMessages
function mapDbToUi(m: DbMessage): Message {
  const attachments = Array.isArray(m.attachments)
    ? m.attachments
        .filter((a) => a?.file_url)
        .map((a) => {
          const file = new File([], a.file_name || "file", { type: "application/octet-stream" })
          ;(file as any).url = a.file_url
          return file
        })
    : undefined
  return {
    id: m.id,
    content: m.content ?? "",
    sender: m.role === "assistant" ? "assistant" : "user",
    timestamp: new Date(m.created_at),
    format: "text",
    attachments: attachments?.length ? attachments : undefined,
    feedback: m.feedback === "like" || m.feedback === "dislike" ? m.feedback : undefined,
    ...(m.role === "assistant" && (m.status === "error" || m.status === "partial") ? { status: m.status } : {}),
  }
}

export const ChatInterface = forwardRef<ChatInterfaceHandle, ChatInterfaceProps>(function ChatInterface(
  {
    assistantName,
    projectContext,
    onChatStart,
    onSendMessage,
    models,
    onMessagesChange,
    className,
    sessionId: sessionIdProp,
    onFileUploaded,
    uploadedFiles = [],
    onClearUploadedFiles,
    loadingMessage,
    embedIcon,
    embedTheme,
    embedLayout = false,
    composerLayout = "default",
    sampleSuggestions,
    assistantAlias,
    selectedAssistantForDisplay,
    onClearSelectedAssistant,
    forceFirstModel = false,
    mergeMicIntoSendButton = false,
    compactMessageText = false,
    compactSuggestions = false,
  },
  ref
) {
  const { t, locale } = useLanguage()
  const [messages, setMessages] = useState<Message[]>([])
  // Câu hỏi điền sẵn (?q= / gợi ý ở trang chào): điền vào ô nhập, KHÔNG tự gửi.
  const [inputValue, setInputValue] = useState(() => peekPendingPrefill(assistantAlias) ?? "")
  /** Gợi ý câu hỏi tiếp theo cho câu trả lời mới nhất của Trợ lý chính. */
  const [followups, setFollowups] = useState<{ messageId: string; items: string[] } | null>(null)
  const [isLoading, setIsLoading] = useState(false)
  const [selectedModel, setSelectedModel] = useState<UIModel | undefined>(models[0])
  const [isListening, setIsListening] = useState(false)
  const [attachedFiles, setAttachedFiles] = useState<File[]>([])
  const [partialText, setPartialText] = useState("")
  const [loadError, setLoadError] = useState<string | null>(null)
  const { data: session } = useSession()
  const PAGE_SIZE = 50

  const fileInputRef = useRef<HTMLInputElement>(null)
  const inputRef = useRef<HTMLInputElement>(null)
  const recognitionRef = useRef<SpeechRecognitionInstance | null>(null)


  const [sessionId, setSessionId] = useState<string | undefined>(sessionIdProp || undefined)
  useEffect(() => setSessionId(sessionIdProp || undefined), [sessionIdProp])

  // Cuộc trò chuyện của thành viên khác trong dự án: chỉ xem (máy chủ cũng chặn ghi).
  const padv = usePadvText()
  const [sharedBy, setSharedBy] = useState<{ name: string } | null>(null)
  const viewerEmail = session?.user?.email
  const projectKey = projectContext?.id != null ? String(projectContext.id) : ""
  useEffect(() => {
    setSharedBy(null)
    if (!sessionId || !viewerEmail || !projectKey) return
    let alive = true
    import("@/lib/chat")
      .then(({ fetchChatSession }) => fetchChatSession(sessionId))
      .then((s) => {
        if (alive && s?.read_only) setSharedBy({ name: s.author_name ?? "" })
      })
      .catch(() => {})
    return () => {
      alive = false
    }
  }, [sessionId, viewerEmail, projectKey])
  
  // Khi models tải sau (vd. Central trong dự án) hoặc danh sách đổi — luôn giữ một model hợp lệ
  useEffect(() => {
    const valid = models.filter((m) => m.model_id?.trim())
    if (valid.length === 0) return
    const ids = new Set(valid.map((m) => m.model_id))
    if (!selectedModel?.model_id?.trim() || !ids.has(selectedModel.model_id)) {
      setSelectedModel(valid[0])
    }
  }, [models, selectedModel])

  // Compact/floating mode: always lock to the first model.
  useEffect(() => {
    if (!forceFirstModel) return
    if (models.length === 0) return
    setSelectedModel(models[0])
  }, [forceFirstModel, models])

  // For parent to fill suggestion into input
  useImperativeHandle(ref, () => ({
    applySuggestion: (text: string) => {
      setInputValue(text)
      inputRef.current?.focus()
    },
  }))

  // Speech init
  useEffect(() => {
    const Ctor = getSpeechRecognitionCtor()
    if (!Ctor) {
      console.warn("Trình duyệt không hỗ trợ Web Speech API (SpeechRecognition).")
      recognitionRef.current = null
      return
    }
    const rec: SpeechRecognitionInstance = new Ctor()
    rec.lang = "vi-VN"
    rec.continuous = true
    rec.interimResults = true

    rec.onstart = () => {
      setIsListening(true)
      setPartialText("")
    }
    rec.onend = () => {
      if (isListening) {
        try { rec.start() } catch { }
        return
      }
      setIsListening(false)
    }
    rec.onerror = () => setIsListening(false)
    rec.onresult = (ev) => {
      let finalChunk = ""
      let interimChunk = ""
      for (let i = ev.resultIndex; i < ev.results.length; i++) {
        const r = ev.results[i]
        const alt = r[0]
        if (!alt) continue
        if (r.isFinal) finalChunk += alt.transcript + " "
        else interimChunk += alt.transcript
      }
      if (finalChunk) {
        setPartialText("")
        setInputValue((prev) => (prev ? (prev + " " + finalChunk).trim() : finalChunk.trim()))
      } else {
        setPartialText(interimChunk)
      }
    }

    recognitionRef.current = rec
    return () => {
      try { rec.stop() } catch { }
      recognitionRef.current = null
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  const toggleListening = () => {
    const rec = recognitionRef.current
    if (!rec) {
      alert(t("chat.speechNotSupported"))
      return
    }
    try {
      if (isListening) {
        rec.stop()
        setIsListening(false)
      } else {
        rec.start()
      }
    } catch {
      try { rec.abort() } catch { }
      setIsListening(false)
    }
  }

  // Helper: update messages
  const pushMessages = (updater: (prev: Message[]) => Message[]) => {
    setMessages(updater)
  }

  // Notify parent when messages change (using useEffect to avoid setState during render)
  useEffect(() => {
    onMessagesChange?.(messages.length)
  }, [messages.length, onMessagesChange])


  // Load messages from DB
  // Reset on sessionId change
  useEffect(() => {
    setMessages([])
    setLoadError(null)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sessionId])

  // Load first page; abort previous fetch when sessionId changes
  useEffect(() => {
    if (!sessionId) return
    const ac = new AbortController()
    let cancelled = false
    const run = async () => {
      try {
        setLoadError(null)
        const { fetchChatMessages } = await import("@/lib/chat")
        const json = await fetchChatMessages(
          sessionId,
          { limit: PAGE_SIZE, offset: 0 },
          { signal: ac.signal }
        )
        const dbItems: DbMessage[] = json?.data ?? []
        const uiItems = dbItems.map(mapDbToUi)
        if (!cancelled) {
          setMessages(uiItems)
        }
      } catch (e: any) {
        if (cancelled || e?.name === "AbortError") return
        setLoadError(e?.message ?? "Failed to load messages")
      }
    }
    run()
    return () => {
      cancelled = true
      ac.abort()
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sessionId])

  // Send message
const [isStreaming, setIsStreaming] = useState(false)
const abortRef = useRef<AbortController | null>(null)

useEffect(() => () => {
  abortRef.current?.abort()
}, [])

const handleSubmit = (e: React.FormEvent) => {
  e.preventDefault()
  void sendMessage(inputValue)
}

const sendMessage = async (text: string) => {
  if (isLoading || sharedBy) return
  if (!text.trim() && attachedFiles.length === 0 && uploadedFiles.length === 0) return
  clearPendingPrefill()
  setFollowups(null)
  // Guest can send; backend returns login prompt when quota exceeded
  if (messages.length === 0) onChatStart?.()

  const now = new Date()
  
  // Use uploaded file URLs for display once, avoid duplicate with attachedFiles
  const attachments: File[] = uploadedFiles.map((uf) => {
    const file = new File([], uf.name, { type: "application/octet-stream" })
    ;(file as any).url = uf.url
    return file
  })
  
  const userMessage: Message = {
    id: now.getTime().toString(),
    content: text,
    sender: "user",
    timestamp: now,
    attachments: attachments.length > 0 ? attachments : undefined,
  }
  pushMessages((prev) => [...prev, userMessage])

  const promptToSend = text
  // Gửi từ nút gợi ý: giữ nguyên chữ người dùng đang gõ dở trong ô nhập.
  if (text === inputValue) setInputValue("")
  setAttachedFiles([])
  // Clear uploaded files after adding to message
  onClearUploadedFiles?.()
  setIsLoading(true)
  setIsStreaming(true)

  const controller = new AbortController()
  abortRef.current = controller

  if (!selectedModel) {
    pushMessages((prev) => [
      ...prev,
      {
        id: Date.now().toString(),
        content: t("chat.errorNoModelSelected"),
        sender: "assistant",
        timestamp: new Date(),
        format: "text",
      },
    ])
    setIsLoading(false)
    setIsStreaming(false)
    return
  }

  const placeholderId = `streaming-${Date.now()}`
  let placeholderInserted = false
  const onStreamUpdate = (accumulated: string) => {
    if (!placeholderInserted) {
      placeholderInserted = true
      pushMessages((prev) => [
        ...prev,
        {
          id: placeholderId,
          content: accumulated,
          sender: "assistant",
          timestamp: new Date(),
          model: selectedModel.name,
          format: "text",
        },
      ])
    } else {
      pushMessages((prev) =>
        prev.map((m) => (m.id === placeholderId ? { ...m, content: accumulated } : m))
      )
    }
  }

  try {
    const raw = await onSendMessage(promptToSend, selectedModel.model_id, controller.signal, onStreamUpdate)
    const content = typeof raw === "string" ? raw : (raw as { content: string }).content
    const meta = typeof raw === "object" && raw !== null && "meta" in raw ? (raw as { meta?: { agents?: MessageAgent[] } }).meta : undefined
    const messageId = typeof raw === "object" && raw !== null && "messageId" in raw
      ? (raw as { messageId?: string }).messageId
      : (typeof raw === "object" && raw !== null && "assistant_message_id" in raw
        ? (raw as { assistant_message_id?: string }).assistant_message_id
        : undefined)

    const finalId = (messageId && /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(messageId)) ? messageId : (Date.now() + 1).toString()
    const aiMessage: Message = {
      id: finalId,
      content,
      sender: "assistant",
      timestamp: new Date(),
      model: selectedModel.name,
      format: "text",
      typingEffect: !placeholderInserted,
      ...(meta?.agents?.length ? { meta: { agents: meta.agents } } : {}),
    }
    if (placeholderInserted) {
      pushMessages((prev) => prev.map((m) => (m.id === placeholderId ? aiMessage : m)))
    } else {
      pushMessages((prev) => [...prev, aiMessage])
    }
    // Gợi ý câu hỏi tiếp theo (chỉ Trợ lý chính): gọi SAU khi đã có câu trả lời nên không làm chậm câu trả lời.
    const replySessionId =
      (typeof raw === "object" && raw !== null && "sessionId" in raw ? (raw as { sessionId?: string }).sessionId : undefined) || sessionId
    if (assistantAlias === "central" && replySessionId && !(meta as { guest_limit_reached?: boolean } | undefined)?.guest_limit_reached) {
      const toolsUsed = Array.isArray((meta as { tools_used?: unknown } | undefined)?.tools_used)
        ? ((meta as { tools_used: unknown[] }).tools_used.filter((x) => typeof x === "string") as string[])
        : []
      fetchFollowupSuggestions({
        sessionId: replySessionId,
        toolsUsed,
        projectId: projectContext?.id != null ? String(projectContext.id) : null,
        locale: String(locale || "vi"),
      })
        .then((items) => {
          if (items.length) setFollowups({ messageId: finalId, items })
        })
        .catch(() => {})
    }
  } catch (err: any) {
    if (placeholderInserted) {
      pushMessages((prev) => prev.filter((m) => m.id !== placeholderId))
    }
    if (err.name !== "AbortError") {
      pushMessages((prev) => [
        ...prev,
        {
          id: (Date.now() + 1).toString(),
          content: t("chat.errorWithMessage").replace("{message}", String(err?.message || t("chat.unknownError")).replace(/[.。]\s*$/, "")),
          sender: "assistant",
          timestamp: new Date(),
          model: selectedModel?.name,
          format: "text",
          status: "error",
        },
      ])
    }
  } finally {
    setIsLoading(false)
    setIsStreaming(false)
    setTimeout(() => inputRef.current?.focus(), 0)
  }
}

const handleStop = () => {
  abortRef.current?.abort()
  setIsStreaming(false)
  setIsLoading(false)
  setTimeout(() => inputRef.current?.focus(), 0)
}


  const getModelColor = (modelName: string) => {
    const model = models.find((m) => m.name === modelName)
    return model ? "bg-green-500" : "bg-gray-500"
  }

  return (
    <div
      className={`flex flex-col dark:bg-gray-950 ${className ?? ""} flex-1 min-h-0`}
    >
      {/* Load error */}
      {loadError && (
        <div className="px-3 py-2 text-xs text-red-500 border-b shrink-0">{loadError}</div>
      )}

      {/* Messages area — flex-1 so input stays at bottom */}
      <div className="flex-1 min-h-0 overflow-hidden flex flex-col">
        {/* Sample prompts when no messages (embed / floating) */}
        {messages.length === 0 && sampleSuggestions && sampleSuggestions.length > 0 && (
          <div className="flex-1 min-h-0 overflow-auto p-4">
            <ChatSuggestions
              suggestions={sampleSuggestions}
              onSuggestionClick={(text) => {
                setInputValue(text)
                inputRef.current?.focus()
              }}
              assistantName={assistantName}
              isCentral={assistantAlias === "central"}
              compact={compactSuggestions}
            />
          </div>
        )}
        {(messages.length > 0 || !sampleSuggestions?.length) && (
        <ChatMessages
          messages={messages}
          isLoading={isLoading}
          assistantName={assistantName}
          getModelColor={getModelColor}
          compactMessageText={compactMessageText}
          loadingMessage={loadingMessage}
          embedIcon={embedIcon}
          embedTheme={embedTheme}
          sessionId={sessionId ?? undefined}
          assistantAlias={assistantAlias}
          onFeedbackUpdated={sharedBy ? undefined : (messageId, feedback) => {
            setMessages((prev) =>
              prev.map((m) => (m.id === messageId ? { ...m, feedback } : m))
            )
          }}
          onEditAndResend={sharedBy ? undefined : (messageId, content) => {
            const idx = messages.findIndex((m) => m.id === messageId)
            if (idx === -1) return
            const before = messages.slice(0, idx)
            const userMessage: Message = {
              id: Date.now().toString(),
              content,
              sender: "user",
              timestamp: new Date(),
            }
            pushMessages(() => [...before, userMessage])
            setInputValue("")
            if (!selectedModel) return
            setIsLoading(true)
            setIsStreaming(true)
            const controller = new AbortController()
            abortRef.current = controller
            onClearUploadedFiles?.()
            setAttachedFiles([])
            const editPlaceholderId = `streaming-edit-${Date.now()}`
            let editPlaceholderInserted = false
            const onEditStreamUpdate = (accumulated: string) => {
              if (!editPlaceholderInserted) {
                editPlaceholderInserted = true
                pushMessages((prev) => [...prev, { id: editPlaceholderId, content: accumulated, sender: "assistant", timestamp: new Date(), model: selectedModel.name, format: "text" }])
              } else {
                pushMessages((prev) => prev.map((m) => (m.id === editPlaceholderId ? { ...m, content: accumulated } : m)))
              }
            }
            onSendMessage(content, selectedModel.model_id, controller.signal, onEditStreamUpdate)
              .then((raw) => {
                const replyContent = typeof raw === "string" ? raw : (raw as { content: string }).content
                const meta = typeof raw === "object" && raw !== null && "meta" in raw ? (raw as { meta?: { agents?: MessageAgent[] } }).meta : undefined
                const messageIdFromApi = typeof raw === "object" && raw !== null && "messageId" in raw ? (raw as { messageId?: string }).messageId : (typeof raw === "object" && raw !== null && "assistant_message_id" in raw ? (raw as { assistant_message_id?: string }).assistant_message_id : undefined)
                const finalId = (messageIdFromApi && /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(messageIdFromApi)) ? messageIdFromApi : (Date.now() + 1).toString()
                const aiMessage: Message = {
                  id: finalId,
                  content: replyContent,
                  sender: "assistant",
                  timestamp: new Date(),
                  model: selectedModel.name,
                  format: "text",
                  typingEffect: !editPlaceholderInserted,
                  ...(meta?.agents?.length ? { meta: { agents: meta.agents } } : {}),
                }
                if (editPlaceholderInserted) {
                  pushMessages((prev) => prev.map((m) => (m.id === editPlaceholderId ? aiMessage : m)))
                } else {
                  pushMessages((prev) => [...prev, aiMessage])
                }
              })
              .catch((err: any) => {
                if (editPlaceholderInserted) {
                  pushMessages((prev) => prev.filter((m) => m.id !== editPlaceholderId))
                }
                if (err?.name !== "AbortError") {
                  pushMessages((prev) => [
                    ...prev,
                    { id: (Date.now() + 1).toString(), content: t("chat.errorWithMessage").replace("{message}", String(err?.message || t("chat.unknownError")).replace(/[.。]\s*$/, "")), sender: "assistant", timestamp: new Date(), model: selectedModel?.name, format: "text", status: "error" },
                  ])
                }
              })
              .finally(() => {
                setIsLoading(false)
                setIsStreaming(false)
                setTimeout(() => inputRef.current?.focus(), 0)
              })
          }}
        />
        )}

      </div>

      {/* Chat input sticky at bottom — when embed, keep above sidebar (z-50) so status bar always overlays sidebar */}
      <div className={`shrink-0 bg-background ${embedLayout ? "relative z-[60]" : ""}`}>
        {sharedBy ? (
          <p className="border-t px-4 py-3 text-center text-sm text-muted-foreground" data-testid="chat-shared-readonly">
            {padv("padv.share.readOnly", { name: sharedBy.name || padv("padv.share.member") })}
          </p>
        ) : (
        <>
        {followups && !isLoading && messages.length > 0 && messages[messages.length - 1].id === followups.messageId && (
          <FollowupSuggestions
            items={followups.items}
            onPick={(q) => {
              setFollowups(null)
              void sendMessage(q)
            }}
            onDismiss={() => setFollowups(null)}
          />
        )}
        {selectedAssistantForDisplay && (
          <div className="flex items-center justify-between gap-2 px-3 py-1.5 text-xs text-muted-foreground border-t border-border/50 bg-muted/30">
            <div className="flex items-center gap-2 min-w-0">
              {(() => {
                const Icon = getIconComponent((selectedAssistantForDisplay.icon || "Bot") as IconName);
                return (
                  <>
                    <Icon className="h-3.5 w-3.5 shrink-0" />
                    <span>{t("chat.workingWith")} <strong className="text-foreground">{selectedAssistantForDisplay.name}</strong></span>
                  </>
                );
              })()}
            </div>
            {onClearSelectedAssistant && selectedAssistantForDisplay && (
              <Button
                type="button"
                variant="ghost"
                size="sm"
                className="h-6 px-2 text-xs shrink-0"
                onClick={onClearSelectedAssistant}
                title={t("chat.cancelSelectAssistant")}
              >
                {t("common.cancel")}
              </Button>
            )}
          </div>
        )}
        <ChatComposer
          assistantName={assistantName}
        models={models}
        selectedModel={selectedModel}
        onSelectModel={setSelectedModel}
        inputValue={inputValue}
        onInputChange={setInputValue}
        isLoading={isLoading}
        isStreaming={isStreaming}
        onStop={handleStop}
        partialText={partialText}
        isListening={isListening}
        toggleListening={toggleListening}
        attachedFiles={attachedFiles}
        setAttachedFiles={setAttachedFiles}
        fileInputRef={fileInputRef}
        inputRef={inputRef}
        onSubmit={handleSubmit}
        onFileUploaded={onFileUploaded}
        layout={composerLayout}
        hideModelSelector={forceFirstModel}
        mergeMicIntoSendButton={mergeMicIntoSendButton}
        />
        </>
        )}
      </div>
    </div>
  )
})
