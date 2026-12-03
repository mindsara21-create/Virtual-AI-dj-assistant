export const GENRE_IDS = [
  "house",
  "techno",
  "hiphop",
  "trap",
  "dnb",
  "reggaeton",
  "baila",
  "pop",
  "lofi",
  "edm",
] as const;

export type GenreId = (typeof GENRE_IDS)[number];

export const MOOD_IDS = ["energetic", "dark", "happy", "chill", "aggressive", "dreamy"] as const;

export type MoodId = (typeof MOOD_IDS)[number];

export function isGenre(v: unknown): v is GenreId {
  return typeof v === "string" && (GENRE_IDS as readonly string[]).includes(v);
}

export function isMood(v: unknown): v is MoodId {
  return typeof v === "string" && (MOOD_IDS as readonly string[]).includes(v);
}

const clamp = (n: number, min: number, max: number) => Math.min(max, Math.max(min, n));

// Spaces are only there to make the patterns easy to read (4 groups of 4 steps = one bar)
const P = (s: string) => s.replace(/\s+/g, "");

// Pattern letters: kick/snare/chord "x" = hit | hat "c" closed, "o" open | bass: hex semitone above the root
type Preset = {
  label: string;
  bpm: [number, number];
  mode: "minor" | "major";
  clap: boolean;
  swing: number; // 0 - 0.3 (late off-beat 16th notes)
  ghost: boolean; // quiet extra snare hits
  melody: number; // 0 - 1 (how many notes the melody has)
  kicks: string[];
  snares: string[];
  hats: string[];
  basses: string[];
  chords: string[];
  bassWave: OscillatorType;
  chordWave: OscillatorType;
  leadWave: OscillatorType;
  progressions: number[][]; // chord roots (semitones from the key), one per bar
};

