"use client";

import { Play, Pause } from "lucide-react";
import type { DeckId, MixerState } from "@/lib/mixer";
import type { DeckInfo } from "@/lib/useDjEngine";

function formatTime(s: number) {
  return Math.floor(s / 60) + ":" + String(Math.floor(s % 60)).padStart(2, "0");
}

export default function NowPlaying({
  state,
  setState,
  info,
}: {
  state: MixerState;
  setState: (s: MixerState) => void;
  info: Record<DeckId, DeckInfo>;
}) {
  const active: DeckId = state.crossfader < 50 ? "A" : "B";
  const deck = state[active];
  const deckInfo = info[active];
  const hasTrack = deckInfo.duration > 0;
  const pct = hasTrack ? (deckInfo.position / deckInfo.duration) * 100 : 0;

  return (
    <div className="rounded-2xl border border-purple-500/30 bg-purple-500/10 p-4">
      <div className="mb-2 flex items-center justify-between">
        <span className="text-[10px] uppercase tracking-widest text-purple-300">Now Playing</span>
        <span className="rounded bg-purple-600 px-2 py-0.5 text-xs font-bold">DECK {active}</span>
      </div>

      <div className="flex items-center gap-3">
        <button
          onClick={() =>
            setState({ ...state, [active]: { ...deck, playing: !deck.playing } })
          }
          disabled={!hasTrack}
          className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-purple-600 hover:bg-purple-700 disabled:opacity-30"
          aria-label={deck.playing ? "Pause" : "Play"}
        >
          {deck.playing ? <Pause size={20} /> : <Play size={20} />}
        </button>

        <div className="min-w-0 flex-1">
          <p className="truncate text-sm font-semibold" title={deck.title}>
            {deck.title}
          </p>
          <div className="mt-2 h-1.5 w-full overflow-hidden rounded bg-white/10">
            <div className="h-full bg-purple-500" style={{ width: pct + "%" }} />
          </div>
          <div className="mt-1 flex justify-between text-[10px] text-gray-400">
            <span>{formatTime(deckInfo.position)}</span>
            <span>{formatTime(deckInfo.duration)}</span>
          </div>
        </div>
      </div>
    </div>
  );
}