"use client";

import { useEffect, useRef, useState } from "react";
import { Bot, Send } from "lucide-react";
import type { MixerState } from "@/lib/mixer";
import { matchQuickCommand } from "@/lib/quick-commands";

type Msg = { role: "user" | "assistant"; content: string };

const QUICK_PROMPTS = ["Drop the bass", "Make it more energetic", "Add more bass", "Fade to Deck B"];

export default function MixGPTChat({
  mixer,
  onActions,
}: {
  mixer: MixerState;
  onActions: (actions: unknown[]) => void;
}) {
  const [messages, setMessages] = useState<Msg[]>([
    {
      role: "assistant",
      content: "Hi! I'm MixGPT, your Virtual AI DJ Assistant. Try: \"Drop the bass\" or \"Make it more energetic\".",
    },
  ]);
  const [input, setInput] = useState("");
  const [loading, setLoading] = useState(false);
  const bottomRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages, loading]);

  async function send(text: string) {
    const content = text.trim();
    if (!content || loading) return;

    const next: Msg[] = [...messages, { role: "user", content }];
    setMessages(next);
    setInput("");

    // Simple commands are handled instantly, without calling the AI
    const quick = matchQuickCommand(content);
    if (quick) {
      setMessages([...next, { role: "assistant", content: quick.reply }]);
      onActions(quick.actions);
      return;
    }

    setLoading(true);

    try {
      const res = await fetch("/api/chat", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ messages: next, mixer }),
      });
      const data = await res.json();

      if (data.ok) {
        setMessages([...next, { role: "assistant", content: data.reply }]);
        if (Array.isArray(data.actions) && data.actions.length > 0) onActions(data.actions);
      } else {
        setMessages([...next, { role: "assistant", content: `Error: ${data.error ?? "unknown"}` }]);
      }
    } catch (e) {
      setMessages([...next, { role: "assistant", content: `Error: ${String(e)}` }]);
    }
    setLoading(false);
  }

  return (
    <div className="flex h-full min-h-0 flex-col rounded-2xl border border-white/10 bg-white/5">
      <div className="flex items-center gap-2 border-b border-white/10 px-4 py-3">
        <Bot size={18} className="text-purple-400" />
        <div>
          <p className="text-sm font-semibold leading-tight">MixGPT</p>
          <p className="text-[11px] leading-tight text-gray-400">Virtual AI DJ Assistant</p>
        </div>
      </div>

      <div className="min-h-0 flex-1 space-y-3 overflow-y-auto p-4">
        {messages.map((m, i) => (
          <div key={i} className={m.role === "user" ? "flex justify-end" : "flex justify-start"}>
            <p
              className={
                "max-w-[85%] whitespace-pre-wrap rounded-2xl px-3 py-2 text-sm " +
                (m.role === "user" ? "bg-purple-600" : "bg-white/10")
              }
            >
              {m.content}
            </p>
          </div>
        ))}
        {loading && <p className="text-xs text-gray-400">MixGPT is thinking...</p>}
        <div ref={bottomRef} />
      </div>

      <div className="flex flex-wrap gap-2 px-4 pb-2">
        {QUICK_PROMPTS.map((p) => (
          <button
            key={p}
            onClick={() => send(p)}
            className="rounded-full border border-white/15 px-3 py-1 text-xs text-gray-300 hover:bg-white/10"
          >
            {p}
          </button>
        ))}
      </div>

      <div className="flex gap-2 border-t border-white/10 p-3">
        <input
          value={input}
          onChange={(e) => setInput(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter") send(input);
          }}
          placeholder="Tell MixGPT what to do..."
          className="flex-1 rounded-lg border border-white/10 bg-black/40 px-3 py-2 text-sm outline-none focus:border-purple-400"
        />
        <button
          onClick={() => send(input)}
          disabled={loading}
          className="flex items-center justify-center rounded-lg bg-purple-600 px-3 hover:bg-purple-700 disabled:opacity-50"
          aria-label="Send"
        >
          <Send size={16} />
        </button>
      </div>
    </div>
  );
}
