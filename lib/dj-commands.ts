import type { QuickResult } from "@/lib/quick-commands";

type Rule = (text: string) => QuickResult | null;
type Target = "A" | "B" | "both";

function deckOf(text: string): Target {
  const m = text.match(/\bdeck\s*([ab])\b/i);
  return m ? (m[1].toUpperCase() as "A" | "B") : "both";
}

// Commands that need exactly one deck use Deck A when none is named
function oneDeck(text: string): "A" | "B" {
  return deckOf(text) === "B" ? "B" : "A";
}

const where = (d: Target) => (d === "both" ? "" : ` on Deck ${d}`);

// These rules are checked before the other quick commands
export const djRules: Rule[] = [

  // mix with a transition style: "mix to deck B with echo in 10 seconds"
  (t) => {
    const m = t.match(/\b(?:mix|transition|blend|crossfade|switch)\b.*?\bdeck\s*([ab])\b/i);
    if (!m) return null;
    const styles: [RegExp, string][] = [
      [/\bbass\s*swap\b/i, "bass_swap"],
      [/\bhigh[\s-]?pass\b|\bbuild\b/i, "highpass_sweep"],
      [/\bfilter\b|\bsweep\b|\bmuffle/i, "filter_sweep"],
      [/\becho\b|\bdelay\b/i, "echo_out"],
      [/\bback\s*spin\b|\bspin\s*back\b/i, "backspin"],
      [/\bbrake\b|\bturntable\b/i, "brake"],
      [/\bloop\s*roll\b|\broll\b/i, "loop_roll"],
      [/\bcut\b|\binstant\b/i, "cut"],
      [/\bfade\b/i, "fade"],
    ];
    const style = styles.find(([re]) => re.test(t))?.[1];
    if (!style) return null;
    const secs = t.match(/(\d+(?:\.\d+)?)\s*(?:s|sec|secs|seconds)\b/i);
    const seconds = secs ? Math.min(60, Math.max(1, Number(secs[1]))) : 8;
    const to = m[1].toUpperCase();
    return {
      reply: `Mixing into Deck ${to} (${style.replace("_", " ")}, ${seconds}s)...`,
      actions: [{ type: "mix", to, seconds, style }],
    };
  },

  // filter: "filter -60 on deck A", "filter off"
  (t) => {
    if (!/\bfilter\b/i.test(t)) return null;
    const deck = deckOf(t);
    if (/\b(reset|clear|remove|off|no|stop)\b/i.test(t)) {
      return { reply: `Filter off${where(deck)}.`, actions: [{ type: "filter", deck, value: 0 }] };
    }
    const m = t.match(/\bfilter\b[^\d+-]*([+-]?\d+)/i);
    if (!m) return null;
    const value = Math.max(-100, Math.min(100, Number(m[1])));
    return { reply: `Filter ${value}${where(deck)}.`, actions: [{ type: "filter", deck, value }] };
  },

  // echo: "echo 60 on deck A", "echo off"
  (t) => {
    if (!/\becho\b/i.test(t)) return null;
    const deck = deckOf(t);
    if (/\b(reset|clear|remove|off|no|stop)\b/i.test(t)) {
      return { reply: `Echo off${where(deck)}.`, actions: [{ type: "echo", deck, value: 0 }] };
    }
    const m = t.match(/\becho\b[^\d]*(\d+)/i);
    const value = m ? Math.max(0, Math.min(100, Number(m[1]))) : 50;
    return { reply: `Echo ${value}${where(deck)}.`, actions: [{ type: "echo", deck, value }] };
  },
  // sync deck B to A
  (t) => {
    if (!/\bsync\b/i.test(t)) return null;
    const m = t.match(/\bsync\b\s*(?:deck\s*)?([ab])\b/i) ?? t.match(/\bdeck\s*([ab])\b/i);
    const to = m ? (m[1].toUpperCase() as "A" | "B") : "B";
    return {
      reply: `Syncing Deck ${to} to the other deck...`,
      actions: [{ type: "sync", deck: to }],
    };
  },

  // reset the tempo
  (t) => {
    if (!/\b(reset|zero|normal)\b.*\b(tempo|pitch|speed)\b/i.test(t)) return null;
    const deck = deckOf(t);
    return {
      reply: `Tempo reset${where(deck)}.`,
      actions: [{ type: "tempo", deck, value: 0 }],
    };
  },

  // set tempo to +5 / tempo -4 on deck B
  (t) => {
    const m = t.match(/\b(?:tempo|pitch)\b[^\d+-]*([+-]?\d+(?:\.\d+)?)/i);
    if (!m) return null;
    const value = Math.max(-16, Math.min(16, Number(m[1])));
    const deck = deckOf(t);
    return {
      reply: `Tempo ${value > 0 ? "+" : ""}${value}%${where(deck)}.`,
      actions: [{ type: "tempo", deck, value }],
    };
  },

  // slow down
  (t) => {
    const slow = /\bslow(?:er)?\b/i.test(t) || /\btempo\b.*\b(down|lower|reduce|decrease)\b/i.test(t);
    if (!slow) return null;
    const deck = deckOf(t);
    return {
      reply: `Slowing it down${where(deck)}.`,
      actions: [{ type: "tempo", deck, delta: -4 }],
    };
  },

  // speed up
  (t) => {
    const fast =
      /\bfaster\b|\bspeed(?:\s*it)?\s*up\b/i.test(t) || /\btempo\b.*\b(up|raise|increase|higher)\b/i.test(t);
    if (!fast) return null;
    const deck = deckOf(t);
    return {
      reply: `Speeding it up${where(deck)}.`,
      actions: [{ type: "tempo", deck, delta: 4 }],
    };
  },

  // cue points
  (t) =>
    /\b(set|mark|save|remember)\b.*\bcue\b/i.test(t)
      ? {
          reply: `Cue point set on Deck ${oneDeck(t)}.`,
          actions: [{ type: "cue_set", deck: oneDeck(t) }],
        }
      : null,

  (t) =>
    /\b(go to|jump to|return to|back to)\b.*\bcue\b|\bcue\b.*\b(go|jump|return)\b/i.test(t)
      ? {
          reply: `Jumping to the cue point on Deck ${oneDeck(t)}.`,
          actions: [{ type: "cue_go", deck: oneDeck(t) }],
        }
      : null,

  // loops
  (t) =>
    /\b(exit|stop|end|clear|release|cancel)\b.*\bloop\b|\bno loop\b/i.test(t)
      ? {
          reply: `Loop off on Deck ${oneDeck(t)}.`,
          actions: [{ type: "loop_off", deck: oneDeck(t) }],
        }
      : null,

  (t) => {
    if (!/\bloop\b/i.test(t)) return null;
    const m = t.match(/\bloop\b[^\d]*(\d+)/i);
    let beats = m ? Number(m[1]) : 4;
    if (/\bbars?\b/i.test(t)) beats *= 4;
    if (![1, 2, 4, 8, 16].includes(beats)) beats = 4;
    return {
      reply: `Looping ${beats} beats on Deck ${oneDeck(t)}.`,
      actions: [{ type: "loop", deck: oneDeck(t), beats }],
    };
  },
];
