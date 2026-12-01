import type { DeckId, MixerState } from "@/lib/mixer";
import { detectBpm } from "@/lib/analyze";

const PEAK_COUNT = 700;

// Waveform: the loudest point of each small slice of the song
function computePeaks(buffer: AudioBuffer): number[] {
  const data = buffer.getChannelData(0);
  const block = Math.max(1, Math.floor(data.length / PEAK_COUNT));
  const peaks: number[] = [];
  for (let i = 0; i < PEAK_COUNT; i++) {
    const start = i * block;
    const end = Math.min(start + block, data.length);
    let max = 0;
    for (let j = start; j < end; j += 8) {
      const v = Math.abs(data[j]);
      if (v > max) max = v;
    }
    peaks.push(max);
  }
  const top = peaks.reduce((a, b) => Math.max(a, b), 0.0001);
  return peaks.map((p) => p / top);
}

export class Deck {
  buffer: AudioBuffer | null = null;
  bpm: number | null = null;
  peaks: number[] = [];
  cue: number | null = null;
  loop: { start: number; end: number } | null = null;
  playing = false;
  rate = 1;
  onEnded?: () => void;

  readonly low: BiquadFilterNode;
  readonly mid: BiquadFilterNode;
  readonly high: BiquadFilterNode;
  readonly gain: GainNode;

  private source: AudioBufferSourceNode | null = null;
  private startedAt = 0; // audio clock time when the current "anchor" began
  private offset = 0; // position in the song at that anchor
  private ctx: AudioContext;

  constructor(ctx: AudioContext, destination: AudioNode) {
    this.ctx = ctx;

    this.low = ctx.createBiquadFilter();
    this.low.type = "lowshelf";
    this.low.frequency.value = 250;

    this.mid = ctx.createBiquadFilter();
    this.mid.type = "peaking";
    this.mid.frequency.value = 1000;
    this.mid.Q.value = 0.8;

    this.high = ctx.createBiquadFilter();
    this.high.type = "highshelf";
    this.high.frequency.value = 4000;

    this.gain = ctx.createGain();

    this.low.connect(this.mid);
    this.mid.connect(this.high);
    this.high.connect(this.gain);
    this.gain.connect(destination);
  }

  get duration() {
    return this.buffer?.duration ?? 0;
  }

  get position() {
    if (!this.buffer) return 0;
    let t = this.offset;
    if (this.playing) t += (this.ctx.currentTime - this.startedAt) * this.rate;
    if (this.loop && t >= this.loop.end) {
      const len = this.loop.end - this.loop.start;
      t = this.loop.start + ((t - this.loop.start) % len);
    }
    return Math.min(t, this.buffer.duration);
  }

  // Restart the position calculation from "now" (needed when speed or loop changes)
  private reanchor() {
    this.offset = this.position;
    this.startedAt = this.ctx.currentTime;
  }

  async load(file: File) {
    this.stop();
    const data = await file.arrayBuffer();
    const buffer = await this.ctx.decodeAudioData(data);
    this.buffer = buffer;
    this.offset = 0;
    this.cue = null;
    this.loop = null;
    this.peaks = computePeaks(buffer);
    this.bpm = await detectBpm(buffer);
  }

  play(): boolean {
    if (!this.buffer) return false;
    if (this.playing) return true;

    const src = this.ctx.createBufferSource();
    src.buffer = this.buffer;
    src.playbackRate.value = this.rate;
    if (this.loop) {
      src.loop = true;
      src.loopStart = this.loop.start;
      src.loopEnd = this.loop.end;
    }
    src.connect(this.low);
    src.onended = () => {
      if (this.source !== src) return;
      this.source = null;
      this.playing = false;
      this.offset = 0;
      this.onEnded?.();
    };

    if (this.offset >= this.buffer.duration) this.offset = 0;
    src.start(0, this.offset);
    this.startedAt = this.ctx.currentTime;
    this.source = src;
    this.playing = true;
    return true;
  }

  pause() {
    if (!this.playing || !this.source) return;
    this.offset = this.position;
    const src = this.source;
    this.source = null;
    this.playing = false;
    src.stop();
  }

  stop() {
    this.pause();
    this.offset = 0;
  }

  seek(seconds: number) {
    if (!this.buffer) return;
    const wasPlaying = this.playing;
    this.pause();
    this.loop = null;
    this.offset = Math.min(Math.max(seconds, 0), Math.max(this.buffer.duration - 0.05, 0));
    if (wasPlaying) this.play();
  }

  setRate(r: number) {
    if (Math.abs(r - this.rate) < 1e-6) return;
    if (this.playing) this.reanchor();
    this.rate = r;
    if (this.source) this.source.playbackRate.value = r;
  }

  setCuePoint() {
    if (!this.buffer) return;
    this.cue = this.position;
  }

  goCue() {
    if (this.cue !== null) this.seek(this.cue);
  }

  setLoop(beats: number) {
    if (!this.buffer) return;
    const len = (beats * 60) / (this.bpm ?? 120);
    const start = this.position;
    const end = Math.min(start + len, this.buffer.duration);
    if (end - start < 0.05) return;
    if (this.playing) this.reanchor();
    this.loop = { start, end };
    if (this.source) {
      this.source.loop = true;
      this.source.loopStart = start;
      this.source.loopEnd = end;
    }
  }

  clearLoop() {
    if (!this.loop) return;
    if (this.playing) this.reanchor();
    this.loop = null;
    if (this.source) this.source.loop = false;
  }
}

export class DjEngine {
  readonly decks: Record<DeckId, Deck>;
  private ctx: AudioContext;
  private master: GainNode;

  constructor() {
    this.ctx = new AudioContext();
    this.master = this.ctx.createGain();
    this.master.connect(this.ctx.destination);
    this.decks = {
      A: new Deck(this.ctx, this.master),
      B: new Deck(this.ctx, this.master),
    };
  }

  resume() {
    if (this.ctx.state === "suspended") void this.ctx.resume();
  }

  // Applies the mixer knobs/faders/tempo to the real sound
  apply(state: MixerState) {
    const t = this.ctx.currentTime;
    const x = state.crossfader / 100;
    const cross: Record<DeckId, number> = {
      A: Math.min(1, 2 * (1 - x)),
      B: Math.min(1, 2 * x),
    };

    (["A", "B"] as DeckId[]).forEach((id) => {
      const deck = this.decks[id];
      const s = state[id];
      deck.low.gain.setTargetAtTime(s.low, t, 0.02);
      deck.mid.gain.setTargetAtTime(s.mid, t, 0.02);
      deck.high.gain.setTargetAtTime(s.high, t, 0.02);
      deck.gain.gain.setTargetAtTime((s.volume / 100) * cross[id], t, 0.02);
      deck.setRate(1 + s.tempo / 100);
    });
  }
}