const PRESETS: Record<GenreId, Preset> = {
  house: {
    label: "House",
    bpm: [120, 128],
    mode: "minor",
    clap: true,
    swing: 0.06,
    ghost: false,
    melody: 0.45,
    kicks: ["x... x... x... x...", "x... x... x... x..x", "x... x... x..x x..."].map(P),
    snares: [".... x... .... x...", ".... x... .... x..x"].map(P),
    hats: ["c.o. c.o. c.o. c.o.", "c.cc c.o. c.cc c.o.", "..o. c.o. ..o. c.oc"].map(P),
    basses: ["..0. ..0. ..0. ..0.", ".0.. .0.. .0.. .0.5", "..0. .0.. ..0. ..3."].map(P),
    chords: ["x... ..x. .... ..x.", "..x. ..x. ..x. ..x.", "x... .... x... ...."].map(P),
    bassWave: "sawtooth",
    chordWave: "sawtooth",
    leadWave: "square",
    progressions: [
      [0, 8, 3, 10],
      [0, 10, 8, 7],
      [0, 3, 8, 10],
    ],
  },
  techno: {
    label: "Techno",
    bpm: [128, 138],
    mode: "minor",
    clap: true,
    swing: 0,
    ghost: false,
    melody: 0.3,
    kicks: ["x... x... x... x...", "x... x... x... x..x"].map(P),
    snares: [".... x... .... x...", ".... x... ..x. x..."].map(P),
    hats: ["cccc cccc cccc cccc", "c.c. c.c. c.c. c.c.", "..o. c.cc ..o. c.cc"].map(P),
    basses: ["0.0. 0.0. 0.0. 0.0.", ".0.0 .0.0 .0.0 .0.3", "0... ..0. 0... ..3."].map(P),
    chords: ["x... .... .... ....", "x... .... ..x. ...."].map(P),
    bassWave: "sawtooth",
    chordWave: "square",
    leadWave: "sawtooth",
    progressions: [
      [0, 0, 3, 10],
      [0, 0, 0, 7],
      [0, 3, 0, 8],
    ],
  },
  hiphop: {
    label: "Hip-hop",
    bpm: [80, 96],
    mode: "minor",
    clap: false,
    swing: 0.12,
    ghost: true,
    melody: 0.4,
    kicks: ["x..x ..x. ..x. ....", "x... ..x. x... ..x.", "x..x ..x. ...x ..x."].map(P),
    snares: [".... x... .... x...", ".... x... .... x..x"].map(P),
    hats: ["c.c. c.c. c.c. c.c.", "c.cc c.c. c.cc c.cc", "c.c. c.cc c.c. cccc"].map(P),
    basses: ["0..0 ..3. ..5. ....", "0... ..0. 3... ..5.", "0..0 ..0. ...3 ..5."].map(P),
    chords: ["x... .... x... ....", "x... .... .... ..x."].map(P),
    bassWave: "sine",
    chordWave: "triangle",
    leadWave: "triangle",
    progressions: [
      [0, 8, 5, 10],
      [0, 5, 8, 10],
      [0, 3, 8, 7],
    ],
  },
  trap: {
    label: "Trap",
    bpm: [130, 150],
    mode: "minor",
    clap: false,
    swing: 0,
    ghost: false,
    melody: 0.4,
    kicks: ["x... ..x. ..x. ....", "x... .... x..x ....", "x..x ..x. .... ..x."].map(P),
    snares: [".... .... x... ....", ".... .... x... ...x"].map(P),
    hats: ["cccc ..cc .c.c c.cc", "c.c. cccc c.c. cc.c", "cccc cccc ccc. c.cc"].map(P),
    basses: ["0... ..0. ..3. ....", "0... .... 0..3 ....", "0... ..0. .... 5..."].map(P),
    chords: ["x... .... .... ....", "x... .... ..x. ...."].map(P),
    bassWave: "sine",
    chordWave: "triangle",
    leadWave: "triangle",
    progressions: [
      [0, 0, 8, 10],
      [0, 8, 0, 7],
      [0, 5, 3, 10],
    ],
  },
  dnb: {
    label: "Drum & Bass",
    bpm: [170, 176],
    mode: "minor",
    clap: false,
    swing: 0,
    ghost: true,
    melody: 0.35,
    kicks: ["x... .... ..x. ....", "x... ..x. .... ....", "x... .... ..x. .x.."].map(P),
    snares: [".... x... .... x...", ".... x... ..x. x..."].map(P),
    hats: ["c.c. c.c. c.c. c.c.", "cc.c cc.c cc.c cc.c", "c.cc c.c. c.cc c.c."].map(P),
    basses: ["0... ..0. ..3. 0...", "0... .... 0.3. ....", "0..0 ...0 ..3. ..5."].map(P),
    chords: ["x... .... x... ....", "x... .... .... ...."].map(P),
    bassWave: "sawtooth",
    chordWave: "sawtooth",
    leadWave: "square",
    progressions: [
      [0, 8, 3, 10],
      [0, 3, 5, 10],
    ],
  },
  reggaeton: {
    label: "Reggaeton",
    bpm: [88, 100],
    mode: "minor",
    clap: false,
    swing: 0.04,
    ghost: false,
    melody: 0.4,
    kicks: ["x... x... x... x..."].map(P),
    snares: ["...x ..x. ...x ..x.", "...x ..x. ...x ..xx"].map(P),
    hats: ["c.c. c.c. c.c. c.c.", "cc.c cc.c cc.c cc.c"].map(P),
    basses: ["0..0 ..0. .0.. 0...", "0..0 ..0. ...0 ..0.", "0... ..0. 3..3 ..5."].map(P),
    chords: ["x..x ..x. ...x ..x.", "x... ..x. .... ..x."].map(P),
    bassWave: "sine",
    chordWave: "square",
    leadWave: "square",
    progressions: [
      [0, 8, 3, 10],
      [0, 10, 8, 7],
    ],
  },
  baila: {
    label: "Baila-style",
    bpm: [100, 112],
    mode: "major",
    clap: false,
    swing: 0.05,
    ghost: false,
    melody: 0.55,
    kicks: ["x..x ..x. .x.x ....", "x..x ..x. ..x. x...", "x... x..x ..x. ...."].map(P),
    snares: [".... x... .... x...", ".... x... ..x. x..."].map(P),
    hats: ["c.c. c.c. c.c. c.c.", "c.cc c.c. c.cc c.c."].map(P),
    basses: ["0..0 ..5. ..3. 5...", "0... 0.5. ..3. 5...", "0..0 ..0. 5..3 ..5."].map(P),
    chords: ["x..x ..x. ...x ..x.", "x.x. x.x. x.x. x.x."].map(P),
    bassWave: "triangle",
    chordWave: "triangle",
    leadWave: "square",
    progressions: [
      [0, 5, 7, 0],
      [0, 7, 5, 0],
      [0, 5, 0, 7],
    ],
  },
  pop: {
    label: "Pop",
    bpm: [110, 124],
    mode: "major",
    clap: true,
    swing: 0.03,
    ghost: false,
    melody: 0.6,
    kicks: ["x... x... x... x...", "x... x... x..x x..."].map(P),
    snares: [".... x... .... x..."].map(P),
    hats: ["c.o. c.o. c.o. c.o.", "c.c. c.c. c.c. c.cc"].map(P),
    basses: ["0... 0... 5... 7...", "0.0. ..0. 5.5. ..7.", "0... ..0. 7... ..5."].map(P),
    chords: ["x... x... x... x...", "x.x. ..x. x.x. ..x."].map(P),
    bassWave: "triangle",
    chordWave: "sawtooth",
    leadWave: "square",
    progressions: [
      [0, 7, 9, 5],
      [0, 5, 9, 7],
      [9, 5, 0, 7],
    ],
  },
  lofi: {
    label: "Lo-fi",
    bpm: [70, 86],
    mode: "minor",
    clap: false,
    swing: 0.25,
    ghost: true,
    melody: 0.5,
    kicks: ["x... .... ..x. ....", "x... ..x. .... ..x.", "x..x .... ..x. ...."].map(P),
    snares: [".... x... .... x...", ".... x... .... x..x"].map(P),
    hats: ["c.c. c.c. c.c. c.c.", "..c. ..c. ..c. ..cc"].map(P),
    basses: ["0... .... 0..3 ....", "0... ..0. .... 5...", "0... .... ..3. 0..."].map(P),
    chords: ["x... .... x... ....", "x... ..x. .... ...."].map(P),
    bassWave: "sine",
    chordWave: "triangle",
    leadWave: "sine",
    progressions: [
      [0, 8, 3, 10],
      [0, 5, 8, 7],
      [0, 3, 5, 8],
    ],
  },
  edm: {
    label: "EDM",
    bpm: [124, 130],
    mode: "minor",
    clap: true,
    swing: 0,
    ghost: false,
    melody: 0.7,
    kicks: ["x... x... x... x..."].map(P),
    snares: [".... x... .... x...", ".... x... .... x..x"].map(P),
    hats: ["..o. ..o. ..o. ..o.", "c.o. c.o. c.o. cco."].map(P),
    basses: ["..0. ..0. ..0. ..0.", ".0.0 .0.0 .0.0 .0.0"].map(P),
    chords: ["x... ..x. ..x. ....", "x.x. x.x. x.x. x.x."].map(P),
    bassWave: "sawtooth",
    chordWave: "sawtooth",
    leadWave: "sawtooth",
    progressions: [
      [0, 8, 3, 10],
      [0, 10, 8, 10],
      [8, 3, 10, 0],
    ],
  },
};

