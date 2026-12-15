
import type { DeckId } from "@/lib/mixer";
import type { TrackAnalysisData } from "@/lib/analyze";

export type DJStyle =
  | "auto"
  | "tamil_live"
  | "sinhala_party"
  | "edm_festival"
  | "hiphop"
  | "deep_house"
  | "smooth_lounge";

export type DJTrack = {
  id: string;
  title: string;
  bpm: number | null;
  genre: string | null;
  musicalKey: string | null;
  durationSec: number | null;
  analysisData?: TrackAnalysisData | null;
};

export type DJShowAction = {
  type: "dj_show";
  style?: DJStyle;
  transitionSeconds?: number;
};

export type DJQueueItem = {
  track: DJTrack;
  deck: DeckId;
};

const STYLES: DJStyle[] = [
  "auto",
  "tamil_live",
  "sinhala_party",
  "edm_festival",
  "hiphop",
  "deep_house",
  "smooth_lounge",
];

export function isDJStyle(value: unknown): value is DJStyle {
  return STYLES.includes(value as DJStyle);
}

function genreMatches(track: DJTrack, words: string[]) {
  const genre = (track.genre ?? "").toLowerCase();
  const title = track.title.toLowerCase();

  return words.some(
    (word) => genre.includes(word) || title.includes(word)
  );
}

function scoreTrack(track: DJTrack, style: DJStyle) {
  let score = 0;

  switch (style) {
    case "tamil_live":
      if (genreMatches(track, ["tamil", "baila", "dance", "pop"])) {
        score += 30;
      }
      break;

    case "sinhala_party":
      if (genreMatches(track, ["sinhala", "baila", "party", "dance"])) {
        score += 30;
      }
      break;

    case "edm_festival":
      if (genreMatches(track, ["edm", "electronic", "house", "techno"])) {
        score += 30;
      }
      if (track.bpm && track.bpm >= 120) score += 10;
      break;

    case "hiphop":
      if (genreMatches(track, ["hiphop", "hip-hop", "rap", "trap"])) {
        score += 30;
      }
      break;

    case "deep_house":
      if (genreMatches(track, ["deep house", "house"])) {
        score += 30;
      }
      break;

    case "smooth_lounge":
      if (genreMatches(track, ["lounge", "chill", "lofi", "ambient"])) {
        score += 30;
      }
      break;

    case "auto":
      score += 10;
      break;
  }

  return score;
}

// Convert musical key to pitch class.
const KEY_NOTES: Record<string, number> = {
  C: 0,
  "B#": 0,
  "C#": 1,
  Db: 1,
  D: 2,
  "D#": 3,
  Eb: 3,
  E: 4,
  Fb: 4,
  "E#": 5,
  F: 5,
  "F#": 6,
  Gb: 6,
  G: 7,
  "G#": 8,
  Ab: 8,
  A: 9,
  "A#": 10,
  Bb: 10,
  B: 11,
  Cb: 11,
};

function parseKey(value: string | null): {
  pitch: number;
  minor: boolean;
} | null {
  if (!value) return null;

  const normalized = value
    .trim()
    .replace(/♯/g, "#")
    .replace(/♭/g, "b");

  const match = normalized.match(
    /^([A-Ga-g](?:#|b)?)(?:\s+|-)?(major|minor|maj|min|m)?$/i
  );

  if (!match) return null;

  const note = match[1][0].toUpperCase() + match[1].slice(1);
  const pitch = KEY_NOTES[note];

  if (pitch === undefined) return null;

  const mode = (match[2] ?? "major").toLowerCase();

  return {
    pitch,
    minor: mode === "minor" || mode === "min" || mode === "m",
  };
}

// Harmonic compatibility score.
// Same key, relative major/minor and nearby fifths are favored.
export function scoreKeyCompatibility(
  first: string | null,
  second: string | null
): number {
  const a = parseKey(first);
  const b = parseKey(second);

  if (!a || !b) return 0;

  if (a.pitch === b.pitch && a.minor === b.minor) {
    return 25;
  }

  // Relative major/minor.
  if (
    (a.pitch + 3) % 12 === b.pitch &&
    a.minor !== b.minor
  ) {
    return 20;
  }

  if (
    (b.pitch + 3) % 12 === a.pitch &&
    a.minor !== b.minor
  ) {
    return 20;
  }

  // Neighboring fifths.
  const distance = Math.min(
    (a.pitch - b.pitch + 12) % 12,
    (b.pitch - a.pitch + 12) % 12
  );

  if (distance === 5 || distance === 7) {
    return 15;
  }

  if (distance === 1 || distance === 2) {
    return 5;
  }

  return 0;
}

export function scoreBpmCompatibility(
  first: number | null,
  second: number | null
): number {
  if (!first || !second || first <= 0 || second <= 0) {
    return 0;
  }

  const directDifference = Math.abs(first - second);

  // Also consider half-time and double-time matching.
  const differences = [
    directDifference,
    Math.abs(first - second * 2),
    Math.abs(first * 2 - second),
  ];

  const difference = Math.min(...differences);

  if (difference <= 2) return 25;
  if (difference <= 4) return 20;
  if (difference <= 6) return 14;
  if (difference <= 10) return 8;
  if (difference <= 15) return 3;

  return -Math.min(20, difference);
}

export function createDJQueue(
  tracks: DJTrack[],
  style: DJStyle = "auto"
): DJQueueItem[] {
  const valid = tracks.filter(
    (track) => track.id && track.title
  );

  const sorted = [...valid].sort(
    (a, b) => scoreTrack(b, style) - scoreTrack(a, style)
  );

  return sorted.map((track, index) => ({
    track,
    deck: index % 2 === 0 ? "A" : "B",
  }));
}

export function chooseNextDJTrack(
  tracks: DJTrack[],
  currentBpm: number | null,
  usedIds: Set<string>,
  style: DJStyle,
  currentKey: string | null = null
): DJTrack | null {
  const available = tracks.filter(
    (track) => !usedIds.has(track.id)
  );

  if (available.length === 0) return null;

  return [...available].sort((a, b) => {
    const scoreA =
      scoreTrack(a, style) +
      scoreBpmCompatibility(currentBpm, a.bpm) +
      scoreKeyCompatibility(currentKey, a.musicalKey);

    const scoreB =
      scoreTrack(b, style) +
      scoreBpmCompatibility(currentBpm, b.bpm) +
      scoreKeyCompatibility(currentKey, b.musicalKey);

    return scoreB - scoreA;
  })[0];
}


