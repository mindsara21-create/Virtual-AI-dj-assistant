"use client";

import { useState } from "react";
import { PanelLeft, PanelRight, PanelBottom, LogOut } from "lucide-react";
import { authClient } from "@/lib/auth-client";
import { applyActions, clamp, defaultMixer, patchDeck, type DeckId, type MixerState } from "@/lib/mixer";
import { useDjEngine } from "@/lib/useDjEngine";
import Mixer, { type DeckActions } from "@/components/Mixer";
import MixGPTChat from "@/components/MixGPTChat";
import Library from "@/components/Library";
import Playlists from "@/components/Playlists";
import NowPlaying from "@/components/NowPlaying";

type Dock = "left" | "right" | "bottom";

function normalize(s: string) {
  return s
    .toLowerCase()
    .replace(/[^a-z0-9\u0d80-\u0dff ]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

const deckOf = (v: unknown): DeckId => (v === "B" ? "B" : "A");

export default function StudioPage() {
  const { data: session, isPending } = authClient.useSession();
  const [mixer, setMixer] = useState<MixerState>(defaultMixer);
  const [dock, setDock] = useState<Dock>("right");
  const [notice, setNotice] = useState("");
  const dj = useDjEngine(mixer, setMixer);
  const { info, peaks, loadFile } = dj;

  function flash(msg: string) {
    setNotice(msg);
    setTimeout(() => setNotice(""), 5000);
  }

  const actions: DeckActions = {
    loadFile,
    seekBy: dj.seekBy,
    seekTo: dj.seekTo,
    restart: dj.restart,
    sync: (id) => flash(dj.sync(id)),
    setCue: dj.setCue,
    goCue: dj.goCue,
    setLoop: dj.setLoop,
    clearLoop: dj.clearLoop,
  };

  // "load dance monkey on deck A": finds the best matching track in the library
  async function loadByQuery(deck: DeckId, query: string) {
    try {
      const res = await fetch("/api/tracks");
      const data = await res.json();
      if (!data.ok) {
        flash("Could not read the library.");
        return;
      }

      const words = normalize(query).split(" ").filter(Boolean);
      let best: { id: string; title: string } | null = null;
      let bestScore = 0;
      for (const t of data.tracks as { id: string; title: string }[]) {
        const title = normalize(t.title);
        const score = words.filter((w) => title.includes(w)).length;
        if (score > bestScore) {
          bestScore = score;
          best = t;
        }
      }

      if (!best || bestScore === 0) {
        flash(`No track in your library matches "${query}".`);
        return;
      }

      const fileRes = await fetch(`/api/tracks/file?id=${encodeURIComponent(best.id)}`);
      if (!fileRes.ok) {
        flash("Could not load the file.");
        return;
      }
      const blob = await fileRes.blob();
      await loadFile(deck, new File([blob], best.title, { type: blob.type }));
      flash(`Loaded "${best.title}" to Deck ${deck}.`);
    } catch {
      flash("Loading failed.");
    }
  }

  // Smooth transition: start the incoming deck, slide the crossfader, then stop the old deck
  function mixInto(to: DeckId, seconds: number) {
    const other: DeckId = to === "A" ? "B" : "A";
    setMixer((m) => patchDeck(m, to, { playing: true }));

    const target = to === "A" ? 0 : 100;
    const steps = Math.max(1, Math.round(seconds * 20));
    let n = 0;
    let from: number | null = null;

    const timer = setInterval(() => {
      n++;
      setMixer((m) => {
        if (from === null) from = m.crossfader;
        const v = from + (target - from) * (n / steps);
        return { ...m, crossfader: clamp(v, 0, 100) };
      });
      if (n >= steps) {
        clearInterval(timer);
        setMixer((m) => patchDeck(m, other, { playing: false }));
      }
    }, 50);
  }

  // Commands from the chat (quick commands or the AI)
  function handleActions(list: unknown[]) {
    const plain: unknown[] = [];

    for (const raw of list) {
      if (!raw || typeof raw !== "object") continue;
      const a = raw as Record<string, unknown>;

      if (a.type === "load") {
        const query = String(a.query ?? "").trim();
        if (query) void loadByQuery(deckOf(a.deck), query);
      } else if (a.type === "mix") {
        mixInto(deckOf(a.to), clamp(Number(a.seconds) || 8, 1, 60));
      } else if (a.type === "sync") {
        flash(dj.sync(deckOf(a.deck)));
      } else if (a.type === "cue_set") {
        dj.setCue(deckOf(a.deck));
      } else if (a.type === "cue_go") {
        dj.goCue(deckOf(a.deck));
      } else if (a.type === "loop") {
        const beats = Number(a.beats);
        dj.setLoop(deckOf(a.deck), [1, 2, 4, 8, 16].includes(beats) ? beats : 4);
      } else if (a.type === "loop_off") {
        dj.clearLoop(deckOf(a.deck));
      } else {
        plain.push(a);
      }
    }

    if (plain.length > 0) setMixer((m) => applyActions(m, plain));
  }

  if (isPending) {
    return (
      <main className="flex min-h-screen items-center justify-center bg-black text-gray-400">
        Loading...
      </main>
    );
  }

  if (!session) {
    return (
      <main className="flex min-h-screen flex-col items-center justify-center gap-4 bg-black text-white">
        <p>Please sign in to open the studio.</p>
        <a href="/auth" className="rounded-lg bg-purple-600 px-5 py-2 font-semibold hover:bg-purple-700">
          Sign in / Sign up
        </a>
      </main>
    );
  }

  const dockButton = (d: Dock, icon: React.ReactNode, label: string) => (
    <button
      onClick={() => setDock(d)}
      title={label}
      aria-label={label}
      className={
        "rounded-lg p-2 hover:bg-white/10 " + (dock === d ? "bg-purple-600/40 text-purple-300" : "text-gray-400")
      }
    >
      {icon}
    </button>
  );

  const bodyLayout = dock === "bottom" ? "flex-col" : "flex-row";
  const chatOrder = dock === "left" ? "order-first" : "order-last";
  const chatSize = dock === "bottom" ? "h-80 w-full" : "w-full max-w-sm";

  return (
    <main className="flex h-screen flex-col bg-black text-white">
      <header className="flex items-center justify-between border-b border-white/10 px-4 py-2">
        <div>
          <p className="text-[10px] uppercase tracking-widest text-purple-400">Galaxy Workers Music</p>
          <h1 className="text-lg font-bold leading-tight">MixGPT Studio</h1>
        </div>
        <div className="flex items-center gap-1">
          {dockButton("left", <PanelLeft size={18} />, "Chat on the left")}
          {dockButton("bottom", <PanelBottom size={18} />, "Chat at the bottom")}
          {dockButton("right", <PanelRight size={18} />, "Chat on the right")}
          <span className="mx-2 hidden text-xs text-gray-400 sm:inline">{session.user.name}</span>
          <button
            onClick={() => authClient.signOut()}
            className="rounded-lg p-2 text-gray-400 hover:bg-white/10"
            title="Sign out"
            aria-label="Sign out"
          >
            <LogOut size={18} />
          </button>
        </div>
      </header>

      <div className={"flex min-h-0 flex-1 gap-4 p-4 " + bodyLayout}>
        <section className="min-h-0 min-w-0 flex-1 space-y-4 overflow-y-auto">
          <NowPlaying state={mixer} setState={setMixer} info={info} />
          {notice && (
            <p className="rounded-lg border border-purple-500/30 bg-purple-500/10 px-3 py-2 text-xs text-purple-200">
              {notice}
            </p>
          )}
          <Mixer state={mixer} setState={setMixer} info={info} peaks={peaks} actions={actions} />
          <Library onLoadToDeck={loadFile} />
          <Playlists onLoadToDeck={loadFile} />
        </section>
        <aside className={"min-h-0 shrink-0 " + chatOrder + " " + chatSize}>
          <MixGPTChat mixer={mixer} onActions={handleActions} />
        </aside>
      </div>
    </main>
  );
}