type Mood = {
  label: string;
  mode?: "minor" | "major";
  scale?: number[];
  bpmShift: number;
  energy: number;
  bright: number; // < 1 = darker, > 1 = brighter
  reverb: number;
  distort: boolean;
};

const MOODS: Record<MoodId, Mood> = {
  energetic: { label: "Energetic", bpmShift: 0, energy: 8, bright: 1, reverb: 0.15, distort: false },
  dark: {
    label: "Dark",
    mode: "minor",
    scale: [0, 1, 3, 5, 7, 8, 10],
    bpmShift: -4,
    energy: 6,
    bright: 0.55,
    reverb: 0.25,
    distort: false,
  },
  happy: {
    label: "Happy",
    mode: "major",
    scale: [0, 2, 4, 7, 9],
    bpmShift: 2,
    energy: 7,
    bright: 1.2,
    reverb: 0.15,
    distort: false,
  },
  chill: { label: "Chill", bpmShift: -8, energy: 3, bright: 0.65, reverb: 0.3, distort: false },
  aggressive: {
    label: "Aggressive",
    mode: "minor",
    scale: [0, 3, 5, 6, 7, 10],
    bpmShift: 4,
    energy: 10,
    bright: 1,
    reverb: 0.08,
    distort: true,
  },
  dreamy: { label: "Dreamy", bpmShift: -4, energy: 4, bright: 0.75, reverb: 0.5, distort: false },
};

