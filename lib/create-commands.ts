import type { QuickResult } from "@/lib/quick-commands";

type Rule = (text: string) => QuickResult | null;

const GENRES: { id: string; re: RegExp }[] = [
  { id: "techno", re: /\btechno\b/i },
  { id: "trap", re: /\btrap\b/i },
  { id: "dnb", re: /\bdnb\b|drum\s*(?:and|&|n)\s*bass|jungle/i },
  { id: "reggaeton", re: /reggaeton|dembow|latin/i },
  { id: "baila", re: /\bbaila\b|sinhala/i },
  { id: "lofi", re: /lo[\s-]?fi|chill\s*hop/i },
  { id: "hiphop", re: /hip[\s-]?hop|\brap\b|boom\s*bap/i },
  { id: "pop", re: /\bpop\b/i },
  { id: "edm", re: /\bedm\b|big\s*room|festival/i },
  { id: "house", re: /\bhouse\b/i },
];

const MOODS: { id: string; re: RegExp }[] = [
  { id: "aggressive", re: /aggressive|\bhard\b|heavy|angry|intense|brutal/i },
  { id: "dark", re: /\bdark\b|evil|scary|sinister|creepy/i },
  { id: "dreamy", re: /dreamy|ambient|floaty|atmospheric|spacey/i },
  { id: "chill", re: /\bchill\b|relaxed|\bcalm\b|mellow|smooth|\bsad\b|\bslow\b/i },
  { id: "happy", re: /happy|cheerful|bright|uplifting|\bfun\b|\bparty\b|summer/i },
  { id: "energetic", re: /energetic|\bhype\b|upbeat|\bclub\b|banger|\bfast\b/i },
];

// "make a dark trap beat", "make 5 different house beats", "create a chill lofi beat at 80 bpm in A minor",
// "generate a happy pop track without melody", "make a techno track high energy 16 bars"
export const createRules: Rule[] = [
  (t) => {
    if (!/\b(make|create|generate|produce|compose|build)\b\s+(?:me\s+)?(?:a|an|some|new|another|\d+)\b/i.test(t)) {
      return null;
    }
    if (!/\b(beats?|tracks?|loops?|songs?|music|tunes?|rhythms?|instrumentals?|grooves?)\b/i.test(t)) {
      return null;
    }

    const genre = GENRES.find((g) => g.re.test(t))?.id ?? "house";
    const mood = MOODS.find((m) => m.re.test(t))?.id;

    const bpmMatch = t.match(/(\d{2,3})\s*bpm/i);
    const barsMatch = t.match(/(\d{1,2})\s*bars?\b/i);
    const keyMatch = t.match(/\bin\s+([a-g])\s*(#|b|sharp|flat)?\s*(major|minor)\b/i);
    const energyMatch = t.match(/\benergy\s*(?:level\s*)?(\d{1,2})\b/i);
    const countMatch = t.match(/(\d{1,2})\s*(?:different\s+|new\s+|unique\s+)?(?:beats|tracks|songs|loops|tunes)\b/i);

    const action: Record<string, unknown> = { type: "generate", genre };
    if (mood) action.mood = mood;
    if (bpmMatch) action.bpm = Number(bpmMatch[1]);
    if (barsMatch) action.bars = Number(barsMatch[1]);
    if (keyMatch) action.key = `${keyMatch[1]}${keyMatch[2] ?? ""} ${keyMatch[3]}`;

    if (energyMatch) action.energy = Number(energyMatch[1]);
    else if (/\bhigh\s+energy\b/i.test(t)) action.energy = 9;
    else if (/\blow\s+energy\b/i.test(t)) action.energy = 3;

    if (countMatch) action.count = Math.min(10, Math.max(1, Number(countMatch[1])));
    else if (/\ba few\b/i.test(t)) action.count = 3;

    if (/\b(no|without)\s+melod(?:y|ies)\b|drums\s+only|just\s+drums/i.test(t)) action.melody = false;

    const count = typeof action.count === "number" ? action.count : 1;
    return {
      reply: `Creating ${count > 1 ? count + " " : "a "}${mood ? mood + " " : ""}${genre} beat${count > 1 ? "s" : ""}... this takes a few seconds each.`,
      actions: [action],
    };
  },
];