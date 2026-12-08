"use client";

import React, { useState, useRef, useEffect, useCallback } from "react";
import { createPortal } from "react-dom";
import {
  MessageCircle,
  Mail,
  Headphones,
  Sparkles,
  Zap,
  HelpCircle,
  Bot,
  Wand2,
  Phone,
  MessagesSquare,
  Mic,
  X,
} from "lucide-react";
import type { EmbedSettings, ButtonIconType } from "@/types/settings";
import { API_CONFIG } from "@/constants/api";
import VoiceWaveform from "./VoiceWaveform";

const BUTTON_ICON_MAP: Record<ButtonIconType, React.ElementType> = {
  chat: MessageCircle,
  message: Mail,
  headset: Headphones,
  sparkle: Sparkles,
  bolt: Zap,
  help: HelpCircle,
  robot: Bot,
  wand: Wand2,
  phone: Phone,
  bubble: MessagesSquare,
};

interface WidgetPreviewProps {
  settings: EmbedSettings;
  chatbotTitle?: string;
  companyName?: string;
  companySlug?: string;
}

interface ChatMessage {
  role: "user" | "bot";
  content: string;
}

interface BookingReply {
  available_dates?: string[];
  receipt?: string;
  message: string;
  state: string | null;
  choices: { label: string; action: string }[];
  input_kind: string;
}

