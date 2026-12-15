
import { createRules } from "@/lib/create-commands";
import { djRules } from "@/lib/dj-commands";

export type QuickResult = {
  reply: string;
  actions: unknown[];
};

type Rule = (text: string) => QuickResult | null;
type Target = "A" | "B" | "both";

function deckOf(text: string): Target {
  const m = text.match(/\bdeck\s*([ab])\b/i);
  return m ? (m[1].toUpperCase() as "A" | "B") : "both";
}

const where = (d: Target) => (d === "both" ? "" : ` on Deck ${d}`);

const eq = (band: string, delta: number, deck: Target = "both") => ({
  type: "eq",
  deck,
  band,
  delta,
});

const BANDS = [
  { names: /\b(bass|lows?)\b/i, band: "low", label: "bass" },
  { names: /\b(mids?|midrange)\b/i, band: "mid", label: "mids" },
  { names: /\b(treble|highs?)\b/i, band: "high", label: "treble" },
];

// Simple commands are handled instantly here, without calling the AI
const rules: Rule[] = [
  (t) =>
    /drop the bass/i.test(t)
      ? { reply: "Dropping the bass!", actions: [eq("low", 6, deckOf(t))] }
      : null,

  // load a track on a deck
  (t) => {
    const m = t.match(
      /^\s*(?:load|put|cue|play)\s+(.+?)\s+(?:on|to|in|into)\s+deck\s*([ab])\b/i
    );
    if (!m) return null;

    const deck = m[2].toUpperCase();
    const query = m[1].replace(/^["']|["']$/g, "").trim();

    return {
      reply: `Loading "${query}" to Deck ${deck}...`,
      actions: [{ type: "load", deck, query }],
    };
  },

  // mix / transition into a deck
  (t) => {
    const m = t.match(
      /\b(?:mix|transition|blend|crossfade)\b.*?\bdeck\s*([ab])\b/i
    );
    if (!m) return null;

    const secs = t.match(/(\d+(?:\.\d+)?)\s*(?:s|sec|secs|seconds)\b/i);
    const seconds = secs
      ? Math.min(60, Math.max(1, Number(secs[1])))
      : 8;

    const to = m[1].toUpperCase();

    return {
      reply: `Mixing into Deck ${to} over ${seconds} seconds...`,
      actions: [{ type: "mix", to, seconds }],
    };
  },

  // instant fade
  (t) => {
    const m = t.match(/\b(?:fade|go|switch|move|cross)\b.*\bdeck\s*([ab])\b/i);
    if (!m) return null;

    const to = m[1].toUpperCase();

    return {
      reply: `Fading to Deck ${to}!`,
      actions: [{ type: "crossfader", value: to === "A" ? 0 : 100 }],
    };
  },

  // center crossfader
  (t) =>
    /\b(center|centre|middle)\b.*\b(crossfader|fader)\b|\bcrossfader\b.*\b(center|centre|middle)\b/i.test(
      t
    )
      ? {
          reply: "Crossfader centered.",
          actions: [{ type: "crossfader", value: 50 }],
        }
      : null,

  // play / pause one deck
  (t) => {
    const m = t.match(/\b(play|start|resume|pause|stop)\b.*\bdeck\s*([ab])\b/i);
    if (!m) return null;

    const deck = m[2].toUpperCase();
    const playing = /^(play|start|resume)$/i.test(m[1]);

    return {
      reply: `${playing ? "Playing" : "Paused"} Deck ${deck}.`,
      actions: [{ type: playing ? "play" : "pause", deck }],
    };
  },

  // reset EQ
  (t) =>
    /\b(reset|flatten)\b/i.test(t)
      ? {
          reply: "EQ reset to flat.",
          actions: [{ type: "reset_eq", deck: deckOf(t) }],
        }
      : null,

  // bass / mids / treble up or down
  (t) => {
    for (const b of BANDS) {
      if (!b.names.test(t)) continue;

      const deck = deckOf(t);

      if (/\bkill\b/i.test(t)) {
        return {
          reply: `Killing the ${b.label}${where(deck)}.`,
          actions: [eq(b.band, -12, deck)],
        };
      }

      if (/\b(less|cut|reduce|lower|down|decrease|remove|drop)\b/i.test(t)) {
        return {
          reply: `Less ${b.label}${where(deck)}.`,
          actions: [eq(b.band, -4, deck)],
        };
      }

      if (/\b(more|add|boost|increase|raise|up)\b/i.test(t)) {
        return {
          reply: `More ${b.label}${where(deck)}!`,
          actions: [eq(b.band, 4, deck)],
        };
      }
    }

    return null;
  },

  // reduce energy - exact simple commands only
  (t) =>
    /^\s*(?:make it calmer|calm it down|chill it out|relax the music)\s*[.!?]*$/i.test(
      t
    )
      ? {
          reply: "Calming things down.",
          actions: [
            eq("high", -3),
            eq("low", -3),
            { type: "volume", deck: "both", delta: -10 },
          ],
        }
      : null,

  // increase energy - exact simple commands only
  (t) =>
    /^\s*(?:make it more energetic|increase energy|pump it up|hype it up)\s*[.!?]*$/i.test(
      t
    )
      ? {
          reply: "Turning up the energy!",
          actions: [
            eq("high", 3),
            eq("low", 3),
            { type: "volume", deck: "both", delta: 10 },
          ],
        }
      : null,

  // set volume
  (t) => {
    const m = t.match(/\bvolume\b.*?(\d{1,3})\b/i);
    if (!m) return null;

    const value = Math.min(100, Number(m[1]));
    const deck = deckOf(t);

    return {
      reply: `Volume set to ${value}${where(deck)}.`,
      actions: [{ type: "volume", deck, value }],
    };
  },

  // louder
  (t) =>
    /^\s*(?:louder|volume up|turn it up|turn up)\s*[.!?]*$/i.test(t)
      ? {
          reply: "Louder!",
          actions: [{ type: "volume", deck: deckOf(t), delta: 10 }],
        }
      : null,

  // quieter
  (t) =>
    /^\s*(?:quieter|softer|volume down|turn it down|turn down)\s*[.!?]*$/i.test(
      t
    )
      ? {
          reply: "Quieter.",
          actions: [{ type: "volume", deck: deckOf(t), delta: -10 }],
        }
      : null,

  // pause both decks
  (t) =>
    /^\s*(pause|stop)(\s+(both|all|music|everything))?\s*[.!?]*$/i.test(t)
      ? {
          reply: "Paused.",
          actions: [{ type: "pause", deck: "both" }],
        }
      : null,

  // play both decks
  (t) =>
    /^\s*(play|start)(\s+(both|all|music|everything))?\s*[.!?]*$/i.test(t)
      ? {
          reply: "Playing.",
          actions: [{ type: "play", deck: "both" }],
        }
      : null,
];

export function matchQuickCommand(text: string): QuickResult | null {
  for (const rule of [...createRules, ...djRules, ...rules]) {
    const result = rule(text);
    if (result) return result;
  }

  return null;
}
