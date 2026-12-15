
"use client";

import { useEffect, useRef, useState } from "react";
import {
  PanelLeft,
  PanelRight,
  PanelBottom,
  LogOut,
} from "lucide-react";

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
import { useLiveAIDJ } from "@/lib/useLiveAIDJ";

import {
  generateBeat,
  isGenre,
  isMood,
} from "@/lib/beat-generator";

import {
  isTransition,
  runTransition,
  type TransitionHost,
  type TransitionId,
} from "@/lib/transitions";

import Mixer, {
  type DeckActions,
} from "@/components/Mixer";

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

const deckOf = (v: unknown): DeckId =>
  v === "B" ? "B" : "A";

const pause = (ms: number) =>
  new Promise<void>((resolve) => setTimeout(resolve, ms));

const AUTO_DOWNLOAD_KEY = "galaxy-mix-auto-download";

export default function StudioPage() {
  const { data: session, isPending } = authClient.useSession();

  const [mixer, setMixer] = useState<MixerState>(defaultMixer);
  const [dock, setDock] = useState<Dock>("right");
  const [notice, setNotice] = useState("");
  const [libraryVersion, setLibraryVersion] = useState(0);

  const [autoDownload, setAutoDownload] = useState(false);
  const [autoDownloadLoaded, setAutoDownloadLoaded] = useState(false);

  const [liveAIEnabled, setLiveAIEnabled] = useState(false);

  const showStartRef = useRef(false);

  const dj = useDjEngine(mixer, setMixer);

  const {
    info,
    peaks,
    liveMetrics,
    loadFile,
  } = dj;

  // Load saved auto-download preference.
  useEffect(() => {
    try {
      const saved = localStorage.getItem(AUTO_DOWNLOAD_KEY);
      setAutoDownload(saved === "true");
    } catch {
      setAutoDownload(false);
    }

    setAutoDownloadLoaded(true);
  }, []);

  // Save auto-download preference.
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

  // Latest values for transitions.
  const mixerRef = useRef(mixer);
  const infoRef = useRef(info);

  useEffect(() => {
    mixerRef.current = mixer;
    infoRef.current = info;
  });

  function flash(message: string) {
    setNotice(message);

    window.setTimeout(() => {
      setNotice("");
    }, 6000);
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

    hasTrack: (id) =>
      infoRef.current[id].duration > 0,

    hasCue: (id) =>
      infoRef.current[id].cue !== null,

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
  ): Promise<string> {
    const result = await runTransition(
      host,
      style,
      to,
      seconds
    );

    flash(result);

    return result;
  }

  // Auto DJ uses the existing AI DJ Director.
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

  // Live AI controls the active mix.
  const liveAI = useLiveAIDJ({
    enabled: liveAIEnabled,
    mixer,
    info,
    liveMetrics,
    setMixer,
  });

  // Start the complete AI DJ Show.
  async function startShow(
    style: unknown = "auto",
    seconds: unknown = 8
  ) {
    if (showStartRef.current || autoDJ.running) {
      return;
    }

    const safeStyle =
      typeof style === "string"
        ? style
        : "auto";

    const safeSeconds =
      typeof seconds === "number" &&
      Number.isFinite(seconds)
        ? clamp(seconds, 5, 15)
        : 8;

    showStartRef.current = true;

    setLiveAIEnabled(true);

    flash("AI DJ SHOW is starting...");

    try {
      await autoDJ.start(
        safeStyle,
        safeSeconds
      );
    } catch (error) {
      console.error("AI DJ Show error:", error);
      flash("AI DJ SHOW could not start. Please try again.");
    } finally {
      setLiveAIEnabled(false);
      showStartRef.current = false;
    }
  }

  // Stop the complete AI DJ Show.
  function stopShow() {
    setLiveAIEnabled(false);
    autoDJ.stop();
    flash("AI DJ SHOW stopped.");
  }

  // Download a generated track after it has been saved.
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

  // Find and load a track by its library title.
  async function loadByQuery(
    deck: DeckId,
    query: string
  ) {
    try {
      const response = await fetch("/api/tracks");
      const data = await response.json();

      if (!data.ok) {
        flash("Could not read the library.");
        return;
      }

      const words = normalize(query)
        .split(" ")
        .filter(Boolean);

      let best: { id: string; title: string } | null = null;
      let bestScore = 0;

      for (
        const track of data.tracks as {
          id: string;
          title: string;
        }[]
      ) {
        const title = normalize(track.title);

        const score = words.filter(
          (word) => title.includes(word)
        ).length;

        if (score > bestScore) {
          bestScore = score;
          best = track;
        }
      }

      if (!best || bestScore === 0) {
        flash(`No track in your library matches "${query}".`);
        return;
      }

      const fileResponse = await fetch(
        `/api/tracks/file?id=${encodeURIComponent(best.id)}`
      );

      if (!fileResponse.ok) {
        flash("Could not load the file.");
        return;
      }

      const blob = await fileResponse.blob();

      await loadFile(
        deck,
        new File(
          [blob],
          best.title,
          { type: blob.type }
        )
      );

      flash(`Loaded "${best.title}" to Deck ${deck}.`);
    } catch {
      flash("Loading failed.");
    }
  }

  // Generate beats in the browser and save them to the Library.
  async function generateTracks(
    action: Record<string, unknown>
  ) {
    const genre = isGenre(action.genre)
      ? action.genre
      : "house";

    const mood = isMood(action.mood)
      ? action.mood
      : undefined;

    const count = Math.round(
      clamp(Number(action.count) || 1, 1, 10)
    );

    const made: File[] = [];
    let lastTitle = "";

    for (let i = 0; i < count; i++) {
      setNotice(
        count > 1
          ? `Creating beat ${i + 1} of ${count}...`
          : `Creating a ${mood ? mood + " " : ""}${genre} beat...`
      );

      await pause(30);

      try {
        const result = await generateBeat({
          genre,
          mood,
          bpm: Number(action.bpm) || undefined,
          bars: Number(action.bars) || undefined,
          key:
            typeof action.key === "string"
              ? action.key
              : undefined,
          energy: Number(action.energy) || undefined,
          melody: action.melody === false
            ? false
            : undefined,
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

        const response = await fetch("/api/tracks", {
          method: "POST",
          body: form,
        });

        const data = await response
          .json()
          .catch(() => ({
            ok: false,
            error: "Bad response",
          }));

        if (!data.ok) {
          flash(`Could not save the beat: ${data.error}`);
          break;
        }

        made.push(file);
        lastTitle = result.title;

        if (autoDownload && data.track?.id) {
          downloadGeneratedTrack(data.track.id);
        }
      } catch (error) {
        flash(`Beat generation failed: ${String(error)}`);
        break;
      }
    }

    if (made.length === 0) return;

    setLibraryVersion((version) => version + 1);

    const currentInfo = infoRef.current;

    const emptyDecks = (
      ["A", "B"] as DeckId[]
    ).filter(
      (deck) => currentInfo[deck].duration === 0
    );

    const loaded: string[] = [];

    for (
      let i = 0;
      i < Math.min(emptyDecks.length, made.length);
      i++
    ) {
      await loadFile(emptyDecks[i], made[i]);
      loaded.push(emptyDecks[i]);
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

  // Commands from MixGPT.
  function handleActions(list: unknown[]) {
    const plain: unknown[] = [];

    for (const raw of list) {
      if (!raw || typeof raw !== "object") continue;

      const action = raw as Record<string, unknown>;

      if (action.type === "dj_show") {
        void startShow(
          action.style,
          action.transitionSeconds
        );
      } else if (action.type === "dj_stop") {
        stopShow();
      } else if (action.type === "load") {
        const query = String(action.query ?? "").trim();

        if (query) {
          void loadByQuery(
            deckOf(action.deck),
            query
          );
        }
      } else if (action.type === "generate") {
        void generateTracks(action);
      } else if (action.type === "mix") {
        const style: TransitionId =
          isTransition(action.style)
            ? action.style
            : "crossfade";

        void startTransition(
          style,
          deckOf(action.to),
          clamp(Number(action.seconds) || 8, 1, 60)
        );
      } else if (action.type === "sync") {
        flash(dj.sync(deckOf(action.deck)));
      } else if (action.type === "cue_set") {
        dj.setCue(deckOf(action.deck));
      } else if (action.type === "cue_go") {
        dj.goCue(deckOf(action.deck));
      } else if (action.type === "loop") {
        const beats = Number(action.beats);

        dj.setLoop(
          deckOf(action.deck),
          [1, 2, 4, 8, 16].includes(beats)
            ? beats
            : 4
        );
      } else if (action.type === "loop_off") {
        dj.clearLoop(deckOf(action.deck));
      } else {
        plain.push(action);
      }
    }

    if (plain.length > 0) {
      setMixer((previous) =>
        applyActions(previous, plain)
      );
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
    direction: Dock,
    icon: React.ReactNode,
    label: string
  ) => (
    <button
      onClick={() => setDock(direction)}
      title={label}
      aria-label={label}
      className={
        "rounded-lg p-2 hover:bg-white/10 " +
        (dock === direction
          ? "bg-purple-600/40 text-purple-300"
          : "text-gray-400")
      }
    >
      {icon}
    </button>
  );

  const bodyLayout =
    dock === "bottom"
      ? "flex-col"
      : "flex-row";

  const chatOrder =
    dock === "left"
      ? "order-first"
      : "order-last";

  const chatSize =
    dock === "bottom"
      ? "h-80 w-full"
      : "w-full max-w-sm";

  const showActive =
    autoDJ.running || liveAIEnabled;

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
          "flex min-h-0 flex-1 gap-4 p-4 " +
          bodyLayout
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

          {/* Unified AI DJ SHOW */}
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-purple-500/40 bg-gradient-to-r from-purple-950/80 to-cyan-950/50 p-4">
            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <p className="text-base font-bold text-white">
                  AI DJ SHOW
                </p>

                {showActive && (
                  <span className="rounded-full bg-green-500/20 px-2 py-1 text-[10px] font-bold text-green-300">
                    LIVE
                  </span>
                )}
              </div>

              <p className="mt-1 text-xs text-gray-400">
                {autoDJ.running
                  ? `Now Mixing: ${autoDJ.currentTrack} (${autoDJ.playedCount}/${autoDJ.trackCount})`
                  : liveAIEnabled
                    ? "Live AI is preparing the mixer..."
                    : "AI DJ is ready to perform."}
              </p>

              {liveAIEnabled && (
                <p className="mt-1 text-xs text-cyan-300">
                  {liveAI.busy
                    ? "AI is analyzing the live mix..."
                    : liveAI.lastReason ||
                      "Live AI mixer control is active."}
                </p>
              )}

              {liveAI.lastUpdate && (
                <p className="mt-1 text-xs text-gray-500">
                  Last AI adjustment: {liveAI.lastUpdate}
                </p>
              )}

              <p className="mt-2 text-xs text-gray-500">
                AI track selection • BPM sync • DJ transitions • Live mixer control
              </p>
            </div>

            {showActive ? (
              <button
                type="button"
                onClick={stopShow}
                className="rounded-lg bg-red-600 px-5 py-3 text-sm font-bold text-white hover:bg-red-500"
              >
                STOP SHOW
              </button>
            ) : (
              <button
                type="button"
                onClick={() => void startShow("auto", 8)}
                className="rounded-lg bg-purple-600 px-5 py-3 text-sm font-bold text-white shadow-lg hover:bg-purple-500"
              >
                AI DJ SHOW — START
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
