"use client";

import { useState, useMemo, useEffect, useCallback } from "react";
import { Bot, History, MessageSquarePlus } from "lucide-react";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { useAssistants } from "@/hooks/use-assistants";
import { useAssistant } from "@/hooks/use-assistants";
import { useLanguage } from "@/contexts/language-context";
import type { Assistant } from "@/lib/assistants";
import { useSession } from "next-auth/react";
import { ChatInterface } from "@/components/chat-interface";
import { createSendMessageHandler } from "@/app/(dashboard)/assistants/[alias]/lib/assistant-send-message";
import { safeRandomUUID } from "@/lib/crypto-polyfill";
import { getStoredSessionId, setStoredSessionId } from "@/lib/assistant-session-storage";
import { FloatingEmbedDialog } from "@/components/embed/floating-embed-dialog";
import { AssistantChatHistoryDialog } from "@/components/sidebar/assistant-chat-history-dialog";
import type { ChatHistoryItem } from "@/components/sidebar/chat-history-section";
import { fetchChatSessions } from "@/lib/chat";

/**
 * The Central/assistants function-calling registry (`ai_portal.assistants`, aliases like
 * "experts", "papers", "publish", "plagiarism") uses different alias strings than the sidebar
 * tools registry (`ai_portal.tools`, aliases like "expertfinder", "paperfinder", "journal-conference",
 * "plagiarismchecker") that `tool_names:<locale>` is keyed by — even though they're the same
 * underlying tool. Map the former to the latter so the locale-aware name lookup can find it.
 * "regulations" and "funds" already share the same alias in both registries and need no mapping;
 * "central" is handled separately via t("chat.assistantCentral").
 */
const ASSISTANT_ALIAS_TO_TOOL_ALIAS: Record<string, string> = {
  experts: "expertfinder",
  papers: "paperfinder",
  publish: "journal-conference",
  plagiarism: "plagiarismchecker",
  review: "paperreviewer",
};

function toolNameFor(alias: string, toolNames: Record<string, string>): string | undefined {
  return toolNames[ASSISTANT_ALIAS_TO_TOOL_ALIAS[alias] ?? alias];
}

const FLOATING_CHAT_ALIASES = [] as const;
export type FloatingChatAlias = (typeof FLOATING_CHAT_ALIASES)[number];

export function isFloatingChatAlias(alias: string): alias is FloatingChatAlias {
  return FLOATING_CHAT_ALIASES.includes(alias as FloatingChatAlias);
}

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export interface FloatingChatWidgetProps {
  alias: string;
  title?: string;
  /** Open chat window by default (e.g. from history with openFloating=1) */
  defaultOpen?: boolean;
  /** Show expand/collapse button to enlarge the floating panel in place (does not navigate away). */
  allowExpandToFullPage?: boolean;
  /** Project id (rid) — for embed so each session is tied to project */
  projectId?: string;
  /** Session id — when set, embed opens that session; otherwise new session */
  sessionId?: string | null;
  /** Báo trạng thái mở / mở rộng của khung chat (dùng khi widget chạy trong iframe ở chế độ nhúng để trang cha đổi kích thước iframe). */
  onLayoutChange?: (state: { open: boolean; expanded: boolean }) => void;
}

