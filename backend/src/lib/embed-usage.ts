/**
 * Người dùng làm gì với kết quả của công cụ: chèn một đoạn mã chung vào trang của mọi công cụ nhúng thay vì sửa từng công cụ.
 *
 * Ba loại sự kiện (ai_portal.user_events, gửi qua POST /api/events):
 *   tool_result_shown   công cụ trả xong một lượt chạy: { rid, op, ok, status, ms }
 *   tool_result_action  { action: export | copy | print, format?, via?, rid? }; rid là lượt chạy thành công gần nhất trước đó
 *   tool_active         thời gian thật sự dùng: { seconds }
 * «Chạy lại» và «bỏ» suy ra khi phân tích (cùng op lặp lại, hoặc lượt chạy không có hành động nào theo sau trong cùng sessionKey).
 *
 * KHÔNG ghi: nội dung gửi đi hay nhận về, chữ đã chép, tên tệp, tham số trên địa chỉ, mã dự án.
 * Máy chủ bỏ qua khách và người đã tắt ghi nhật ký hành vi. Mặc định TẮT; bật bằng cấu hình TOOL_USAGE_EVENTS=on.
 */

/** Học liệu có nhật ký riêng đầy đủ (hoclieu.events): không ghi trùng hai nơi. */
const HAS_OWN_LOG = new Set(["hoclieu"])

export function isToolUsageOn(value: string | undefined | null): boolean {
  return value === "on"
}

/** Chạy trong trình duyệt: phải tự đủ, không dùng gì bên ngoài hàm. */
const CLIENT = `function(alias, base) {
  var w = window, d = document;
  if (/[?&]respond=/.test(w.location.search) || /\\/respond\\//.test(w.location.pathname)) return;
  var RUN = /(^|\\/)(ask|chat|ai|analy[sz]e|analysis|generate|check|scan|review|search|suggest|run|compute|cluster|auto-?assign|complete|import)(\\/|$|-)/i;
  var FORMATS = /^(docx?|xlsx?|csv|tsv|pdf|pptx?|png|svg|jpe?g|json|bib|ris|txt|md|html?|zip|sav|r|py)$/;
  var key = Math.random().toString(36).slice(2, 12) + w.Date.now().toString(36);
  var queue = [], active = 0, lastInput = 0, lastExport = 0, lastRun = "", rawFetch = w.fetch;
  function push(type, payload) {
    if (queue.length < 100) queue.push({ type: type, objectType: "tool", objectId: alias, source: "embed:" + alias, sessionKey: key, payload: payload });
  }
  function act(payload) {
    if (lastRun) payload.rid = lastRun;
    push("tool_result_action", payload);
  }
  function flush() {
    if (active >= 1) { push("tool_active", { seconds: Math.round(active) }); active = 0; }
    if (!queue.length) return;
    var batch = queue.splice(0, 50);
    try {
      rawFetch.call(w, base + "/api/events", { method: "POST", credentials: "same-origin", keepalive: true,
        headers: { "Content-Type": "application/json" }, body: JSON.stringify({ events: batch }) }).catch(function () {});
    } catch (e) {}
  }
  function opOf(url) {
    try {
      var path = new w.URL(url, w.location.href).pathname, mark = "/api/apps/" + alias + "/", at = path.indexOf(mark);
      if (at < 0) return null;
      var op = path.slice(at + mark.length).split("/").filter(Boolean).map(function (s) {
        return /^[a-z][a-z_-]{0,30}$/i.test(s) ? s.toLowerCase() : /^v[0-9]$/.test(s) ? s : ":id";
      }).slice(0, 6).join("/");
      return RUN.test(op) ? op : null;
    } catch (e) { return null; }
  }
  if (typeof rawFetch === "function") {
    w.fetch = function (input, init) {
      var result = rawFetch.apply(w, arguments);
      try {
        var method = String((init && init.method) || (input && input.method) || "GET").toUpperCase();
        var op = method === "POST" ? opOf(typeof input === "string" ? input : (input && (input.url || input.href)) || "") : null;
        if (op) {
          var t0 = w.Date.now();
          var done = function (ok, status) {
            var rid = Math.random().toString(36).slice(2, 12);
            if (ok) lastRun = rid;
            push("tool_result_shown", { rid: rid, op: op, ok: ok, status: status, ms: w.Date.now() - t0 });
          };
          result.then(function (r) { done(!!r.ok, r.status); }, function () { done(false, 0); });
        }
      } catch (e) {}
      return result;
    };
  }
  function exported(name) {
    var now = w.Date.now();
    if (now - lastExport < 300) return;
    lastExport = now;
    var ext = (/\\.([a-z0-9]{1,5})$/i.exec(name || "") || [])[1];
    ext = ext ? ext.toLowerCase() : "";
    act(FORMATS.test(ext) ? { action: "export", format: ext } : { action: "export" });
  }
  var anchor = w.HTMLAnchorElement && w.HTMLAnchorElement.prototype;
  if (anchor && anchor.click) {
    var click = anchor.click;
    anchor.click = function () {
      try { if (this.download) exported(this.download); } catch (e) {}
      return click.apply(this, arguments);
    };
  }
  d.addEventListener("click", function (e) {
    var a = e.target && e.target.closest && e.target.closest("a[download]");
    if (a) exported(a.download);
  }, true);
  d.addEventListener("copy", function (e) {
    var t = e.target || {};
    if (/^(INPUT|TEXTAREA)$/.test(t.tagName || "") || t.isContentEditable) return;
    act({ action: "copy", via: "select" });
  }, true);
  var clip = w.navigator && w.navigator.clipboard;
  if (clip && clip.writeText) {
    var write = clip.writeText;
    try {
      clip.writeText = function () {
        act({ action: "copy", via: "button" });
        return write.apply(clip, arguments);
      };
    } catch (e) {}
  }
  w.addEventListener("beforeprint", function () { act({ action: "print" }); });
  ["pointerdown", "keydown", "wheel", "touchstart"].forEach(function (type) {
    d.addEventListener(type, function () { lastInput = w.Date.now(); }, { capture: true, passive: true });
  });
  var ticks = 0;
  w.setInterval(function () {
    if (d.visibilityState === "visible" && lastInput && w.Date.now() - lastInput <= 60000) active += 5;
    if (++ticks % 12 === 0) flush();
  }, 5000);
  d.addEventListener("visibilitychange", function () { if (d.visibilityState === "hidden") flush(); });
  w.addEventListener("pagehide", flush);
}`

