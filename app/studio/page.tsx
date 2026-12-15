
"use client";

import { useEffect, useRef, useState } from "react";
import { PanelLeft, PanelRight, PanelBottom, LogOut } from "lucide-react";
import { authClient } from "@/lib/auth-client";
import {
  applyActions,
  clamp,
  defaultMixer,
  type DeckId,
  type MixerState,
} from "@/lib/mixer";
import { useDjEngine } from "@/lib/useDjEngine";
import { useAutoDJ } from "@/lib/useAutoDJ";
import { generateBeat, isGenre, isMood } from "@/lib/beat-generator";
import {
  isTransition,
  runTransition,
  type TransitionHost,
  type TransitionId,
} from "@/lib/transitions";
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
const pause = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

const AUTO_DOWNLOAD_KEY = "galaxy-mix-auto-download";

export default function StudioPage() {
  const { data: session, isPending } = authClient.useSession();

  const [mixer, setMixer] = useState<MixerState>(defaultMixer);
  const [dock, setDock] = useState<Dock>("right");
  const [notice, setNotice] = useState("");
  const [libraryVersion, setLibraryVersion] = useState(0);

  const [autoDownload, setAutoDownload] = useState(false);
  const [autoDownloadLoaded, setAutoDownloadLoaded] = useState(false);

  const dj = useDjEngine(mixer, setMixer);
  const { info, peaks, liveMetrics, loadFile } = dj;

  // Load saved auto-download preference
  useEffect(() => {
    try {
      const saved = localStorage.getItem(AUTO_DOWNLOAD_KEY);
      setAutoDownload(saved === "true");
    } catch {
      setAutoDownload(false);
    }

    setAutoDownloadLoaded(true);
  }, []);

  // Save auto-download preference
  useEffect(() => {
    if (!autoDownloadLoaded) return;

    try {
      localStorage.setItem(
        AUTO_DOWNLOAD_KEY,
        String(autoDownload)
      );
    } catch {
      // Local storage may be unavailable.
    }
  }, [autoDownload, autoDownloadLoaded]);

  // Latest values for the transitions, which run for several seconds
  const mixerRef = useRef(mixer);
  const infoRef = useRef(info);

  useEffect(() => {
    mixerRef.current = mixer;
    infoRef.current = info;
  });

  function flash(msg: string) {
    setNotice(msg);
    setTimeout(() => setNotice(""), 6000);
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

  const host: TransitionHost = {
    setMixer,
    getMixer: () => mixerRef.current,
    hasTrack: (id) => infoRef.current[id].duration > 0,
    hasCue: (id) => infoRef.current[id].cue !== null,
    sync: dj.sync,
    goCue: dj.goCue,
    setLoop: dj.setLoop,
    clearLoop: dj.clearLoop,
    backspin: dj.backspin,
    brake: dj.brake,
  };

  async function startTransition(
    style: TransitionId,
    to: DeckId,
    seconds: number
  ) {
    const result = await runTransition(host, style, to, seconds);
    flash(result);
    return result;
  }

  const autoDJ = useAutoDJ({
    info,
    liveMetrics,
    mixer,
    loadFile,
    seekTo: dj.seekTo,
    setMixer,
    resumeAudio: dj.resumeAudio,
    startTransition,
  });

  // Download a newly generated track after it has been saved
  function downloadGeneratedTrack(trackId: string) {
    const url =
      `/api/tracks/file?id=${encodeURIComponent(trackId)}&download=1`;

    const link = document.createElement("a");
    link.href = url;
    link.download = "";
    link.style.display = "none";

    document.body.appendChild(link);
    link.click();
    link.remove();
  }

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

      const fileRes = await fetch(
        `/api/tracks/file?id=${encodeURIComponent(best.id)}`
      );

      if (!fileRes.ok) {
        flash("Could not load the file.");
        return;
      }

      const blob = await fileRes.blob();

      await loadFile(
        deck,
        new File([blob], best.title, { type: blob.type })
      );

      flash(`Loaded "${best.title}" to Deck ${deck}.`);
    } catch {
      flash("Loading failed.");
    }
  }

  // Makes brand new beats in the browser, saves them to the Library
  // and loads them on empty decks
  async function generateTracks(a: Record<string, unknown>) {
    const genre = isGenre(a.genre) ? a.genre : "house";
    const mood = isMood(a.mood) ? a.mood : undefined;
    const count = Math.round(clamp(Number(a.count) || 1, 1, 10));

    const made: File[] = [];
    let lastTitle = "";

    for (let i = 0; i < count; i++) {
      setNotice(
        count > 1
          ? `Creating beat ${i + 1} of ${count}... (this takes a few seconds each)`
          : `Creating a ${mood ? mood + " " : ""}${genre} beat... (this takes a few seconds)`
      );

      await pause(30);

      try {
        const result = await generateBeat({
          genre,
          mood,
          bpm: Number(a.bpm) || undefined,
          bars: Number(a.bars) || undefined,
          key: typeof a.key === "string" ? a.key : undefined,
          energy: Number(a.energy) || undefined,
          melody: a.melody === false ? false : undefined,
        });

        const file = new File(
          [result.blob],
          `${result.title}.wav`,
          { type: "audio/wav" }
        );

        const form = new FormData();

        form.append("file", file);
        form.append("title", result.title);
        form.append("source", "ai_generated");
        form.append("genre", result.genre);
        form.append("musicalKey", result.key);
        form.append("bpm", String(result.bpm));
        form.append("duration", String(result.duration));

        const res = await fetch("/api/tracks", {
          method: "POST",
          body: form,
        });

        const data = await res
          .json()
          .catch(() => ({ ok: false, error: "Bad response" }));

        if (!data.ok) {
          flash(`Could not save the beat: ${data.error}`);
          break;
        }

        made.push(file);
        lastTitle = result.title;

        // Auto-download only after the server confirms the track is saved
        if (autoDownload && data.track?.id) {
          downloadGeneratedTrack(data.track.id);
        }
      } catch (e) {
        flash(`Beat generation failed: ${String(e)}`);
        break;
      }
    }

    if (made.length === 0) return;

    setLibraryVersion((v) => v + 1);

    // Put the first new beats on any empty decks
    const cur = infoRef.current;

    const empties = (["A", "B"] as DeckId[]).filter(
      (d) => cur[d].duration === 0
    );

    const loaded: string[] = [];

    for (let k = 0; k < Math.min(empties.length, made.length); k++) {
      await loadFile(empties[k], made[k]);
      loaded.push(empties[k]);
    }

    flash(
      made.length === 1
        ? `"${lastTitle}" added to your Library${
            loaded.length
              ? ` and loaded on Deck ${loaded[0]}`
              : ""
          }.`
        : `${made.length} beats added to your Library${
            loaded.length
              ? ` (loaded on Deck ${loaded.join(" and ")})`
              : ""
          }.`
    );
  }

  // Commands from the chat (quick commands or the AI)
  function handleActions(list: unknown[]) {
    const plain: unknown[] = [];

    for (const raw of list) {
      if (!raw || typeof raw !== "object") continue;

      const a = raw as Record<string, unknown>;

      if (a.type === "dj_show") {
        void autoDJ.start(a.style, a.transitionSeconds);
      } else if (a.type === "dj_stop") {
        autoDJ.stop();
      } else if (a.type === "load") {
        const query = String(a.query ?? "").trim();

        if (query) {
          void loadByQuery(deckOf(a.deck), query);
        }
      } else if (a.type === "generate") {
        void generateTracks(a);
      } else if (a.type === "mix") {
        const style: TransitionId = isTransition(a.style)
          ? a.style
          : "crossfade";

        void startTransition(
          style,
          deckOf(a.to),
          clamp(Number(a.seconds) || 8, 1, 60)
        );
      } else if (a.type === "sync") {
        flash(dj.sync(deckOf(a.deck)));
      } else if (a.type === "cue_set") {
        dj.setCue(deckOf(a.deck));
      } else if (a.type === "cue_go") {
        dj.goCue(deckOf(a.deck));
      } else if (a.type === "loop") {
        const beats = Number(a.beats);

        dj.setLoop(
          deckOf(a.deck),
          [1, 2, 4, 8, 16].includes(beats) ? beats : 4
        );
      } else if (a.type === "loop_off") {
        dj.clearLoop(deckOf(a.deck));
      } else {
        plain.push(a);
      }
    }

    if (plain.length > 0) {
      setMixer((m) => applyActions(m, plain));
    }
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

        <a
          href="/auth"
          className="rounded-lg bg-purple-600 px-5 py-2 font-semibold hover:bg-purple-700"
        >
          Sign in / Sign up
        </a>
      </main>
    );
  }

  const dockButton = (
    d: Dock,
    icon: React.ReactNode,
    label: string
  ) => (
    <button
      onClick={() => setDock(d)}
      title={label}
      aria-label={label}
      className={
        "rounded-lg p-2 hover:bg-white/10 " +
        (dock === d
          ? "bg-purple-600/40 text-purple-300"
          : "text-gray-400")
      }
    >
      {icon}
    </button>
  );

  const bodyLayout =
    dock === "bottom" ? "flex-col" : "flex-row";

  const chatOrder =
    dock === "left" ? "order-first" : "order-last";

  const chatSize =
    dock === "bottom" ? "h-80 w-full" : "w-full max-w-sm";

  return (
    <main className="flex h-screen flex-col bg-black text-white">
      <header className="flex items-center justify-between border-b border-white/10 px-4 py-2">
        <div>
          <p className="text-[10px] uppercase tracking-widest text-purple-400">
            Galaxy Workers Music
          </p>

          <h1 className="text-lg font-bold leading-tight">
            MixGPT Studio
          </h1>
        </div>

        <div className="flex items-center gap-1">
          {dockButton(
            "left",
            <PanelLeft size={18} />,
            "Chat on the left"
          )}

          {dockButton(
            "bottom",
            <PanelBottom size={18} />,
            "Chat at the bottom"
          )}

          {dockButton(
            "right",
            <PanelRight size={18} />,
            "Chat on the right"
          )}

          <span className="mx-2 hidden text-xs text-gray-400 sm:inline">
            {session.user.name}
          </span>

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

      <div
        className={
          "flex min-h-0 flex-1 gap-4 p-4 " + bodyLayout
        }
      >
        <section className="min-h-0 min-w-0 flex-1 space-y-4 overflow-y-auto">
          <NowPlaying
            state={mixer}
            setState={setMixer}
            info={info}
          />

          {notice && (
            <p className="rounded-lg border border-purple-500/30 bg-purple-500/10 px-3 py-2 text-xs text-purple-200">
              {notice}
            </p>
          )}

          <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-purple-500/30 bg-purple-500/10 p-3">
            <div>
              <p className="text-sm font-semibold text-white">Auto DJ Show</p>
              <p className="text-xs text-gray-400">
                {autoDJ.running
                  ? `Playing: ${autoDJ.currentTrack} (${autoDJ.playedCount}/${autoDJ.trackCount})`
                  : "Automatically mix tracks from your Library."}
              </p>
            </div>

            {autoDJ.running ? (
              <button
                onClick={autoDJ.stop}
                className="rounded-lg bg-red-500 px-4 py-2 text-sm font-semibold text-white hover:bg-red-400"
              >
                Stop Auto DJ
              </button>
            ) : (
              <button
                onClick={() => void autoDJ.start("auto", 8)}
                className="rounded-lg bg-purple-600 px-4 py-2 text-sm font-semibold text-white hover:bg-purple-500"
              >
                Start Auto DJ
              </button>
            )}
          </div>

          <Mixer
            state={mixer}
            setState={setMixer}
            info={info}
            peaks={peaks}
            actions={actions}
            onTransition={startTransition}
          />

          <Library
            key={libraryVersion}
            onLoadToDeck={loadFile}
            autoDownload={autoDownload}
            onAutoDownloadChange={setAutoDownload}
          />

          <Playlists onLoadToDeck={loadFile} />
        </section>

        <aside
          className={
            "min-h-0 shrink-0 " +
            chatOrder +
            " " +
            chatSize
          }
        >
          <MixGPTChat
            mixer={mixer}
            onActions={handleActions}
          />
        </aside>
      </div>
    </main>
  );
}

