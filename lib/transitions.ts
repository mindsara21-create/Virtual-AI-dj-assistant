import type { Dispatch, SetStateAction } from "react";
import { clamp, patchDeck, type DeckId, type MixerState } from "@/lib/mixer";

export type TransitionId =
  | "crossfade"
  | "cut"
  | "fade"
  | "bass_swap"
  | "filter_sweep"
  | "highpass_sweep"
  | "echo_out"
  | "backspin"
  | "brake"
  | "loop_roll";

export const TRANSITIONS: { id: TransitionId; label: string; hint: string }[] = [
  { id: "crossfade", label: "Crossfade", hint: "Smooth blend from one deck to the other" },
  { id: "cut", label: "Cut", hint: "Instant switch" },
  { id: "fade", label: "Fade out / in", hint: "The old deck fades out, then the new deck fades in" },
  { id: "bass_swap", label: "Bass swap", hint: "The bass moves from the old deck to the new one" },
  { id: "filter_sweep", label: "Filter sweep", hint: "The old deck gets muffled as the new one comes in" },
  { id: "highpass_sweep", label: "High-pass sweep", hint: "The old deck thins out as the new one comes in" },
  { id: "echo_out", label: "Echo out", hint: "The old deck echoes away" },
  { id: "backspin", label: "Backspin", hint: "The old deck spins backwards and stops" },
  { id: "brake", label: "Brake", hint: "The old deck slows to a stop like a turntable" },
  { id: "loop_roll", label: "Loop roll", hint: "The old deck loops shorter and shorter, then drops" },
];

export function isTransition(v: unknown): v is TransitionId {
  return TRANSITIONS.some((t) => t.id === v);
}

// Everything a transition needs from the Studio page
export type TransitionHost = {
  setMixer: Dispatch<SetStateAction<MixerState>>;
  getMixer: () => MixerState;
  hasTrack: (id: DeckId) => boolean;
  hasCue: (id: DeckId) => boolean;
  sync: (id: DeckId) => string;
  goCue: (id: DeckId) => void;
  setLoop: (id: DeckId, beats: number) => void;
  clearLoop: (id: DeckId) => void;
  backspin: (id: DeckId) => void;
  brake: (id: DeckId, seconds: number) => void;
};

const lerp = (a: number, b: number, p: number) => a + (b - a) * p;
const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

// Calls fn(progress 0..1) 20 times a second for the given number of seconds
function tween(seconds: number, fn: (p: number) => void): Promise<void> {
  return new Promise((resolve) => {
    const steps = Math.max(1, Math.round(seconds * 20));
    let n = 0;
    const timer = setInterval(() => {
      n++;
      fn(n / steps);
      if (n >= steps) {
        clearInterval(timer);
        resolve();
      }
    }, 50);
  });
}

let busy = false;

