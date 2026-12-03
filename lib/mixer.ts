export type DeckId = "A" | "B";

export type DeckState = {
  title: string;
  playing: boolean;
  volume: number; // 0 - 100
  high: number; // -12 to +12 dB
  mid: number;
  low: number;
  tempo: number; // -16 to +16 (% speed change)
  filter: number; // -100 (low-pass) to +100 (high-pass), 0 = off
  echo: number; // 0 - 100
};

export type MixerState = {
  A: DeckState;
  B: DeckState;
  crossfader: number; // 0 = Deck A, 100 = Deck B
};

const emptyDeck = (id: DeckId): DeckState => ({
  title: `Deck ${id} - no track loaded`,
  playing: false,
  volume: 80,
  high: 0,
  mid: 0,
  low: 0,
  tempo: 0,
  filter: 0,
  echo: 0,
});

export const defaultMixer: MixerState = {
  A: emptyDeck("A"),
  B: emptyDeck("B"),
  crossfader: 50,
};

export const clamp = (n: number, min: number, max: number) =>
  Math.min(max, Math.max(min, n));

// Returns a copy of the mixer state with one deck changed
export function patchDeck(state: MixerState, id: DeckId, patch: Partial<DeckState>): MixerState {
  return id === "A"
    ? { ...state, A: { ...state.A, ...patch } }
    : { ...state, B: { ...state.B, ...patch } };
}

function targets(deck: unknown): DeckId[] {
  if (deck === "A") return ["A"];
  if (deck === "B") return ["B"];
  return ["A", "B"];
}

// Empty or missing values become NaN so they are ignored (Number("") would be 0)
const num = (v: unknown) => (v === undefined || v === null || v === "" ? NaN : Number(v));

// Commands coming from the AI are untrusted, so every one is validated before use.
// "load", "mix", "generate", "sync", "cue" and "loop" are handled in the Studio page.
export function applyActions(state: MixerState, actions: unknown[]): MixerState {
  const next: MixerState = { ...state, A: { ...state.A }, B: { ...state.B } };

  for (const raw of actions) {
    if (!raw || typeof raw !== "object") continue;
    const a = raw as Record<string, unknown>;
    const value = num(a.value);
    const delta = num(a.delta);

    if (a.type === "eq") {
      const band = a.band;
      if (band === "low" || band === "mid" || band === "high") {
        for (const d of targets(a.deck)) {
          if (!Number.isNaN(value)) next[d][band] = clamp(value, -12, 12);
          else if (!Number.isNaN(delta)) next[d][band] = clamp(next[d][band] + delta, -12, 12);
        }
      }
    } else if (a.type === "reset_eq") {
      for (const d of targets(a.deck)) {
        next[d].low = 0;
        next[d].mid = 0;
        next[d].high = 0;
      }
    } else if (a.type === "volume") {
      for (const d of targets(a.deck)) {
        if (!Number.isNaN(value)) next[d].volume = clamp(value, 0, 100);
        else if (!Number.isNaN(delta)) next[d].volume = clamp(next[d].volume + delta, 0, 100);
      }
    } else if (a.type === "tempo") {
      for (const d of targets(a.deck)) {
        if (!Number.isNaN(value)) next[d].tempo = clamp(value, -16, 16);
        else if (!Number.isNaN(delta)) next[d].tempo = clamp(next[d].tempo + delta, -16, 16);
      }
    } else if (a.type === "filter") {
      for (const d of targets(a.deck)) {
        if (!Number.isNaN(value)) next[d].filter = clamp(value, -100, 100);
        else if (!Number.isNaN(delta)) next[d].filter = clamp(next[d].filter + delta, -100, 100);
      }
    } else if (a.type === "echo") {
      for (const d of targets(a.deck)) {
        if (!Number.isNaN(value)) next[d].echo = clamp(value, 0, 100);
        else if (!Number.isNaN(delta)) next[d].echo = clamp(next[d].echo + delta, 0, 100);
      }
    } else if (a.type === "crossfader") {
      if (!Number.isNaN(value)) next.crossfader = clamp(value, 0, 100);
    } else if (a.type === "play" || a.type === "pause") {
      for (const d of targets(a.deck)) {
        next[d].playing = a.type === "play";
      }
    }
  }

  return next;
}