"use client";

import { useRef, useState } from "react";
import { Play, Pause, SkipForward, RotateCcw, Upload } from "lucide-react";
import { clamp, patchDeck, type DeckId, type MixerState } from "@/lib/mixer";
import type { DeckInfo } from "@/lib/useDjEngine";
import { TRANSITIONS, type TransitionId } from "@/lib/transitions";
import Waveform from "@/components/Waveform";

export type DeckActions = {
  loadFile: (id: DeckId, file: File) => void;
  seekBy: (id: DeckId, delta: number) => void;
  seekTo: (id: DeckId, seconds: number) => void;
  restart: (id: DeckId) => void;
  sync: (id: DeckId) => void;
  setCue: (id: DeckId) => void;
  goCue: (id: DeckId) => void;
  setLoop: (id: DeckId, beats: number) => void;
  clearLoop: (id: DeckId) => void;
};

function formatTime(s: number) {
  return Math.floor(s / 60) + ":" + String(Math.floor(s % 60)).padStart(2, "0");
}

function Knob({
  label,
  value,
  onChange,
}: {
  label: string;
  value: number;
  onChange: (v: number) => void;
}) {
  const drag = useRef<{ y: number; v: number } | null>(null);
  const min = -12;
  const max = 12;
  const angle = -135 + ((value - min) / (max - min)) * 270;

  return (
    <div className="flex select-none flex-col items-center gap-1">
      <div
        className="relative h-14 w-14 cursor-ns-resize touch-none rounded-full border border-white/20 bg-neutral-900"
        onPointerDown={(e) => {
          e.currentTarget.setPointerCapture(e.pointerId);
          drag.current = { y: e.clientY, v: value };
        }}
        onPointerMove={(e) => {
          if (!drag.current) return;
          const dy = drag.current.y - e.clientY;
          onChange(clamp(drag.current.v + (dy / 100) * (max - min), min, max));
        }}
        onPointerUp={() => {
          drag.current = null;
        }}
        onDoubleClick={() => onChange(0)}
        title="Drag up/down. Double-click to reset"
      >
        <div
          className="absolute left-1/2 top-1/2 h-6 w-1 rounded bg-purple-400"
          style={{
            transform: `translate(-50%, -100%) rotate(${angle}deg)`,
            transformOrigin: "50% 100%",
          }}
        />
      </div>
      <span className="text-[10px] uppercase tracking-wide text-gray-400">{label}</span>
      <span className="text-[10px] text-gray-500">{value.toFixed(0)} dB</span>
    </div>
  );
}

const smallBtn =
  "rounded bg-white/10 px-2 py-1 text-xs hover:bg-purple-600 disabled:opacity-30 disabled:hover:bg-white/10";