export function toolUsageScript(alias: string, basePath: string): string {
  const arg = (v: string) => JSON.stringify(v).replace(/</g, "\\u003c")
  return `<script data-portal-usage>try{(${CLIENT})(${arg(alias)},${arg(basePath)})}catch(e){}</script>`
}

export function injectToolUsage(html: string, alias: string, basePath: string): string {
  if (HAS_OWN_LOG.has(alias) || html.includes("data-portal-usage") || !html.includes("<head>")) return html
  return html.replace("<head>", () => "<head>" + toolUsageScript(alias, basePath))
}

const rid = (v: unknown) => (typeof v === "string" && /^[a-z0-9]{4,12}$/.test(v) ? { rid: v } : {})
const ACTIONS = new Set(["export", "copy", "print"])

/** Chỉ giữ các khoá đã khai, đúng kiểu. null = không hợp lệ, bỏ sự kiện. */
export function cleanToolUsagePayload(type: string, p: Record<string, unknown> | undefined): Record<string, unknown> | null {
  const src = p ?? {}
  const int = (v: unknown, max: number) => (typeof v === "number" && Number.isFinite(v) && v >= 0 ? Math.min(Math.round(v), max) : null)
  if (type === "tool_active") {
    const seconds = int(src.seconds, 600)
    return seconds ? { seconds } : null
  }
  if (type === "tool_result_shown") {
    if (typeof src.op !== "string" || !/^[a-z0-9_:/-]{1,120}$/.test(src.op)) return null
    return { ...rid(src.rid), op: src.op, ok: src.ok === true, status: int(src.status, 599), ms: int(src.ms, 3_600_000) }
  }
  if (typeof src.action !== "string" || !ACTIONS.has(src.action)) return null
  const out: Record<string, unknown> = { action: src.action }
  if (typeof src.format === "string" && /^[a-z0-9]{1,5}$/.test(src.format)) out.format = src.format
  if (src.via === "select" || src.via === "button") out.via = src.via
  return { ...out, ...rid(src.rid) }
}

export const TOOL_USAGE_TYPES = new Set<string>(["tool_result_shown", "tool_result_action", "tool_active"])