const NOTE_NAMES = ["C", "C#", "D", "D#", "E", "F", "F#", "G", "G#", "A", "A#", "B"];

// "A minor", "C# major", "f" ...
export function parseKey(text: string): { semitone: number; mode: "minor" | "major" | null } | null {
  const m = text.trim().match(/^([a-g])\s*(#|b|sharp|flat)?\s*(major|minor|maj|min)?$/i);
  if (!m) return null;
  const base: Record<string, number> = { c: 0, d: 2, e: 4, f: 5, g: 7, a: 9, b: 11 };
  let semitone = base[m[1].toLowerCase()];
  const acc = (m[2] ?? "").toLowerCase();
  if (acc === "#" || acc === "sharp") semitone += 1;
  if (acc === "b" || acc === "flat") semitone -= 1;
  semitone = (semitone + 12) % 12;
  const q = (m[3] ?? "").toLowerCase();
  const mode = q.startsWith("maj") ? "major" : q.startsWith("min") ? "minor" : null;
  return { semitone, mode };
}

const midiFreq = (m: number) => 440 * Math.pow(2, (m - 69) / 12);

function isMinorChord(mode: "minor" | "major", offset: number) {
  const o = ((offset % 12) + 12) % 12;
  return mode === "major" ? [2, 4, 9].includes(o) : [0, 5, 7].includes(o);
}

// A small random number generator: the same seed always gives the same track
function rng(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

type Section = "intro" | "build" | "drop" | "break" | "outro";

function sectionOf(bar: number, bars: number): Section {
  const p = bar / bars;
  if (p < 0.125) return "intro";
  if (p < 0.25) return "build";
  if (p < 0.5) return "drop";
  if (p < 0.625) return "break";
  if (p < 0.875) return "drop";
  return "outro";
}

// ---------- the instruments ----------

type Ctx = OfflineAudioContext;

// Sends a copy of a sound to the reverb
function sendWet(ctx: Ctx, from: AudioNode, wet: AudioNode | null, amount: number) {
  if (!wet || amount <= 0) return;
  const s = ctx.createGain();
  s.gain.value = amount;
  from.connect(s);
  s.connect(wet);
}

function kick(ctx: Ctx, dest: AudioNode, t: number, vel: number) {
  const osc = ctx.createOscillator();
  const g = ctx.createGain();
  osc.type = "sine";
  osc.frequency.setValueAtTime(150, t);
  osc.frequency.exponentialRampToValueAtTime(45, t + 0.12);
  g.gain.setValueAtTime(vel, t);
  g.gain.exponentialRampToValueAtTime(0.001, t + 0.4);
  osc.connect(g);
  g.connect(dest);
  osc.start(t);
  osc.stop(t + 0.42);
}

function noiseHit(
  ctx: Ctx,
  dest: AudioNode,
  wet: AudioNode | null,
  noise: AudioBuffer,
  t: number,
  type: BiquadFilterType,
  freq: number,
  dur: number,
  gain: number,
  wetAmount = 0,
  startAt = 0
) {
  const src = ctx.createBufferSource();
  src.buffer = noise;
  const f = ctx.createBiquadFilter();
  f.type = type;
  f.frequency.value = freq;
  const g = ctx.createGain();
  g.gain.setValueAtTime(gain, t);
  g.gain.exponentialRampToValueAtTime(0.001, t + dur);
  src.connect(f);
  f.connect(g);
  g.connect(dest);
  sendWet(ctx, g, wet, wetAmount);
  src.start(t, startAt);
  src.stop(t + dur + 0.02);
}

function snare(
  ctx: Ctx,
  dest: AudioNode,
  wet: AudioNode | null,
  noise: AudioBuffer,
  t: number,
  clap: boolean,
  vel: number,
  startAt: number
) {
  if (clap) {
    noiseHit(ctx, dest, wet, noise, t, "bandpass", 1500, 0.12, 0.5 * vel, 0.35, startAt);
    noiseHit(ctx, dest, wet, noise, t + 0.012, "bandpass", 1500, 0.12, 0.45 * vel, 0.35, startAt);
    noiseHit(ctx, dest, wet, noise, t + 0.024, "bandpass", 1500, 0.2, 0.5 * vel, 0.35, startAt);
    return;
  }
  noiseHit(ctx, dest, wet, noise, t, "highpass", 1000, 0.18, 0.55 * vel, 0.2, startAt);
  const osc = ctx.createOscillator();
  const g = ctx.createGain();
  osc.type = "triangle";
  osc.frequency.value = 190;
  g.gain.setValueAtTime(0.4 * vel, t);
  g.gain.exponentialRampToValueAtTime(0.001, t + 0.1);
  osc.connect(g);
  g.connect(dest);
  osc.start(t);
  osc.stop(t + 0.12);
}

function hat(
  ctx: Ctx,
  dest: AudioNode,
  noise: AudioBuffer,
  t: number,
  open: boolean,
  vel: number,
  startAt: number
) {
  noiseHit(ctx, dest, null, noise, t, "highpass", 7000, open ? 0.22 : 0.05, (open ? 0.2 : 0.25) * vel, 0, startAt);
}

function bassNote(
  ctx: Ctx,
  dest: AudioNode,
  t: number,
  freq: number,
  dur: number,
  wave: OscillatorType,
  bright: number
) {
  const osc = ctx.createOscillator();
  osc.type = wave;
  osc.frequency.value = freq;
  const f = ctx.createBiquadFilter();
  f.type = "lowpass";
  f.frequency.setValueAtTime((wave === "sine" ? 800 : 900) * bright, t);
  f.frequency.exponentialRampToValueAtTime(180, t + dur);
  const g = ctx.createGain();
  g.gain.setValueAtTime(0.0001, t);
  g.gain.linearRampToValueAtTime(0.5, t + 0.01);
  g.gain.exponentialRampToValueAtTime(0.001, t + dur);
  osc.connect(f);
  f.connect(g);
  g.connect(dest);
  osc.start(t);
  osc.stop(t + dur + 0.02);
}

function chordStab(
  ctx: Ctx,
  dest: AudioNode,
  wet: AudioNode | null,
  t: number,
  rootMidi: number,
  minor: boolean,
  dur: number,
  wave: OscillatorType,
  bright: number,
  rand: () => number
) {
  const f = ctx.createBiquadFilter();
  f.type = "lowpass";
  f.frequency.value = 1800 * bright;
  const g = ctx.createGain();
  g.gain.setValueAtTime(0.0001, t);
  g.gain.linearRampToValueAtTime(0.1, t + 0.01);
  g.gain.exponentialRampToValueAtTime(0.001, t + dur);
  f.connect(g);
  g.connect(dest);
  sendWet(ctx, g, wet, 0.5);
  for (const n of [0, minor ? 3 : 4, 7]) {
    const osc = ctx.createOscillator();
    osc.type = wave;
    osc.frequency.value = midiFreq(rootMidi + n);
    osc.detune.value = (rand() - 0.5) * 12;
    osc.connect(f);
    osc.start(t);
    osc.stop(t + dur + 0.02);
  }
}

function padChord(
  ctx: Ctx,
  dest: AudioNode,
  wet: AudioNode | null,
  t: number,
  rootMidi: number,
  minor: boolean,
  dur: number,
  bright: number,
  rand: () => number
) {
  const f = ctx.createBiquadFilter();
  f.type = "lowpass";
  f.frequency.value = 900 * bright;
  const g = ctx.createGain();
  g.gain.setValueAtTime(0.0001, t);
  g.gain.linearRampToValueAtTime(0.06, t + Math.min(0.6, dur * 0.4));
  g.gain.setValueAtTime(0.06, t + dur * 0.7);
  g.gain.linearRampToValueAtTime(0.0001, t + dur);
  f.connect(g);
  g.connect(dest);
  sendWet(ctx, g, wet, 0.7);
  for (const n of [0, minor ? 3 : 4, 7, 12]) {
    const osc = ctx.createOscillator();
    osc.type = "triangle";
    osc.frequency.value = midiFreq(rootMidi + n);
    osc.detune.value = (rand() - 0.5) * 14;
    osc.connect(f);
    osc.start(t);
    osc.stop(t + dur + 0.05);
  }
}

function leadNote(
  ctx: Ctx,
  dest: AudioNode,
  wet: AudioNode | null,
  t: number,
  freq: number,
  dur: number,
  wave: OscillatorType,
  bright: number
) {
  const osc = ctx.createOscillator();
  osc.type = wave;
  osc.frequency.value = freq;
  const f = ctx.createBiquadFilter();
  f.type = "lowpass";
  f.frequency.setValueAtTime(3200 * bright, t);
  f.frequency.exponentialRampToValueAtTime(700 * bright, t + dur);
  const g = ctx.createGain();
  g.gain.setValueAtTime(0.0001, t);
  g.gain.linearRampToValueAtTime(0.09, t + 0.01);
  g.gain.exponentialRampToValueAtTime(0.001, t + dur);
  osc.connect(f);
  f.connect(g);
  g.connect(dest);
  sendWet(ctx, g, wet, 0.6);
  osc.start(t);
  osc.stop(t + dur + 0.02);
}

// A rising noise sweep that builds up to the drop
function riser(ctx: Ctx, dest: AudioNode, noise: AudioBuffer, t: number, dur: number) {
  const src = ctx.createBufferSource();
  src.buffer = noise;
  src.loop = true;
  const f = ctx.createBiquadFilter();
  f.type = "bandpass";
  f.Q.value = 1.5;
  f.frequency.setValueAtTime(400, t);
  f.frequency.exponentialRampToValueAtTime(9000, t + dur);
  const g = ctx.createGain();
  g.gain.setValueAtTime(0.0001, t);
  g.gain.linearRampToValueAtTime(0.22, t + dur);
  src.connect(f);
  f.connect(g);
  g.connect(dest);
  src.start(t);
  src.stop(t + dur + 0.05);
}

function makeImpulse(ctx: Ctx, seconds: number, rand: () => number) {
  const len = Math.floor(ctx.sampleRate * seconds);
  const buf = ctx.createBuffer(1, len, ctx.sampleRate);
  const d = buf.getChannelData(0);
  for (let i = 0; i < len; i++) d[i] = (rand() * 2 - 1) * Math.pow(1 - i / len, 3);
  return buf;
}

function distortionCurve(amount: number) {
  const n = 1024;
  const c = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const x = (i * 2) / n - 1;
    c[i] = Math.tanh(x * amount);
  }
  return c;
}

// ---------- WAV file ----------

function encodeWav(buffer: AudioBuffer): Blob {
  const data = buffer.getChannelData(0);
  const len = data.length;
  const ab = new ArrayBuffer(44 + len * 2);
  const v = new DataView(ab);
  const text = (offset: number, s: string) => {
    for (let i = 0; i < s.length; i++) v.setUint8(offset + i, s.charCodeAt(i));
  };

  text(0, "RIFF");
  v.setUint32(4, 36 + len * 2, true);
  text(8, "WAVE");
  text(12, "fmt ");
  v.setUint32(16, 16, true);
  v.setUint16(20, 1, true); // PCM
  v.setUint16(22, 1, true); // mono
  v.setUint32(24, buffer.sampleRate, true);
  v.setUint32(28, buffer.sampleRate * 2, true);
  v.setUint16(32, 2, true);
  v.setUint16(34, 16, true);
  text(36, "data");
  v.setUint32(40, len * 2, true);

  for (let i = 0; i < len; i++) {
    const s = Math.max(-1, Math.min(1, data[i]));
    v.setInt16(44 + i * 2, s < 0 ? s * 0x8000 : s * 0x7fff, true);
  }
  return new Blob([ab], { type: "audio/wav" });
}

// ---------- the beat maker ----------

export type BeatSpec = {
  genre: GenreId;
  mood?: MoodId;
  bpm?: number;
  bars?: number;
  key?: string;
  energy?: number; // 1 - 10
  melody?: boolean;
  seed?: number;
};

export type BeatResult = {
  blob: Blob;
  title: string;
  genre: GenreId;
  mood: MoodId;
  bpm: number;
  key: string;
  duration: number;
  seed: number;
};

export async function generateBeat(spec: BeatSpec): Promise<BeatResult> {
  const seed = (spec.seed ?? Math.floor(Math.random() * 1_000_000_000)) >>> 0;
  const rand = rng(seed);
  const pick = <T>(arr: T[]): T => arr[Math.floor(rand() * arr.length)];

  const preset = PRESETS[spec.genre];
  const moodId: MoodId = spec.mood ?? pick<MoodId>(["energetic", "dark", "happy", "chill", "dreamy"]);
  const mood = MOODS[moodId];

  const parsed = spec.key ? parseKey(spec.key) : null;
  const keySemitone = parsed ? parsed.semitone : Math.floor(rand() * 12);
  const mode = parsed?.mode ?? mood.mode ?? preset.mode;
  const keyName = `${NOTE_NAMES[keySemitone]} ${mode}`;

  const baseBpm = preset.bpm[0] + rand() * (preset.bpm[1] - preset.bpm[0]) + mood.bpmShift;
  const bpm = Math.round(clamp(spec.bpm ?? baseBpm, 60, 200));
  const bars = Math.round(clamp(spec.bars ?? 32, 8, 64));
  const energy = Math.round(clamp(spec.energy ?? mood.energy, 1, 10));
  const useMelody = spec.melody !== false;

  const scale =
    mood.scale && mood.mode === mode ? mood.scale : mode === "minor" ? [0, 3, 5, 7, 10] : [0, 2, 4, 7, 9];

  // Each track picks its own patterns, so no two tracks are the same
  const kickA = pick(preset.kicks);
  const kickB = pick(preset.kicks);
  const snareA = pick(preset.snares);
  const snareB = pick(preset.snares);
  const hatA = pick(preset.hats);
  const hatB = pick(preset.hats);
  const bassA = pick(preset.basses);
  const bassB = pick(preset.basses);
  const chordP = pick(preset.chords);
  const progression = pick(preset.progressions);

  // A two bar melody (as scale positions), plus a slightly changed version of it
  const top = scale.length * 2 - 1;
  const motifA: (number | null)[] = [];
  let idx = Math.floor(rand() * scale.length);
  for (let i = 0; i < 32; i++) {
    if (rand() < preset.melody * (i % 4 === 0 ? 1.3 : 0.8)) {
      idx = clamp(idx + Math.floor(rand() * 5) - 2, 0, top);
      motifA.push(idx);
    } else {
      motifA.push(null);
    }
  }
  const motifB = motifA.map((n) =>
    rand() < 0.22 ? (rand() < 0.4 ? null : clamp((n ?? idx) + Math.floor(rand() * 3) - 1, 0, top)) : n
  );

  const sampleRate = 44100;
  const stepDur = 60 / bpm / 4;
  const barDur = stepDur * 16;
  const musicLen = bars * barDur;
  const ctx = new OfflineAudioContext(1, Math.ceil((musicLen + 2) * sampleRate), sampleRate);

  // Everything goes through a compressor and a master volume (with a fade-out at the end)
  const comp = ctx.createDynamicsCompressor();
  const master = ctx.createGain();
  master.gain.setValueAtTime(0.85, 0);
  master.gain.setValueAtTime(0.85, Math.max(0, musicLen - 3));
  master.gain.linearRampToValueAtTime(0.0001, musicLen + 1.2);
  comp.connect(master);
  master.connect(ctx.destination);

  // Reverb bus
  const wet = ctx.createGain();
  const conv = ctx.createConvolver();
  conv.buffer = makeImpulse(ctx, 1.6, rand);
  const wetOut = ctx.createGain();
  wetOut.gain.value = mood.reverb * 2;
  wet.connect(conv);
  conv.connect(wetOut);
  wetOut.connect(comp);

  // The bass goes through a distortion in the "aggressive" mood
  let bassBus: AudioNode = comp;
  if (mood.distort) {
    const shaper = ctx.createWaveShaper();
    shaper.curve = distortionCurve(4);
    shaper.connect(comp);
    bassBus = shaper;
  }

  const noise = ctx.createBuffer(1, sampleRate, sampleRate);
  const nd = noise.getChannelData(0);
  for (let i = 0; i < nd.length; i++) nd[i] = rand() * 2 - 1;

  let bassRoot = 36 + keySemitone;
  if (bassRoot > 42) bassRoot -= 12;
  let chordRoot = 55 + keySemitone;
  if (chordRoot > 60) chordRoot -= 12;
  let leadRoot = 57 + keySemitone;
  if (leadRoot > 63) leadRoot -= 12;

  const hatDensity = 0.45 + energy * 0.055;
  const kickVel = 0.8 + energy * 0.02;
  const bassDur = stepDur * (preset.bassWave === "sine" ? 4 : 2.5);

  for (let bar = 0; bar < bars; bar++) {
    const barStart = bar * barDur;
    const section = sectionOf(bar, bars);
    const prevSection = bar > 0 ? sectionOf(bar - 1, bars) : null;
    const nextSection = bar + 1 < bars ? sectionOf(bar + 1, bars) : null;
    const isDrop = section === "drop";
    const isBreak = section === "break";
    const offset = progression[bar % progression.length];
    const alt = bar % 4 === 3;
    const minor = isMinorChord(mode, offset);

    const hasKick = !isBreak;
    const hasSnare = section === "build" || isDrop;
    const hasBass = section === "build" || isDrop;
    const hasChords = isDrop;
    const hasPad = section === "intro" || isBreak || section === "outro" || (isDrop && energy <= 5);
    const hasMelody = useMelody && (isBreak || (isDrop && energy >= 4));
    const fillNext = nextSection !== null && nextSection !== section && (nextSection === "drop" || nextSection === "build");

    const kickP = alt ? kickB : kickA;
    const snareP = alt ? snareB : snareA;
    const hatP = alt ? hatB : hatA;
    const bassP = alt ? bassB : bassA;
    const motif = Math.floor(bar / 4) % 2 === 1 ? motifB : motifA;

    if (hasPad) {
      padChord(ctx, comp, wet, barStart, chordRoot + (offset % 12), minor, barDur * 0.98, mood.bright, rand);
    }
    if (isDrop && prevSection !== "drop") {
      noiseHit(ctx, comp, wet, noise, barStart, "highpass", 5000, 1.4, 0.3, 0.3, 0);
    }
    if (fillNext && nextSection === "drop") {
      riser(ctx, comp, noise, barStart, barDur);
    }

    for (let step = 0; step < 16; step++) {
      const grid = barStart + step * stepDur;
      const t = grid + (step % 2 === 1 ? preset.swing * stepDur : 0);
      const vel = 0.88 + rand() * 0.12;
      const at = (p: string) => p[step] ?? ".";
      const noiseStart = rand() * 0.5;

      if (hasKick && at(kickP) === "x") kick(ctx, comp, grid, vel * kickVel);

      if (hasSnare && at(snareP) === "x") {
        snare(ctx, comp, wet, noise, grid, preset.clap, vel, noiseStart);
      } else if (hasSnare && preset.ghost && at(kickP) !== "x" && rand() < 0.05) {
        snare(ctx, comp, wet, noise, t, false, 0.22, noiseStart);
      }

      const h = at(hatP);
      let playHat: "c" | "o" | null = null;
      if (h === "o") playHat = "o";
      else if (h === "c" && rand() < (isBreak ? hatDensity * 0.6 : hatDensity)) playHat = "c";
      else if (h === "." && energy >= 8 && step % 2 === 1 && rand() < 0.3) playHat = "c";
      if (playHat) {
        hat(ctx, comp, noise, t, playHat === "o", (step % 2 === 0 ? vel : vel * 0.6) * (isBreak ? 0.6 : 1), noiseStart);
      }

      if (hasBass && at(bassP) !== ".") {
        const midi = bassRoot + ((offset + parseInt(at(bassP), 16)) % 12);
        bassNote(ctx, bassBus, t, midiFreq(midi), bassDur, preset.bassWave, mood.bright);
      }

      if (hasChords && at(chordP) === "x") {
        chordStab(ctx, comp, wet, t, chordRoot + (offset % 12), minor, stepDur * 3, preset.chordWave, mood.bright, rand);
      }

      if (hasMelody) {
        const m = motif[(bar % 2) * 16 + step];
        if (m !== null && m !== undefined) {
          const semi = scale[m % scale.length] + 12 * Math.floor(m / scale.length);
          leadNote(ctx, comp, wet, t, midiFreq(leadRoot + semi), stepDur * (1.5 + rand() * 1.5), preset.leadWave, mood.bright);
        }
      }

      // A short snare roll before a new section
      if (fillNext && step >= 12) {
        snare(ctx, comp, wet, noise, grid, false, 0.45 + (step - 12) * 0.15, noiseStart);
      }
    }
  }

  const rendered = await ctx.startRendering();
  return {
    blob: encodeWav(rendered),
    title: `${mood.label} ${preset.label} ${bpm} BPM (${keyName}) #${seed % 1000}`,
    genre: spec.genre,
    mood: moodId,
    bpm,
    key: keyName,
    duration: rendered.duration,
    seed,
  };
}