export async function runTransition(
  host: TransitionHost,
  id: TransitionId,
  to: DeckId,
  seconds: number
): Promise<string> {
  if (busy) return "A transition is already running.";
  if (!host.hasTrack(to)) return `Load a track on Deck ${to} first.`;

  const from: DeckId = to === "A" ? "B" : "A";

  // Try BPM sync, but do not stop Auto DJ when tracks are too far apart.
  const syncResult = host.sync(to);
  if (!syncResult.startsWith("Deck " + to + " synced (")) {
    console.warn("BPM sync skipped; continuing transition:", syncResult);
  }

  const start = host.getMixer();
  const S = clamp(seconds, 1, 60);
  const target = to === "A" ? 0 : 100;
  const x0 = start.crossfader;
  const orig = { ...start[from] };
  const origTo = { ...start[to] };

  // Start the new deck from its cue point, with its tempo matched to the old deck
  const begin = () => {
    if (host.hasCue(to)) host.goCue(to);
    host.setMixer((m) => patchDeck(m, to, { playing: true }));
  };

  // Stop the old deck and give its knobs their old values back
  const finish = (keepEcho = false) => {
    host.clearLoop(from);
    host.setMixer((m) =>
      patchDeck(m, from, {
        playing: false,
        volume: orig.volume,
        low: orig.low,
        mid: orig.mid,
        high: orig.high,
        filter: orig.filter,
        ...(keepEcho ? {} : { echo: orig.echo }),
      })
    );
  };

  const slideCrossfader = (p: number) =>
    host.setMixer((m) => ({ ...m, crossfader: lerp(x0, target, p) }));

  busy = true;
  try {
    // If the old deck is not playing there is nothing to mix out of
    if (!start[from].playing) {
      begin();
      host.setMixer((m) => ({ ...m, crossfader: target }));
      return `Deck ${to} started.`;
    }

    switch (id) {
      case "crossfade": {
        begin();
        await tween(S, slideCrossfader);
        finish();
        break;
      }

      case "cut": {
        begin();
        host.setMixer((m) => ({ ...m, crossfader: target }));
        finish();
        break;
      }

      case "fade": {
        host.setMixer((m) => ({ ...m, crossfader: 50 }));
        await tween(S / 2, (p) =>
          host.setMixer((m) => patchDeck(m, from, { volume: lerp(orig.volume, 0, p) }))
        );
        finish();
        host.setMixer((m) => ({ ...patchDeck(m, to, { volume: 0 }), crossfader: target }));
        begin();
        await tween(S / 2, (p) =>
          host.setMixer((m) => patchDeck(m, to, { volume: lerp(0, origTo.volume, p) }))
        );
        break;
      }

      case "bass_swap": {
        host.setMixer((m) => ({ ...patchDeck(m, to, { low: -12 }), crossfader: 50 }));
        begin();
        await tween(S, (p) =>
          host.setMixer((m) => {
            const outLow = p < 0.5 ? orig.low : lerp(orig.low, -12, (p - 0.5) * 2);
            const inLow = p < 0.5 ? -12 : lerp(-12, origTo.low, (p - 0.5) * 2);
            const s = patchDeck(patchDeck(m, from, { low: outLow }), to, { low: inLow });
            return { ...s, crossfader: lerp(50, target, p) };
          })
        );
        finish();
        break;
      }

      case "filter_sweep":
      case "highpass_sweep": {
        const end = id === "filter_sweep" ? -100 : 100;
        begin();
        await tween(S, (p) =>
          host.setMixer((m) => ({
            ...patchDeck(m, from, { filter: lerp(orig.filter, end, p) }),
            crossfader: lerp(x0, target, p),
          }))
        );
        finish();
        break;
      }

      case "echo_out": {
        begin();
        host.setMixer((m) => patchDeck(m, from, { echo: 85 }));
        await tween(Math.max(1, S * 0.35), slideCrossfader);
        finish(true);
        await sleep(3500); // let the echo ring out
        host.setMixer((m) => patchDeck(m, from, { echo: orig.echo }));
        break;
      }

      case "backspin": {
        begin();
        host.backspin(from);
        host.setMixer((m) => patchDeck(m, from, { playing: false }));
        await tween(1.4, slideCrossfader);
        finish();
        break;
      }

      case "brake": {
        begin();
        host.brake(from, S);
        await tween(S, slideCrossfader);
        finish();
        break;
      }

      case "loop_roll": {
        begin();
        host.setLoop(from, 1);
        let stage = 0;
        await tween(S, (p) => {
          if (stage === 0 && p >= 0.3) {
            host.setLoop(from, 0.5);
            stage = 1;
          }
          if (stage === 1 && p >= 0.55) {
            host.setLoop(from, 0.25);
            stage = 2;
          }
          host.setMixer((m) => ({
            ...m,
            crossfader: lerp(x0, target, Math.max(0, (p - 0.3) / 0.7)),
          }));
        });
        finish();
        break;
      }
    }

    const label = TRANSITIONS.find((t) => t.id === id)?.label ?? id;
    return `${label} into Deck ${to} done.`;
  } finally {
    busy = false;
  }
}
