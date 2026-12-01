"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { ArrowRight, MessageSquareText, RotateCcw, Send, Sparkles, X } from "lucide-react";
import { useAuth } from "@/features/auth/auth-context";
import { friendlyErrorMessage } from "@/lib/labels";
import { analyticsApi, type AssistantChatResponse } from "./analytics-api";

interface ChatMessage {
  id: string;
  role: "user" | "assistant";
  text: string;
  metrics?: Array<{ label: string; value: string }>;
  links?: Array<{ label: string; href: string }>;
  suggestions?: string[];
  disclosure?: string;
}

const STARTER_PROMPTS = [
  "How are my sales and profit this quarter?",
  "Any profit leaks or risks right now?",
  "Which products are best-selling?",
  "What items need reordering?",
  "Pending COD & courier performance?",
];

export function VelnoraChatbot() {
  const { session } = useAuth();
  const tenantId = session?.activeTenant.id ?? "";
  const storeName = session?.activeTenant.name ?? "your store";

  const [open, setOpen] = useState(false);
  const [input, setInput] = useState("");
  const [sending, setSending] = useState(false);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const scrollRef = useRef<HTMLDivElement>(null);

  // Reset conversation whenever business tenant switches or user signs out
  useEffect(() => {
    setMessages([
      {
        id: "welcome",
        role: "assistant",
        text: `Hi ${session?.user.fullName?.split(" ")[0] ?? "there"}! Ask me anything about ${storeName} — sales, margins, profit leaks, slow-moving stock, reorder quantities, couriers, or COD payouts.`,
        suggestions: STARTER_PROMPTS.slice(0, 4),
      },
    ]);
  }, [tenantId, storeName, session?.user.fullName]);

  useEffect(() => {
    if (open && scrollRef.current) {
      scrollRef.current.scrollTop = scrollRef.current.scrollHeight;
    }
  }, [messages, open, sending]);

  if (!session) return null;

  async function sendPrompt(rawText: string) {
    const trimmed = rawText.trim();
    if (!trimmed || sending) return;

    const userMsg: ChatMessage = {
      id: `u-${Date.now()}`,
      role: "user",
      text: trimmed,
    };
    setMessages((prev) => [...prev, userMsg]);
    setInput("");
    setSending(true);

    try {
      const res: AssistantChatResponse = await analyticsApi.askAssistant(trimmed);
      setMessages((prev) => [
        ...prev,
        {
          id: `a-${Date.now()}`,
          role: "assistant",
          text: res.reply,
          metrics: res.metrics,
          links: res.links,
          suggestions: res.suggestions,
          disclosure: res.disclosure,
        },
      ]);
    } catch (err) {
      setMessages((prev) => [
        ...prev,
        {
          id: `e-${Date.now()}`,
          role: "assistant",
          text: friendlyErrorMessage(err, "I couldn't reach your store data right now. Please try again."),
          suggestions: STARTER_PROMPTS.slice(0, 3),
        },
      ]);
    } finally {
      setSending(false);
    }
  }

  function resetChat() {
    setMessages([
      {
        id: `welcome-${Date.now()}`,
        role: "assistant",
        text: `Conversation cleared. What would you like to inspect in ${storeName}?`,
        suggestions: STARTER_PROMPTS.slice(0, 4),
      },
    ]);
  }

  return (
    <div className="fixed bottom-20 right-4 z-40 lg:bottom-6 lg:right-6 print:hidden">
      {open ? (
        <section
          aria-label="Velnora Business Assistant"
          className="flex h-[32rem] max-h-[calc(100dvh-7rem)] w-[calc(100vw-2rem)] max-w-[24rem] flex-col overflow-hidden rounded-2xl border border-forest/20 bg-white shadow-2xl"
        >
          {/* Header */}
          <header className="flex items-center justify-between gap-2 bg-forest px-4 py-3 text-ivory">
            <div className="flex min-w-0 items-center gap-2.5">
              <span className="grid size-8 shrink-0 place-items-center rounded-full bg-champagne/25 text-champagne">
                <Sparkles className="size-4" aria-hidden />
              </span>
              <div className="min-w-0">
                <p className="truncate text-sm font-semibold">Velnora Assistant</p>
                <p className="truncate text-[11px] text-ivory/75">{storeName} · Personal business Q&amp;A</p>
              </div>
            </div>
            <div className="flex items-center gap-1">
              <button
                type="button"
                aria-label="Reset conversation"
                onClick={resetChat}
                className="grid size-8 place-items-center rounded-full text-ivory/75 hover:bg-ivory/10 hover:text-ivory"
              >
                <RotateCcw className="size-4" aria-hidden />
              </button>
              <button
                type="button"
                aria-label="Close assistant"
                onClick={() => setOpen(false)}
                className="grid size-8 place-items-center rounded-full text-ivory/75 hover:bg-ivory/10 hover:text-ivory"
              >
                <X className="size-4" aria-hidden />
              </button>
            </div>
          </header>

          {/* Messages */}
          <div ref={scrollRef} className="flex-1 space-y-3 overflow-y-auto bg-ivory/45 p-3.5">
            {messages.map((m) => (
              <div key={m.id} className={`flex flex-col ${m.role === "user" ? "items-end" : "items-start"}`}>
                <div
                  className={`max-w-[90%] rounded-2xl px-3.5 py-2.5 text-xs leading-relaxed whitespace-pre-line ${
                    m.role === "user"
                      ? "rounded-br-sm bg-forest text-ivory"
                      : "rounded-bl-sm border border-line bg-white text-charcoal shadow-xs"
                  }`}
                >
                  <p>{m.text}</p>

                  {m.metrics && m.metrics.length > 0 && (
                    <div className="mt-2.5 grid grid-cols-2 gap-1.5">
                      {m.metrics.map((kp) => (
                        <div key={kp.label} className="rounded-lg bg-ivory px-2 py-1.5">
                          <p className="text-[10px] text-muted">{kp.label}</p>
                          <p className="num truncate text-xs font-bold text-forest">{kp.value}</p>
                        </div>
                      ))}
                    </div>
                  )}

                  {m.links && m.links.length > 0 && (
                    <div className="mt-2.5 flex flex-wrap gap-1.5">
                      {m.links.map((lk) => (
                        <Link
                          key={lk.href + lk.label}
                          href={lk.href}
                          onClick={() => setOpen(false)}
                          className="inline-flex items-center gap-1 rounded-full bg-sage px-2.5 py-1 text-[11px] font-semibold text-forest hover:bg-forest hover:text-ivory"
                        >
                          {lk.label}
                          <ArrowRight className="size-3" aria-hidden />
                        </Link>
                      ))}
                    </div>
                  )}

                  {m.disclosure && <p className="mt-2 text-[10px] text-muted">{m.disclosure}</p>}
                </div>

                {m.role === "assistant" && m.suggestions && m.suggestions.length > 0 && (
                  <div className="mt-2 flex flex-wrap gap-1.5">
                    {m.suggestions.map((s) => (
                      <button
                        key={s}
                        type="button"
                        disabled={sending}
                        onClick={() => void sendPrompt(s)}
                        className="rounded-full border border-forest/20 bg-white px-2.5 py-1 text-[11px] font-medium text-forest transition-colors hover:border-forest hover:bg-sage/60 disabled:opacity-50"
                      >
                        {s}
                      </button>
                    ))}
                  </div>
                )}
              </div>
            ))}

            {sending && (
              <div className="inline-flex items-center gap-2 rounded-2xl border border-line bg-white px-3.5 py-2 text-xs text-muted">
                <span className="size-2 animate-pulse rounded-full bg-emerald" />
                Checking live store records…
              </div>
            )}
          </div>

          {/* Input */}
          <form
            onSubmit={(e) => {
              e.preventDefault();
              void sendPrompt(input);
            }}
            className="flex items-center gap-2 border-t border-line bg-white p-2.5"
          >
            <input
              type="text"
              aria-label="Ask Velnora Assistant"
              value={input}
              onChange={(e) => setInput(e.target.value)}
              placeholder="Ask about sales, stock, leaks, COD…"
              maxLength={600}
              className="min-h-10 flex-1 rounded-xl border border-charcoal/20 bg-ivory/40 px-3 text-xs text-charcoal placeholder:text-charcoal/45 focus-visible:border-emerald"
            />
            <button
              type="submit"
              aria-label="Send question"
              disabled={sending || !input.trim()}
              className="grid size-10 shrink-0 place-items-center rounded-xl bg-forest text-ivory transition-colors hover:bg-emerald disabled:opacity-45"
            >
              <Send className="size-4" aria-hidden />
            </button>
          </form>
        </section>
      ) : (
        <button
          type="button"
          onClick={() => setOpen(true)}
          aria-label="Open Velnora Assistant"
          className="inline-flex min-h-12 items-center gap-2 rounded-full bg-forest px-4 py-2.5 text-xs font-semibold text-ivory shadow-xl ring-2 ring-champagne/50 transition-transform hover:scale-[1.03] hover:bg-emerald"
        >
          <MessageSquareText className="size-4 text-champagne" aria-hidden />
          <span>Ask Velnora</span>
        </button>
      )}
    </div>
  );
}