export default function WidgetPreview({
  settings,
  chatbotTitle,
  companyName,
  companySlug,
}: WidgetPreviewProps) {
  const [isOpen, setIsOpen] = useState(true);
  const [expanded, setExpanded] = useState(false);
  const [bookingEnabled, setBookingEnabled] = useState(false);
  const [booking, setBooking] = useState<BookingReply | null>(null);
  const [bookingDate, setBookingDate] = useState("");
  const bookingReceipt = useRef<string | null>(null);
  const sending = useRef(false);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [inputValue, setInputValue] = useState("");
  const [voiceStatus, setVoiceStatus] = useState("");
  const [isRecording, setIsRecording] = useState(false);
  const [isTranscribing, setIsTranscribing] = useState(false);
  const recorderRef = useRef<MediaRecorder | null>(null);
  const micRef = useRef<HTMLButtonElement>(null);
  const recordingTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [isLoading, setIsLoading] = useState(false);
  const [chatId, setChatId] = useState<string | null>(null);
  const messagesRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);

  useEffect(() => () => {
    if (recordingTimerRef.current) clearTimeout(recordingTimerRef.current);
    const recorder = recorderRef.current;
    if (recorder?.state === "recording") recorder.stop();
    recorder?.stream.getTracks().forEach((track) => track.stop());
  }, []);

  // Enter stops the recording: the focused microphone button handles it, or the page if nothing has focus.
  useEffect(() => {
    if (!isRecording) return;
    micRef.current?.focus();
    const stopOnEnter = (event: KeyboardEvent) => {
      if (event.key !== "Enter" || event.target !== document.body) return;
      event.preventDefault();
      if (recorderRef.current?.state === "recording") recorderRef.current.stop();
    };
    document.addEventListener("keydown", stopOnEnter);
    return () => document.removeEventListener("keydown", stopOnEnter);
  }, [isRecording]);

  const toggleRecording = async () => {
    if (recorderRef.current?.state === "recording") {
      recorderRef.current.stop();
      return;
    }
    if (!companySlug || !navigator.mediaDevices?.getUserMedia || !window.MediaRecorder) {
      setVoiceStatus("Voice recording is not supported in this browser.");
      return;
    }
    setVoiceStatus("");
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const mimeType = ["audio/webm", "audio/ogg", "audio/mp4"].find((type) => MediaRecorder.isTypeSupported(type));
      if (!mimeType) {
        stream.getTracks().forEach((track) => track.stop());
        throw new Error("Voice recording is not supported in this browser.");
      }
      const chunks: Blob[] = [];
      let recordingFailed = false;
      const recorder = new MediaRecorder(stream, { mimeType });
      recorderRef.current = recorder;
      recorder.ondataavailable = (event) => { if (event.data.size) chunks.push(event.data); };
      recorder.onerror = () => {
        recordingFailed = true;
        setVoiceStatus("Recording failed. Please try again.");
        if (recorder.state === "recording") recorder.stop();
      };
      recorder.onstop = async () => {
        if (recordingTimerRef.current) clearTimeout(recordingTimerRef.current);
        stream.getTracks().forEach((track) => track.stop());
        recorderRef.current = null;
        setIsRecording(false);
        if (recordingFailed) return;
        const audio = new Blob(chunks, { type: mimeType });
        if (!audio.size || audio.size > 10 * 1024 * 1024) {
          setVoiceStatus("Recording is empty or too large.");
          return;
        }
        setIsTranscribing(true);
        
        try {
          const response = await fetch(`${API_CONFIG.BASE_URL}/public/chatbot/${companySlug}/transcribe`, {
            method: "POST", headers: { "Content-Type": mimeType }, body: audio,
          });
          if (!response.ok) throw new Error((await response.json()).detail || "Transcription failed");
          const { transcript } = await response.json();
          setInputValue((previous) => [previous.trim(), transcript].filter(Boolean).join(" "));
          setVoiceStatus("");
          inputRef.current?.focus();
        } catch (error) {
          setVoiceStatus(error instanceof Error ? error.message : "Transcription failed.");
        } finally {
          setIsTranscribing(false);
        }
      };
      recorder.start();
      setIsRecording(true);
      
      recordingTimerRef.current = setTimeout(() => {
        if (recorder.state === "recording") recorder.stop();
      }, 60000);
    } catch (error) {
      setVoiceStatus(error instanceof Error ? error.message : "Microphone access failed.");
    }
  };

  const {
    theme,
    position,
    primaryColor,
    headerColor,
    welcomeText,
    subtitleText,
    placeholderText,
    showHeaderSubtitle,
    hideBranding,
    buttonIcon,
    chatTemplate,
    suggestedMessages,
  } = settings;

  const resolvedHeaderColor = headerColor || primaryColor;

  const colors =
    theme === "light"
      ? {
          bg: "#ffffff",
          bgInput: "#f4f4f5",
          text: "#18181b",
          textSecondary: "#3f3f46",
          textMuted: "#71717a",
          border: "#e4e4e7",
        }
      : {
          bg: "#09090b",
          bgInput: "#27272a",
          text: "#e4e4e7",
          textSecondary: "#a1a1aa",
          textMuted: "#71717a",
          border: "#27272a",
        };

  // Invert background to contrast with widget theme
  const previewBg =
    theme === "light"
      ? "linear-gradient(135deg, #1a1a2e 0%, #16213e 100%)"
      : "linear-gradient(135deg, #f0f0f0 0%, #e0e0e0 100%)";

  const placeholderBg =
    theme === "light" ? "rgba(255,255,255,0.1)" : "rgba(0,0,0,0.06)";
  const lineBg =
    theme === "light" ? "rgba(255,255,255,0.2)" : "rgba(0,0,0,0.08)";

  const title = chatbotTitle || companyName || "Chat Assistant";

  useEffect(() => {
    const list = messagesRef.current;
    if (list) list.scrollTop = list.scrollHeight;
  }, [messages.length, isLoading, expanded]);

  useEffect(() => {
    if (!companySlug) return;
    const controller = new AbortController();
    setBookingEnabled(false);
    fetch(`${API_CONFIG.BASE_URL}/public/chatbot/${companySlug}/booking`, { signal: controller.signal })
      .then(async (response) => {
        if (response.ok) {
          const { enabled } = await response.json();
          if (!controller.signal.aborted) setBookingEnabled(enabled);
        }
      })
      .catch(() => {});
    return () => controller.abort();
  }, [companySlug]);

  const sendMessage = useCallback(async (directMessage?: string, action?: string, shownText?: string) => {
    const msg = (directMessage || inputValue).trim();
    if (!msg || sending.current || !companySlug) return;

    sending.current = true;
    setInputValue("");
    setIsLoading(true);
    setMessages((prev) => [...prev, { role: "user", content: shownText || msg }]);

    try {
      const response = await fetch(
        `${API_CONFIG.BASE_URL}/public/chatbot/${companySlug}/chat`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            message: msg, chat_id: chatId, booking: { state: booking?.state, action, receipt: bookingReceipt.current, timezone: Intl.DateTimeFormat().resolvedOptions().timeZone },
          }),
        }
      );

      if (response.status === 410) {
        setBooking(null);
        setMessages((prev) => [...prev, {
          role: "bot", content: "Your booking session expired. Ask to book an appointment to start again.",
        }]);
        return;
      }
      if (!response.ok) throw new Error("Failed");
      if (response.headers.get("Content-Type")?.includes("application/json")) {
        const reply: BookingReply = await response.json();
        if (reply.receipt) bookingReceipt.current = reply.receipt;
        setBooking(reply);
        setBookingDate("");
        setMessages((prev) => [...prev, { role: "bot", content: reply.message }]);
        return;
      }

      if (response.headers.get("X-Booking-Closed")) setBooking(null);
      const reader = response.body?.getReader();
      if (!reader) throw new Error("No reader");
      const decoder = new TextDecoder();
      let fullResponse = "";
      let botMsgAdded = false;
      let pending = "";

      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        pending += decoder.decode(value, { stream: true });
        const lines = pending.split("\n");
        pending = lines.pop() ?? "";

        for (const line of lines) {
          if (!line.startsWith("data: ")) continue;
          const data = JSON.parse(line.slice(6));
          if (data.type === "start") {
            setChatId(data.chat_id);
          } else if (data.type === "chunk" && data.content) {
            fullResponse += data.content;
            const message: ChatMessage = { role: "bot", content: fullResponse };
            if (botMsgAdded) {
              setMessages((prev) => [...prev.slice(0, -1), message]);
            } else {
              botMsgAdded = true;
              setMessages((prev) => [...prev, message]);
            }
          } else if (data.type === "error") {
            throw new Error(data.error);
          }
        }
      }
    } catch {
      setMessages((prev) => [
        ...prev,
        { role: "bot", content: "Sorry, something went wrong. Please try again." },
      ]);
    } finally {
      sending.current = false;
      setIsLoading(false);
    }
  }, [inputValue, companySlug, chatId, booking]);

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === "Enter" && !e.shiftKey) {
      e.preventDefault();
      sendMessage();
    }
  };

  const BotAvatar = () => null;

  const ButtonIconSvg = () => {
    const IconComp = BUTTON_ICON_MAP[buttonIcon] || MessageCircle;
    return <IconComp size={24} color="white" strokeWidth={2} />;
  };

  // Lightweight markdown → HTML (matches embed.js renderMarkdown exactly)
  const renderMarkdown = useCallback((text: string): string => {
    // Escape HTML
    const div = document.createElement("div");
    div.textContent = text;
    let html = div.innerHTML;

    // Code blocks
    html = html.replace(/```(\w*)\n?([\s\S]*?)```/g, (_m: string, _l: string, code: string) =>
      `<pre style="background:${colors.bgInput};padding:10px 12px;border-radius:8px;overflow-x:auto;margin:6px 0;font-size:13px;line-height:1.5;font-family:ui-monospace,SFMono-Regular,Menlo,monospace;white-space:pre-wrap;word-break:break-word"><code>${code.trim()}</code></pre>`
    );
    // Inline code
    html = html.replace(/`([^`]+)`/g, `<code style="background:${colors.bgInput};padding:1px 5px;border-radius:4px;font-size:13px;font-family:ui-monospace,SFMono-Regular,Menlo,monospace">$1</code>`);
    // Bold
    html = html.replace(/\*\*(.+?)\*\*/g, `<strong style="font-weight:600;color:${colors.text}">$1</strong>`);
    // Italic
    html = html.replace(/(?<!\*)\*(?!\*)(.+?)(?<!\*)\*(?!\*)/g, "<em>$1</em>");
    // Headings → bold
    html = html.replace(/^#{1,6}\s+(.+)$/gm, `<strong style="font-weight:600;color:${colors.text}">$1</strong>`);
    // Unordered lists
    html = html.replace(/^[*-]\s+(.+)$/gm, '<li style="margin-bottom:2px;line-height:1.5">$1</li>');
    html = html.replace(/((?:<li[^>]*>.*?<\/li>\s*)+)/g, '<ul style="margin:4px 0;padding:0 0 0 20px;list-style:disc">$1</ul>');
    // Ordered lists
    html = html.replace(/^\d+\.\s+(.+)$/gm, '<li style="margin-bottom:2px;line-height:1.5">$1</li>');
    html = html.replace(/(?<!<\/ul>)\s*((?:<li[^>]*>.*?<\/li>\s*)+)/g, '<ol style="margin:4px 0;padding:0 0 0 20px;list-style:decimal">$1</ol>');
    // Line breaks
    html = html.replace(/\n/g, "<br>");
    html = html.replace(/<br>\s*(<\/?(?:ul|ol|li|pre))/g, "$1");
    html = html.replace(/(<\/(?:ul|ol|pre)>)\s*<br>/g, "$1");
    return html;
  }, [colors]);

  const BotMarkdown = ({ content }: { content: string }) => (
    <span dangerouslySetInnerHTML={{ __html: renderMarkdown(content) }} />
  );

  const showWelcome = messages.length === 0;
  const bookingChoices = booking?.choices.filter((choice) => choice.action !== "cancel") ?? [];

  // Template-specific styles
  const getModalStyles = (): React.CSSProperties => {
    const base: React.CSSProperties = {
      width: 420,
      maxWidth: "calc(100% - 40px)",
      height: 600,
      maxHeight: "calc(100% - 100px)",
      background: colors.bg,
      boxShadow: `0 20px 50px rgba(0,0,0,${theme === "light" ? 0.15 : 0.5})`,
      bottom: 88,
      [position === "left" ? "left" : "right"]: 20,
      zIndex: 20,
      opacity: isOpen ? 1 : 0,
      visibility: isOpen ? "visible" : "hidden",
      transform: isOpen ? "translateY(0)" : "translateY(10px)",
    };

    if (expanded) {
      Object.assign(base, {
        position: "fixed", bottom: "max(24px, env(safe-area-inset-bottom))",
        width: 620, height: 720, maxWidth: "calc(100vw - 40px)", maxHeight: "var(--booking-expanded-height, calc(100dvh - 48px))",
        zIndex: 999999,
        fontFamily: "-apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif",
      });
    }

    if (chatTemplate === "bubbles") {
      return { ...base, borderRadius: 24 };
    }
    if (chatTemplate === "minimal") {
      return { ...base, borderRadius: 8, border: `1px solid ${colors.border}`, boxShadow: `0 8px 30px rgba(0,0,0,${theme === "light" ? 0.1 : 0.4})` };
    }
    return { ...base, borderRadius: 16 };
  };

  const getHeaderStyles = (): React.CSSProperties => {
    if (chatTemplate === "bubbles") {
      return {
        padding: "20px 16px",
        background: resolvedHeaderColor,
      };
    }
    if (chatTemplate === "minimal") {
      return {
        padding: "14px 16px",
        background: colors.bg,
        borderBottom: `1px solid ${colors.border}`,
      };
    }
    return {
      padding: 16,
      background: resolvedHeaderColor,
    };
  };

  const getInputWrapperStyles = (): React.CSSProperties => {
    if (chatTemplate === "bubbles") {
      return {
        background: colors.bgInput,
        borderRadius: 28,
        padding: "8px 8px 8px 18px",
      };
    }
    if (chatTemplate === "minimal") {
      return {
        background: "transparent",
        border: `1px solid ${colors.border}`,
        borderRadius: 8,
        padding: "8px 8px 8px 12px",
      };
    }
    return {
      background: colors.bgInput,
      borderRadius: 24,
      padding: "8px 8px 8px 16px",
    };
  };

  const renderHeader = () => {
    const resize = (
      <button type="button" aria-pressed={expanded}
        aria-label={expanded ? "Restore chat size" : "Expand chat"}
        title={expanded ? "Restore chat size" : "Expand chat"}
        className="flex h-8 w-8 items-center justify-center rounded-md hover:opacity-80"
        style={{ color: chatTemplate === "minimal" ? colors.textMuted : "#fff" }}
        onClick={() => setExpanded(!expanded)}>
        <svg width={chatTemplate === "minimal" ? 16 : 18} height={chatTemplate === "minimal" ? 16 : 18} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2}>
          <path d={expanded ? "M4 9h5V4 M20 9h-5V4 M15 20v-5h5 M9 20v-5H4" : "M9 4H4v5 M15 4h5v5 M20 15v5h-5 M4 15v5h5"} />
        </svg>
      </button>
    );
    const close = () => { setIsOpen(false); setExpanded(false); };
    if (chatTemplate === "minimal") {
      return (
        <div
          className="flex items-center justify-between flex-shrink-0"
          style={getHeaderStyles()}
        >
          <div className="flex items-center gap-2.5">
            <div>
              <div style={{ fontSize: 14, fontWeight: 600, color: colors.text }}>
                {title}
              </div>
              {showHeaderSubtitle && subtitleText && (
                <div style={{ fontSize: 11, color: colors.textMuted, marginTop: 1 }}>
                  {subtitleText}
                </div>
              )}
            </div>
          </div>
          <div className="flex items-center gap-1">
          {resize}
          <button type="button" aria-label="Close chat"
            onClick={close}
            className="flex items-center justify-center transition-colors"
            style={{
              width: 28,
              height: 28,
              borderRadius: 6,
              background: "transparent",
              border: "none",
              cursor: "pointer",
              color: colors.textMuted,
            }}
          >
            <svg width={16} height={16} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2}>
              <line x1="18" y1="6" x2="6" y2="18" />
              <line x1="6" y1="6" x2="18" y2="18" />
            </svg>
          </button>
          </div>
        </div>
      );
    }

    if (chatTemplate === "bubbles") {
      return (
        <div
          className="flex items-center justify-between flex-shrink-0"
          style={getHeaderStyles()}
        >
          <div className="flex items-center gap-3">
            <div>
              <div style={{ fontSize: 16, fontWeight: 600, color: "#ffffff" }}>
                {title}
              </div>
              {showHeaderSubtitle && subtitleText && (
                <div style={{ fontSize: 12, color: "rgba(255, 255, 255, 0.7)", marginTop: 2 }}>
                  {subtitleText}
                </div>
              )}
            </div>
          </div>
          <div className="flex items-center gap-1">
          {resize}
          <button type="button" aria-label="Close chat"
            onClick={close}
            className="flex items-center justify-center transition-colors"
            style={{
              width: 32,
              height: 32,
              borderRadius: 16,
              background: "rgba(255,255,255,0.15)",
              border: "none",
              cursor: "pointer",
              color: "rgba(255, 255, 255, 0.8)",
            }}
          >
            <svg width={16} height={16} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2.5}>
              <line x1="18" y1="6" x2="6" y2="18" />
              <line x1="6" y1="6" x2="18" y2="18" />
            </svg>
          </button>
          </div>
        </div>
      );
    }

    // Default header
    return (
      <div
        className="flex items-center justify-between flex-shrink-0"
        style={getHeaderStyles()}
      >
        <div>
          <div style={{ fontSize: 16, fontWeight: 500, color: "#ffffff" }}>
            {title}
          </div>
          {showHeaderSubtitle && subtitleText && (
            <div style={{ fontSize: 12, color: "rgba(255, 255, 255, 0.7)", marginTop: 2 }}>
              {subtitleText}
            </div>
          )}
        </div>
        <div className="flex items-center gap-1">
        {resize}
        <button type="button" aria-label="Close chat"
          onClick={close}
          className="flex items-center justify-center transition-colors"
          style={{
            width: 32,
            height: 32,
            borderRadius: 8,
            background: "transparent",
            border: "none",
            cursor: "pointer",
            color: "rgba(255, 255, 255, 0.7)",
          }}
        >
          <svg width={18} height={18} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2}>
            <line x1="18" y1="6" x2="6" y2="18" />
            <line x1="6" y1="6" x2="18" y2="18" />
          </svg>
        </button>
        </div>
      </div>
    );
  };

  const renderMessage = (msg: ChatMessage, i: number) => {
    const isUser = msg.role === "user";
    const streamCursor = isLoading && !isUser && i === messages.length - 1 && (
      <span
        style={{
          display: "inline-block",
          width: 2,
          height: 14,
          background: colors.textMuted,
          marginLeft: 2,
          verticalAlign: "text-bottom",
          animation: "rag-preview-blink 0.8s infinite",
        }}
      />
    );

    if (chatTemplate === "bubbles") {
      return isUser ? (
        <div key={i} style={{ alignSelf: "flex-end", maxWidth: "80%", marginBottom: 10 }}>
          <div
            style={{
              background: primaryColor,
              color: "#ffffff",
              borderRadius: "20px 20px 4px 20px",
              padding: "10px 16px",
              fontSize: 14,
              whiteSpace: "pre-wrap",
              wordBreak: "break-word",
              lineHeight: 1.5,
            }}
          >
            {msg.content}
          </div>
        </div>
      ) : (
        <div key={i} className="flex items-end gap-2" style={{ maxWidth: "80%", marginBottom: 10 }}>
          <BotAvatar />
          <div
            style={{
              background: colors.bgInput,
              color: colors.text,
              borderRadius: "20px 20px 20px 4px",
              padding: "10px 16px",
              fontSize: 14,
              lineHeight: 1.5,
              wordBreak: "break-word",
            }}
          >
            <BotMarkdown content={msg.content} />
            {streamCursor}
          </div>
        </div>
      );
    }

    if (chatTemplate === "minimal") {
      return isUser ? (
        <div key={i} style={{ alignSelf: "flex-end", maxWidth: "85%", marginBottom: 6 }}>
          <div
            style={{
              background: theme === "light" ? "#f0f0f0" : "#1a1a1e",
              color: colors.text,
              borderRadius: 6,
              padding: "8px 12px",
              fontSize: 13,
              whiteSpace: "pre-wrap",
              wordBreak: "break-word",
              lineHeight: 1.5,
            }}
          >
            {msg.content}
          </div>
        </div>
      ) : (
        <div key={i} className="flex items-start gap-2" style={{ maxWidth: "85%", marginBottom: 6 }}>
          <BotAvatar />
          <div
            style={{
              color: colors.textSecondary,
              padding: "6px 0",
              fontSize: 13,
              lineHeight: 1.6,
              wordBreak: "break-word",
            }}
          >
            <BotMarkdown content={msg.content} />
            {streamCursor}
          </div>
        </div>
      );
    }

    // Default template
    return isUser ? (
      <div key={i} style={{ alignSelf: "flex-end", maxWidth: "85%", marginBottom: 8 }}>
        <div
          style={{
            background: colors.bgInput,
            color: colors.text,
            borderRadius: 18,
            padding: "10px 14px",
            fontSize: 14,
            whiteSpace: "pre-wrap",
            wordBreak: "break-word",
          }}
        >
          {msg.content}
        </div>
      </div>
    ) : (
      <div key={i} className="flex items-start gap-2" style={{ maxWidth: "85%", marginBottom: 8 }}>
        <BotAvatar />
        <div
          style={{
            fontSize: 14,
            color: colors.textSecondary,
            padding: "4px 0",
            lineHeight: 1.6,
            wordBreak: "break-word",
          }}
        >
          <BotMarkdown content={msg.content} />
          {streamCursor}
        </div>
      </div>
    );
  };

  const isBubbles = chatTemplate === "bubbles";
  const isMinimal = chatTemplate === "minimal";
  const filteredSuggestions = (suggestedMessages ?? []).filter((s) => s.trim().length > 0);
  const suggestionBorder = theme === "light" ? "#d4d4d8" : "#3f3f46";

  const renderSuggestions = () => {
    if (filteredSuggestions.length === 0) return null;
    return (
      <div style={{ display: "flex", flexDirection: "column", gap: 8, alignItems: "flex-start", padding: "12px 0" }}>
        {filteredSuggestions.map((msg, i) => (
          <button
            key={i}
            onClick={() => sendMessage(msg)}
            style={{
              padding: "8px 14px",
              fontSize: 13,
              borderRadius: 10,
              border: `1.5px solid ${suggestionBorder}`,
              background: "transparent",
              color: colors.text,
              cursor: "pointer",
              textAlign: "left",
              transition: "all 0.15s",
              fontFamily: "inherit",
              lineHeight: 1.4,
            }}
            onMouseEnter={(e) => { e.currentTarget.style.borderColor = primaryColor; e.currentTarget.style.color = primaryColor; }}
            onMouseLeave={(e) => { e.currentTarget.style.borderColor = suggestionBorder; e.currentTarget.style.color = colors.text; }}
          >
            {msg}
          </button>
        ))}
      </div>
    );
  };

  const renderWelcome = () => {
    const hasSuggestions = filteredSuggestions.length > 0;
    const centerStyle: React.CSSProperties = !hasSuggestions
      ? { flex: 1, display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center", textAlign: "center" }
      : {};

    return (
      <div className="flex-1 flex flex-col" style={{ padding: isBubbles ? 24 : 20 }}>
        <div style={centerStyle}>
          {welcomeText && (
            <div style={{ fontSize: isMinimal ? 14 : 15, fontWeight: isBubbles ? 500 : 400, color: isBubbles ? colors.text : colors.textSecondary, marginBottom: 4 }}>
              {welcomeText}
            </div>
          )}
          {subtitleText && (
            <div style={{ fontSize: isMinimal ? 12 : 13, color: colors.textMuted, marginBottom: 4 }}>{subtitleText}</div>
          )}
        </div>
        {renderSuggestions()}
      </div>
    );
  };

  // isBubbles / isMinimal moved above renderWelcome

  const renderSendButton = () => {
    const disabled = !inputValue.trim() || isLoading;

    if (chatTemplate === "bubbles") {
      return (
        <button
          onClick={() => sendMessage()}
          disabled={disabled}
          className="flex items-center justify-center flex-shrink-0"
          style={{
            width: 34,
            height: 34,
            borderRadius: "50%",
            border: "none",
            cursor: disabled ? "not-allowed" : "pointer",
            background: disabled ? colors.bgInput : primaryColor,
            color: disabled ? colors.textMuted : "#ffffff",
            transition: "all 0.15s",
          }}
        >
          <svg width={16} height={16} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2}>
            <line x1="22" y1="2" x2="11" y2="13" />
            <polygon points="22 2 15 22 11 13 2 9 22 2" />
          </svg>
        </button>
      );
    }

    if (chatTemplate === "minimal") {
      return (
        <button
          onClick={() => sendMessage()}
          disabled={disabled}
          className="flex items-center justify-center flex-shrink-0"
          style={{
            width: 30,
            height: 30,
            borderRadius: 6,
            border: "none",
            cursor: disabled ? "not-allowed" : "pointer",
            background: disabled ? "transparent" : primaryColor,
            color: disabled ? colors.textMuted : "#ffffff",
            opacity: disabled ? 0.4 : 1,
            transition: "all 0.15s",
          }}
        >
          <svg width={14} height={14} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2}>
            <line x1="22" y1="2" x2="11" y2="13" />
            <polygon points="22 2 15 22 11 13 2 9 22 2" />
          </svg>
        </button>
      );
    }

    // Default
    return (
      <button
        onClick={() => sendMessage()}
        disabled={disabled}
        className="flex items-center justify-center flex-shrink-0"
        style={{
          width: 32,
          height: 32,
          borderRadius: "50%",
          border: "none",
          cursor: disabled ? "not-allowed" : "pointer",
          background: "transparent",
          color: colors.textMuted,
          opacity: disabled ? 0.3 : 1,
          transition: "all 0.15s",
        }}
      >
        <svg width={18} height={18} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2}>
          <line x1="22" y1="2" x2="11" y2="13" />
          <polygon points="22 2 15 22 11 13 2 9 22 2" />
        </svg>
      </button>
    );
  };

  const modal = (
    <div
      className="rag-preview-modal absolute flex flex-col overflow-hidden transition-all duration-200"
      style={getModalStyles()}
      onKeyDown={(event) => {
        if (event.key === "Escape" && expanded) {
          event.stopPropagation();
          setExpanded(false);
        }
      }}
    >
      {/* Header */}
      {renderHeader()}

      {/* Messages area */}
      <div
        ref={messagesRef}
        className="flex-1 flex flex-col overflow-y-auto"
        style={{ padding: chatTemplate === "minimal" ? "12px 14px" : "8px 16px" }}
      >
        {showWelcome ? renderWelcome() : (
          <>
            {messages.map((msg, i) => renderMessage(msg, i))}
            {isLoading && messages[messages.length - 1]?.role === "user" && (
              <div className="flex items-start gap-2" style={{ marginBottom: 8 }}>
                <BotAvatar />
                <div className="flex gap-1" style={{ padding: "8px 0" }}>
                  {[0, 1, 2].map((d) => (
                    <div
                      key={d}
                      style={{
                        width: 6,
                        height: 6,
                        background: colors.textMuted,
                        borderRadius: "50%",
                        animation: `rag-preview-bounce 1.4s infinite ease-in-out`,
                        animationDelay: `${-0.32 + d * 0.16}s`,
                      }}
                    />
                  ))}
                </div>
              </div>
            )}
            {!messages.some((m) => m.role === "user") && renderSuggestions()}
            {booking?.state && !isLoading && (booking.available_dates?.length || bookingChoices.length > 0) && (
              <div className="mb-3 flex max-h-48 shrink-0 flex-wrap gap-1.5 overflow-y-auto">
                {Boolean(booking.available_dates?.length) && (
                  <>
                    <select aria-label="Appointment date" value={bookingDate}
                      onChange={(event) => setBookingDate(event.target.value)}
                      className="appearance-none rounded-lg border py-1 pl-2.5 pr-8 text-sm"
                      style={{ background: `${colors.bg} url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='12' height='12' viewBox='0 0 24 24' fill='none' stroke='%236b7280' stroke-width='2.5' stroke-linecap='round' stroke-linejoin='round'%3E%3Cpath d='m6 9 6 6 6-6'/%3E%3C/svg%3E") no-repeat right 10px center`, color: colors.text, borderColor: colors.border }}>
                      <option value="">Choose a date</option>
                      {booking.available_dates?.map((day) => (
                        <option key={day} value={day}>{new Date(day + "T12:00:00").toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric" })}</option>
                      ))}
                    </select>
                    <button type="button" disabled={!bookingDate} onClick={() => sendMessage(bookingDate, undefined, new Date(bookingDate + "T12:00:00").toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric" }))}
                      className="rounded-lg border px-2 py-1 text-sm disabled:opacity-50"
                      style={{ color: colors.text, borderColor: colors.border }}>Show times</button>
                  </>
                )}
                {bookingChoices.map((choice) => (
                  <button type="button" key={choice.action} onClick={() => sendMessage(choice.label, choice.action)}
                    className="rounded-lg border px-2 py-1 text-sm"
                    style={{
                      color: colors.text,
                      borderColor: choice.action === "confirm" ? primaryColor : colors.border,
                      background: choice.action === "confirm" ? colors.bgInput : undefined,
                      fontWeight: choice.action === "confirm" ? 600 : undefined,
                    }}>{choice.label}</button>
                ))}
              </div>
            )}
          </>
        )}
      </div>

      {bookingEnabled && !booking?.state && (
        <button type="button" onClick={() => sendMessage("Book an appointment", "start")} disabled={isLoading}
          className="mx-4 mt-2 self-start rounded-lg border px-2.5 py-1.5 text-sm disabled:opacity-50"
          style={{ color: colors.text, borderColor: colors.border }}>Book an appointment</button>
      )}

      {/* Input area */}
      <div style={{ padding: chatTemplate === "minimal" ? "12px 14px" : 16, flexShrink: 0 }}>
        <div className="flex items-center" style={getInputWrapperStyles()}>
          {isRecording && recorderRef.current && <VoiceWaveform stream={recorderRef.current.stream} color={primaryColor} />}
          {isTranscribing && (
            <div role="status" aria-label="Transcribing" className="flex items-center" style={{ flex: 1, minWidth: 0, gap: 2, height: 32, overflow: "hidden" }}>
              {Array.from({ length: 60 }, (_, i) => (
                <i key={i} style={{ flex: "0 0 3px", height: "100%", borderRadius: 2, background: primaryColor, transform: "scaleY(.12)", animation: `rag-wave 1.1s ease-in-out ${((i % 12) * 0.09).toFixed(2)}s infinite` }} />
              ))}
            </div>
          )}
          <style>{"@keyframes rag-wave { 0%, 100% { transform: scaleY(.12); opacity: .5; } 50% { transform: scaleY(.85); opacity: 1; } }"}</style>
          <textarea
            ref={inputRef}
            value={inputValue}
            onChange={(e) => setInputValue(e.target.value)}
            onKeyDown={handleKeyDown}
            placeholder={placeholderText}
            inputMode={booking?.input_kind === "email" ? "email" : booking?.input_kind === "phone" ? "tel" : "text"}
            rows={1}
            style={{
              flex: 1,
              border: "none",
              background: "transparent",
              color: colors.text,
              fontSize: chatTemplate === "minimal" ? 13 : 14,
              resize: "none",
              outline: "none",
              maxHeight: 80,
              minHeight: 20,
              lineHeight: "20px",
              padding: 0,
              fontFamily: "inherit",
              display: isRecording || isTranscribing ? "none" : "flex",
              alignItems: "center",
            }}
          />
          <button ref={micRef} type="button" onClick={toggleRecording} disabled={isTranscribing || !companySlug}
            aria-label={isRecording ? "Stop voice recording" : "Start voice recording"}
            aria-pressed={isRecording} title={isRecording ? "Stop recording" : "Record voice message"}
            className="flex items-center justify-center flex-shrink-0 disabled:opacity-40"
            style={{ width: 30, height: 30, color: isRecording ? primaryColor : colors.textMuted }}>
            <Mic size={18} />
          </button>
          {renderSendButton()}
        </div>
        {voiceStatus && <div role="status" aria-live="polite" style={{ fontSize: 11, color: colors.textMuted, paddingTop: 4 }}>{voiceStatus}</div>}
      </div>

      {/* Powered by */}
      {!hideBranding && (
        <div
          className="text-center"
          style={{
            padding: 8,
            fontSize: 10,
            color: colors.textMuted,
            borderTop: `1px solid ${colors.border}`,
          }}
        >
          Powered by Multi-Agent RAG SaaS
        </div>
      )}
    </div>
  );

  return (
    <div
      className="relative w-full overflow-hidden rounded-lg"
      style={{
        height: 720,
        background: previewBg,
        fontFamily:
          "-apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif",
      }}
    >
      {/* Fake page content placeholders */}
      <div className="p-5">
        <div
          style={{
            background: placeholderBg,
            borderRadius: 12,
            padding: 16,
            marginBottom: 12,
          }}
        >
          <div style={{ height: 8, background: lineBg, borderRadius: 4, width: "60%", marginBottom: 8 }} />
          <div style={{ height: 8, background: lineBg, borderRadius: 4, width: "80%" }} />
        </div>
        <div style={{ background: placeholderBg, borderRadius: 12, padding: 16 }}>
          <div style={{ height: 8, background: lineBg, borderRadius: 4, marginBottom: 8 }} />
          <div style={{ height: 8, background: lineBg, borderRadius: 4, width: "80%", marginBottom: 8 }} />
          <div style={{ height: 8, background: lineBg, borderRadius: 4, width: "60%" }} />
        </div>
      </div>

      {/* Toggle Button */}
      <button
        onClick={() => setIsOpen(!isOpen)}
        className="absolute flex items-center justify-center transition-transform hover:scale-105"
        style={{
          width: 56,
          height: 56,
          borderRadius: chatTemplate === "minimal" ? 12 : "50%",
          background: primaryColor,
          border: "none",
          cursor: "pointer",
          boxShadow: `0 4px 20px rgba(0,0,0,${theme === "light" ? 0.15 : 0.4})`,
          bottom: 20,
          [position === "left" ? "left" : "right"]: 20,
          zIndex: 10,
        }}
      >
        {/* Chat icon — animates out when open */}
        <span
          style={{
            position: "absolute",
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            opacity: isOpen ? 0 : 1,
            transform: isOpen ? "scale(0) rotate(90deg)" : "scale(1) rotate(0deg)",
            transition: "opacity 0.3s ease, transform 0.4s cubic-bezier(0.4, 0, 0.2, 1)",
          }}
        >
          <ButtonIconSvg />
        </span>
        {/* Close icon — animates in when open */}
        <span
          style={{
            position: "absolute",
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            opacity: isOpen ? 1 : 0,
            transform: isOpen ? "scale(1) rotate(0deg)" : "scale(0) rotate(-90deg)",
            transition: "opacity 0.3s ease, transform 0.4s cubic-bezier(0.4, 0, 0.2, 1)",
          }}
        >
          <X size={24} color="white" strokeWidth={2} />
        </span>
      </button>

      {expanded ? createPortal(modal, document.body) : modal}

      {/* Animations */}
      <style>{`
        @media (max-width: 480px) {
          .rag-preview-modal { --booking-expanded-height: min(78dvh, calc(100dvh - 48px)); }
        }
        @keyframes rag-preview-blink {
          0%, 50% { opacity: 1; }
          51%, 100% { opacity: 0; }
        }
        @keyframes rag-preview-bounce {
          0%, 80%, 100% { opacity: 0.4; }
          40% { opacity: 1; }
        }
      `}</style>
    </div>
  );
}