function Deck({
  id,
  state,
  setState,
  info,
  peaks,
  actions,
}: {
  id: DeckId;
  state: MixerState;
  setState: (s: MixerState) => void;
  info: DeckInfo;
  peaks: number[];
  actions: DeckActions;
}) {
  const deck = state[id];
  const fileRef = useRef<HTMLInputElement>(null);
  const hasTrack = info.duration > 0;
  const shownBpm = info.bpm ? info.bpm * (1 + deck.tempo / 100) : null;

  const update = (patch: Partial<typeof deck>) => setState(patchDeck(state, id, patch));

  return (
    <div
      className="flex-1 rounded-2xl border border-white/10 bg-white/5 p-4"
      onDragOver={(e) => e.preventDefault()}
      onDrop={(e) => {
        e.preventDefault();
        const f = e.dataTransfer.files?.[0];
        if (f) actions.loadFile(id, f);
      }}
    >
      <div className="mb-3 flex items-center justify-between gap-2">
        <span className="rounded bg-purple-600 px-2 py-0.5 text-xs font-bold">DECK {id}</span>
        <span className="truncate text-xs text-gray-400" title={deck.title}>
          {deck.title}
        </span>
      </div>

      <input
        ref={fileRef}
        type="file"
        accept="audio/*"
        className="hidden"
        onChange={(e) => {
          const f = e.target.files?.[0];
          if (f) actions.loadFile(id, f);
          e.target.value = "";
        }}
      />
      <button
        onClick={() => fileRef.current?.click()}
        className="mb-3 flex w-full items-center justify-center gap-2 rounded-lg border border-dashed border-white/20 py-2 text-xs text-gray-300 hover:bg-white/10"
      >
        <Upload size={14} /> Load track (or drag &amp; drop a file here)
      </button>

      <Waveform
        peaks={peaks}
        position={info.position}
        duration={info.duration}
        cue={info.cue}
        onSeek={(s) => actions.seekTo(id, s)}
      />
      <div className="mb-3 mt-1 flex justify-between text-[10px] text-gray-500">
        <span>{formatTime(info.position)}</span>
        <span>{formatTime(info.duration)}</span>
      </div>

      <div className="mb-3 flex items-center justify-center gap-3">
        <button
          onClick={() => actions.restart(id)}
          disabled={!hasTrack}
          className="flex h-10 w-10 items-center justify-center rounded-full border border-white/20 hover:bg-white/10 disabled:opacity-30"
          aria-label="Restart"
          title="Restart"
        >
          <RotateCcw size={18} />
        </button>
        <button
          onClick={() => update({ playing: !deck.playing })}
          disabled={!hasTrack}
          className="flex h-11 w-11 items-center justify-center rounded-full bg-purple-600 hover:bg-purple-700 disabled:opacity-30"
          aria-label={deck.playing ? "Pause" : "Play"}
          title={hasTrack ? "Play / Pause" : "Load a track first"}
        >
          {deck.playing ? <Pause size={20} /> : <Play size={20} />}
        </button>
        <button
          onClick={() => actions.seekBy(id, 15)}
          disabled={!hasTrack}
          className="flex h-10 w-10 items-center justify-center rounded-full border border-white/20 hover:bg-white/10 disabled:opacity-30"
          aria-label="Skip 15 seconds"
          title="Skip +15s"
        >
          <SkipForward size={18} />
        </button>
      </div>

      <div className="mb-3 flex flex-wrap items-center justify-center gap-2">
        <button onClick={() => actions.setCue(id)} disabled={!hasTrack} className={smallBtn} title="Remember this position">
          Set cue
        </button>
        <button
          onClick={() => actions.goCue(id)}
          disabled={!hasTrack || info.cue === null}
          className={smallBtn}
          title="Jump to the cue point"
        >
          Cue
        </button>
        <span className="mx-1 text-gray-600">|</span>
        <span className="text-[10px] uppercase text-gray-500">Loop</span>
        {[1, 2, 4, 8].map((b) => (
          <button key={b} onClick={() => actions.setLoop(id, b)} disabled={!hasTrack} className={smallBtn} title={`Loop ${b} beats`}>
            {b}
          </button>
        ))}
        <button
          onClick={() => actions.clearLoop(id)}
          disabled={!hasTrack || !info.looping}
          className={smallBtn + (info.looping ? " !bg-purple-600" : "")}
          title="Exit the loop"
        >
          Exit
        </button>
      </div>

      <div className="mb-4">
        <div className="mb-1 flex items-center justify-between text-[11px] text-gray-400">
          <span>
            BPM {info.bpm ? info.bpm.toFixed(1) : "?"}
            {shownBpm && deck.tempo !== 0 ? ` → ${shownBpm.toFixed(1)}` : ""}
          </span>
          <span>
            Tempo {deck.tempo > 0 ? "+" : ""}
            {deck.tempo.toFixed(1)}%
          </span>
        </div>
        <div className="flex items-center gap-2">
          <input
            type="range"
            min={-16}
            max={16}
            step={0.1}
            value={deck.tempo}
            onChange={(e) => update({ tempo: Number(e.target.value) })}
            onDoubleClick={() => update({ tempo: 0 })}
            className="flex-1 accent-purple-500"
            aria-label={`Deck ${id} tempo`}
            title="Double-click to reset"
          />
          <button
            onClick={() => actions.sync(id)}
            disabled={!hasTrack}
            className={smallBtn}
            title="Match this deck's BPM to the other deck"
          >
            Sync
          </button>
        </div>
      </div>

      <div className="mb-4 grid grid-cols-2 gap-3">
        <label className="text-[11px] text-gray-400">
          <span className="mb-1 flex justify-between">
            <span>Filter</span>
            <span>
              {deck.filter === 0 ? "off" : (deck.filter < 0 ? "LP " : "HP ") + Math.abs(deck.filter).toFixed(0)}
            </span>
          </span>
          <input
            type="range"
            min={-100}
            max={100}
            step={1}
            value={deck.filter}
            onChange={(e) => update({ filter: Number(e.target.value) })}
            onDoubleClick={() => update({ filter: 0 })}
            className="w-full accent-purple-500"
            aria-label={`Deck ${id} filter`}
            title="Left = muffled, right = thin. Double-click to reset"
          />
        </label>
        <label className="text-[11px] text-gray-400">
          <span className="mb-1 flex justify-between">
            <span>Echo</span>
            <span>{deck.echo === 0 ? "off" : deck.echo.toFixed(0)}</span>
          </span>
          <input
            type="range"
            min={0}
            max={100}
            step={1}
            value={deck.echo}
            onChange={(e) => update({ echo: Number(e.target.value) })}
            onDoubleClick={() => update({ echo: 0 })}
            className="w-full accent-purple-500"
            aria-label={`Deck ${id} echo`}
            title="Double-click to reset"
          />
        </label>
      </div>

      <div className="flex items-end justify-around">
        <div className="flex gap-3">
          <Knob label="High" value={deck.high} onChange={(v) => update({ high: v })} />
          <Knob label="Mid" value={deck.mid} onChange={(v) => update({ mid: v })} />
          <Knob label="Low" value={deck.low} onChange={(v) => update({ low: v })} />
        </div>

        <div className="flex flex-col items-center gap-1">
          <input
            type="range"
            min={0}
            max={100}
            value={deck.volume}
            onChange={(e) => update({ volume: Number(e.target.value) })}
            className="h-32 accent-purple-500"
            style={{ writingMode: "vertical-lr", direction: "rtl" }}
            aria-label={`Deck ${id} volume`}
          />
          <span className="text-[10px] uppercase tracking-wide text-gray-400">Vol</span>
          <span className="text-[10px] text-gray-500">{deck.volume.toFixed(0)}</span>
        </div>
      </div>
    </div>
  );
}