export function FloatingChatWidget({
  alias,
  title,
  defaultOpen = false,
  allowExpandToFullPage = false,
  projectId,
  sessionId,
  onLayoutChange,
}: FloatingChatWidgetProps) {
  const { data: session } = useSession();
  const { t, locale, toolNames } = useLanguage();
  const defaultTitle = t("chat.assistantAI");
  const effectiveDefaultTitle = title ?? defaultTitle;
  const [open, setOpen] = useState(defaultOpen);
  const [expanded, setExpanded] = useState(false);
  useEffect(() => {
    onLayoutChange?.({ open, expanded: open && expanded });
  }, [open, expanded, onLayoutChange]);
  // Bấm ra ngoài cửa sổ chat thì đóng cửa sổ (bấm trong cửa sổ, nút bật/tắt hoặc hộp chọn/hộp thoại bật lên từ cửa sổ thì không đóng).
  // Khi widget chạy trong iframe nhúng, trang cha không bắt được cú bấm bên trong iframe nên gửi
  // {type:"portal-floating-widget-close"} qua postMessage để đóng.
  useEffect(() => {
    if (!open) return;
    const onPointerDown = (e: PointerEvent) => {
      const el = e.target as Element | null;
      if (!el || typeof el.closest !== "function") return;
      if (el.closest("[data-floating-chat-panel],[data-floating-chat-toggle],[data-radix-popper-content-wrapper],[role='dialog'],[role='listbox'],[role='menu'],[data-radix-portal]")) return;
      setOpen(false);
    };
    const onMessage = (e: MessageEvent) => {
      if (e.source !== window.parent || window.parent === window) return;
      if ((e.data as { type?: string } | null)?.type === "portal-floating-widget-close") setOpen(false);
    };
    document.addEventListener("pointerdown", onPointerDown, true);
    window.addEventListener("message", onMessage);
    return () => {
      document.removeEventListener("pointerdown", onPointerDown, true);
      window.removeEventListener("message", onMessage);
    };
  }, [open]);
  const [sid, setSid] = useState<string>("");
  const [uploadedFiles, setUploadedFiles] = useState<Array<{ name: string; url: string; status?: string }>>([]);
  useEffect(() => {
    if (defaultOpen) setOpen(true);
  }, [defaultOpen]);
  const isCentral = alias === "central";
  const [selectedAlias, setSelectedAlias] = useState<string>(alias);
  const { assistants } = useAssistants();

  const effectiveAlias = isCentral ? selectedAlias : alias;
  const resolvedAssistantName = useMemo(() => {
    const item = assistants.find((x) => x.alias === effectiveAlias);
    return toolNameFor(effectiveAlias, toolNames) || item?.name?.trim() || "";
  }, [assistants, effectiveAlias, toolNames]);
  const { assistant, loading: assistantLoading } = useAssistant(effectiveAlias || null);
  const assistantDisplayName = (toolNameFor(effectiveAlias, toolNames) || assistant?.name || "").trim();
  const effectiveTitle = useMemo(() => {
    if (!isCentral) return assistantDisplayName || resolvedAssistantName || effectiveDefaultTitle;
    const a = assistants.find((x) => x.alias === selectedAlias);
    return (
      toolNameFor(selectedAlias, toolNames) ||
      a?.name ||
      (selectedAlias === "central" ? t("chat.assistantCentral") : selectedAlias)
    );
  }, [isCentral, selectedAlias, assistants, effectiveDefaultTitle, t, resolvedAssistantName, assistantDisplayName, toolNames]);

  useEffect(() => {
    if (!effectiveAlias) return;
    const fromProp = typeof sessionId === "string" && UUID_RE.test(sessionId) ? sessionId : "";
    const fromStorage = getStoredSessionId(effectiveAlias);
    const nextSid = fromProp || fromStorage || safeRandomUUID();
    setSid(nextSid);
    setStoredSessionId(effectiveAlias, nextSid);
  }, [effectiveAlias, sessionId]);

  const ensureSessionId = useCallback((): string => {
    const existing = sid || (effectiveAlias ? getStoredSessionId(effectiveAlias) : "");
    if (existing) return existing;
    const nextSid = safeRandomUUID();
    setSid(nextSid);
    if (effectiveAlias) setStoredSessionId(effectiveAlias, nextSid);
    return nextSid;
  }, [sid, effectiveAlias]);

  // Lịch sử hội thoại + bắt đầu đoạn chat mới — chỉ có khi đã đăng nhập (khách không có phiên bền vững để tra lại).
  const userEmail = session?.user?.email ?? undefined;
  const [historyOpen, setHistoryOpen] = useState(false);
  const [historyItems, setHistoryItems] = useState<ChatHistoryItem[]>([]);
  const loadHistory = useCallback(async () => {
    if (!userEmail) return;
    try {
      const res = await fetchChatSessions({ userId: userEmail, limit: 50 });
      setHistoryItems(
        res.data.map((s) => ({
          id: s.id,
          title: s.title?.trim() || new Date(s.updated_at ?? s.created_at).toLocaleString(),
          assistant_alias: s.assistant_alias ?? "central",
        }))
      );
    } catch {
      // im lặng — hộp thoại lịch sử sẽ tự hiện "không có đoạn chat nào"
    }
  }, [userEmail]);
  const handleOpenHistory = useCallback(() => {
    setHistoryOpen(true);
    void loadHistory();
  }, [loadHistory]);
  const handleSelectHistorySession = useCallback(
    (sessionId: string) => {
      setSid(sessionId);
      if (effectiveAlias) setStoredSessionId(effectiveAlias, sessionId);
    },
    [effectiveAlias]
  );
  const handleNewChat = useCallback(() => {
    const nextSid = safeRandomUUID();
    setSid(nextSid);
    if (effectiveAlias) setStoredSessionId(effectiveAlias, nextSid);
  }, [effectiveAlias]);

  const onSendMessage = useMemo(() => {
    return createSendMessageHandler({
      ensureSessionId,
      getDocumentList: () =>
        uploadedFiles
          .filter((f): f is { name: string; url: string; status?: string } => !!f.url)
          .map((f) => ({ url: f.url, name: f.name })),
      clearUploadedFiles: () => setUploadedFiles([]),
      assistant: { baseUrl: assistant?.baseUrl, alias: effectiveAlias },
      userEmail: session?.user?.email ?? null,
      isLoggedIn: !!session?.user,
      activeProject: projectId && UUID_RE.test(projectId) ? { id: projectId } : null,
      getProjectFileUrl: () => "",
      getErrorStrings: () => ({
        errorAgentConnection: t("chat.errorAgentConnection"),
        errorBackendUnavailable: t("chat.errorBackendUnavailable"),
        errorInvalidRequest: t("chat.errorInvalidRequest"),
        errorInvalidResponse: t("chat.errorInvalidResponse"),
        errorCannotConnectBackend: t("chat.errorCannotConnectBackend"),
        errorCentralLlmConfig: t("chat.errorCentralLlmConfig"),
        sessionTitleAttachment: t("chat.sessionTitleAttachment"),
      }),
      locale,
    });
  }, [ensureSessionId, uploadedFiles, assistant?.baseUrl, effectiveAlias, session?.user, projectId, t, locale]);

  // Assistants in dropdown (excluding Central — default when none selected)
  const optionsForSelect = useMemo(() => {
    const displayName = (a: Assistant) => toolNameFor(a.alias, toolNames) ?? (a.name || a.alias);
    return assistants
      .filter((a) => a.health === "healthy" && !["central", "main"].includes(a.alias))
      .sort((a, b) => displayName(a).localeCompare(displayName(b)));
  }, [assistants, toolNames]);

  const selectedValid = optionsForSelect.some((a) => a.alias === selectedAlias);
  const valueForSelect = selectedValid ? selectedAlias : "";
  const floatingSampleSuggestions = useMemo(() => {
    const prompts = (assistant?.sample_prompts ?? [])
      .filter((p): p is string => typeof p === "string")
      .map((p) => p.trim())
      .filter(Boolean);
    if (prompts.length <= 2) return prompts;
    const shuffled = [...prompts];
    for (let i = shuffled.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [shuffled[i], shuffled[j]] = [shuffled[j], shuffled[i]];
    }
    return shuffled.slice(0, 2);
  }, [assistant?.sample_prompts]);

  return (
    <>
      {/* Open chat button */}
      <button
        type="button"
        data-floating-chat-toggle=""
        onClick={() => setOpen((p) => !p)}
        className="fixed right-6 bottom-12 z-[9998] flex h-14 w-14 items-center justify-center rounded-full bg-brand text-white shadow-lg transition hover:scale-105 hover:shadow-xl hover:bg-brand/90 focus:outline-none focus:ring-2 focus:ring-brand focus:ring-offset-2"
        title={t("chat.openChatWithCentral")}
        aria-label={t("chat.openChat")}
      >
        <Bot className="h-7 w-7" />
      </button>

      {/* Floating chat window */}
      <FloatingEmbedDialog
        open={open}
        onClose={() => setOpen(false)}
        sizeExpandable={allowExpandToFullPage}
        onExpandedChange={setExpanded}
        expandLabel={t("common.expand")}
        collapseLabel={t("common.collapse")}
        title={effectiveTitle}
        headerContent={
          isCentral ? (
            optionsForSelect.length > 0 ? (
              <Select
                value={valueForSelect}
                onValueChange={(v) => setSelectedAlias(v || "central")}
              >
                <SelectTrigger
                  className="h-8 flex-1 min-w-0 border-white/30 bg-white/10 text-white [&>span]:truncate gap-2"
                  aria-label={t("chat.selectAssistant")}
                >
                  <SelectValue placeholder={t("chat.assistantCentral")} />
                </SelectTrigger>
                <SelectContent className="z-[10000]" position="popper">
                  {optionsForSelect.map((a) => {
                    const ItemIcon = "Icon" in a ? (a as Assistant).Icon : Bot;
                    const itemName = toolNameFor(a.alias, toolNames) ?? (("name" in a ? a.name : null) ?? a.alias);
                    return (
                      <SelectItem key={a.alias} value={a.alias} className="cursor-pointer">
                        <span className="flex items-center gap-2 w-full min-w-0 whitespace-nowrap">
                          <ItemIcon className="h-4 w-4 shrink-0" />
                          <span className="truncate">{itemName}</span>
                        </span>
                      </SelectItem>
                    );
                  })}
                </SelectContent>
              </Select>
            ) : (
              <span className="truncate flex-1 font-semibold text-sm">{effectiveTitle}</span>
            )
          ) : (
            <span className="truncate flex-1 font-semibold text-sm">{effectiveTitle}</span>
          )
        }
        headerActions={
          <>
            {userEmail ? (
              <button
                type="button"
                onClick={handleOpenHistory}
                className="flex h-8 w-8 shrink-0 items-center justify-center rounded-md bg-white/20 text-white transition hover:bg-white/30"
                aria-label={t("chat.historyTitle")}
                title={t("chat.historyTitle")}
              >
                <History className="h-4 w-4" />
              </button>
            ) : null}
            <button
              type="button"
              onClick={handleNewChat}
              className="flex h-8 w-8 shrink-0 items-center justify-center rounded-md bg-white/20 text-white transition hover:bg-white/30"
              aria-label={t("chat.newChat")}
              title={t("chat.newChat")}
            >
              <MessageSquarePlus className="h-4 w-4" />
            </button>
          </>
        }
      >
        {assistantLoading ? (
          <div className="flex flex-1 items-center justify-center p-4 text-sm text-muted-foreground">
            {t("common.loading")}
          </div>
        ) : !assistant ? (
          <div className="flex flex-1 items-center justify-center p-4 text-sm text-muted-foreground">
            {t("chat.assistantNotFound")}
          </div>
        ) : (
          <ChatInterface
            key={`${effectiveAlias}-${sid || "no-sid"}`}
            className="h-full min-h-0 flex flex-col bg-background"
            assistantName={effectiveTitle}
            assistantAlias={assistant.alias}
            projectContext={null}
            sessionId={sid || undefined}
            forceFirstModel
            mergeMicIntoSendButton
            compactMessageText
            compactSuggestions
            onChatStart={() => {
              ensureSessionId();
            }}
            onFileUploaded={(f) => setUploadedFiles((prev) => [...prev, { ...f, status: "done" }])}
            uploadedFiles={uploadedFiles}
            onClearUploadedFiles={() => setUploadedFiles([])}
            onSendMessage={onSendMessage}
            models={(assistant.supported_models || []).map((m: { model_id: string; name?: string }) => ({
              model_id: m.model_id,
              name: m.name ?? m.model_id,
            }))}
            sampleSuggestions={floatingSampleSuggestions}
          />
        )}
      </FloatingEmbedDialog>

      {userEmail ? (
        <AssistantChatHistoryDialog
          isOpen={historyOpen}
          onOpenChange={setHistoryOpen}
          assistantAlias={effectiveAlias}
          assistantName={effectiveTitle}
          items={historyItems}
          onSelectSession={handleSelectHistorySession}
          onDeleteSuccess={loadHistory}
        />
      ) : null}
    </>
  );
}