export default function Mixer({
  state,
  setState,
  info,
  peaks,
  actions,
  onTransition,
}: {
  state: MixerState;
  setState: (s: MixerState) => void;
  info: Record<DeckId, DeckInfo>;
  peaks: Record<DeckId, number[]>;
  actions: DeckActions;
  onTransition: (style: TransitionId, to: DeckId, seconds: number) => void;
}) {
  const [style, setStyle] = useState<TransitionId>("crossfade");
  const [secs, setSecs] = useState(8);

  return (
    <div className="space-y-4">
      <div className="flex flex-col gap-4 md:flex-row">
        <Deck id="A" state={state} setState={setState} info={info.A} peaks={peaks.A} actions={actions} />
        <Deck id="B" state={state} setState={setState} info={info.B} peaks={peaks.B} actions={actions} />
      </div>

      <div className="rounded-2xl border border-white/10 bg-white/5 p-4">
        <div className="mb-2 flex justify-between text-xs text-gray-400">
          <span>DECK A</span>
          <span className="uppercase tracking-wide">Crossfader</span>
          <span>DECK B</span>
        </div>
        <input
          type="range"
          min={0}
          max={100}
          value={state.crossfader}
          onChange={(e) => setState({ ...state, crossfader: Number(e.target.value) })}
          className="w-full accent-purple-500"
          aria-label="Crossfader"
        />
      </div>

      <div className="rounded-2xl border border-white/10 bg-white/5 p-4">
        <div className="mb-2 flex flex-wrap items-center justify-between gap-2 text-xs text-gray-400">
          <span className="uppercase tracking-wide">Transition</span>
          <span>{TRANSITIONS.find((t) => t.id === style)?.hint}</span>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <select
            value={style}
            onChange={(e) => setStyle(e.target.value as TransitionId)}
            className="rounded-lg border border-white/10 bg-black/40 px-2 py-1.5 text-xs outline-none focus:border-purple-400"
            aria-label="Transition style"
          >
            {TRANSITIONS.map((t) => (
              <option key={t.id} value={t.id}>
                {t.label}
              </option>
            ))}
          </select>
          <label className="flex items-center gap-1 text-xs text-gray-400">
            <input
              type="number"
              min={1}
              max={60}
              value={secs}
              onChange={(e) => setSecs(Math.min(60, Math.max(1, Number(e.target.value) || 8)))}
              className="w-14 rounded-lg border border-white/10 bg-black/40 px-2 py-1.5 text-xs outline-none focus:border-purple-400"
              aria-label="Transition length in seconds"
            />
            sec
          </label>
          <button onClick={() => onTransition(style, "A", secs)} className={smallBtn}>
            Mix → Deck A
          </button>
          <button onClick={() => onTransition(style, "B", secs)} className={smallBtn}>
            Mix → Deck B
          </button>
        </div>
      </div>
    </div>
  );
}