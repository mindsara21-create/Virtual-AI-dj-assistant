import type { DeckId, MixerState } from "@/lib/mixer";
import { detectBpm } from "@/lib/analyze";

const PEAK_COUNT = 700;

export type LiveAudioMetrics = {
  rms: number;
  energy: number;
  bass: number;
  mid: number;
  treble: number;
  transient: number;
};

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
  readonly filter: BiquadFilterNode;
  readonly gain: GainNode;
  readonly analyser: AnalyserNode;

  private frequencyData: Uint8Array<ArrayBuffer>;
  private timeDomainData: Float32Array<ArrayBuffer>;
  private previousRms = 0;
  readonly echoSend: GainNode;
  readonly delay: DelayNode;
  readonly feedback: GainNode;

  private source: AudioBufferSourceNode | null = null;
  private startedAt = 0; // audio clock time when the current "anchor" began
  private offset = 0; // position in the song at that anchor
  private brake: { startPos: number; startTime: number; r0: number; dur: number } | null = null;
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

    this.filter = ctx.createBiquadFilter();
    this.filter.type = "lowpass";
    this.filter.frequency.value = 20000;

    this.gain = ctx.createGain();

    this.analyser = ctx.createAnalyser();
    this.analyser.fftSize = 2048;
    this.analyser.smoothingTimeConstant = 0.65;
    this.analyser.minDecibels = -90;
    this.analyser.maxDecibels = -10;

    this.frequencyData = new Uint8Array(this.analyser.frequencyBinCount);
    this.timeDomainData = new Float32Array(this.analyser.fftSize);

    // Echo: a delay with feedback. Its output goes straight to the master, so
    // the echo keeps ringing even after the deck itself is faded out.
    this.echoSend = ctx.createGain();
    this.echoSend.gain.value = 0;
    this.delay = ctx.createDelay(2);
    this.delay.delayTime.value = 0.35;
    this.feedback = ctx.createGain();
    this.feedback.gain.value = 0.45;

    this.low.connect(this.mid);
    this.mid.connect(this.high);
    this.high.connect(this.filter);
    this.filter.connect(this.gain);
    this.gain.connect(destination);
    this.gain.connect(this.analyser);

    this.filter.connect(this.echoSend);
    this.echoSend.connect(this.delay);
    this.delay.connect(this.feedback);
    this.feedback.connect(this.delay);
    this.delay.connect(destination);
  }

  getLiveMetrics(): LiveAudioMetrics {
    if (!this.buffer || !this.playing) {
      this.previousRms = 0;
      return {
        rms: 0,
        energy: 0,
        bass: 0,
        mid: 0,
        treble: 0,
        transient: 0,
      };
    }

    this.analyser.getFloatTimeDomainData(this.timeDomainData);
    this.analyser.getByteFrequencyData(this.frequencyData);

    let squareSum = 0;

    for (const sample of this.timeDomainData) {
      squareSum += sample * sample;
    }

    const rms = Math.sqrt(squareSum / this.timeDomainData.length);
    const transient = Math.min(
      100,
      Math.max(0, rms - this.previousRms) * 500
    );

    this.previousRms = rms;

    const binHz = this.ctx.sampleRate / this.analyser.fftSize;

    let bassSum = 0;
    let midSum = 0;
    let trebleSum = 0;
    let bassCount = 0;
    let midCount = 0;
    let trebleCount = 0;

    for (let i = 0; i < this.frequencyData.length; i++) {
      const frequency = i * binHz;
      const value = this.frequencyData[i];

      if (frequency >= 30 && frequency < 250) {
        bassSum += value;
        bassCount++;
      } else if (frequency >= 250 && frequency < 4000) {
        midSum += value;
        midCount++;
      } else if (frequency >= 4000 && frequency <= 16000) {
        trebleSum += value;
        trebleCount++;
      }
    }

    const average = (sum: number, count: number) =>
      count > 0 ? (sum / count / 255) * 100 : 0;

    return {
      rms,
      energy: Math.min(100, rms * 200),
      bass: average(bassSum, bassCount),
      mid: average(midSum, midCount),
      treble: average(trebleSum, trebleCount),
      transient,
    };
  }

  get duration() {
    return this.buffer?.duration ?? 0;
  }

  get position() {
    if (!this.buffer) return 0;

    if (this.brake && this.playing) {
      const e = Math.min(this.ctx.currentTime - this.brake.startTime, this.brake.dur);
      const t = this.brake.startPos + this.brake.r0 * (e - (0.49 * e * e) / this.brake.dur);
      return Math.min(t, this.buffer.duration);
    }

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

    this.brake = null;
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
    this.brake = null;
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
    if (this.brake) return;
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

  // Turntable "brake": the song slows down smoothly. Pausing the deck afterwards stops it.
  startBrake(dur: number) {
    if (!this.playing || !this.source || this.brake) return;
    this.clearLoop();
    const startPos = this.position;
    const t0 = this.ctx.currentTime;
    const r0 = this.rate;
    const p = this.source.playbackRate;
    p.cancelScheduledValues(t0);
    p.setValueAtTime(r0, t0);
    p.linearRampToValueAtTime(r0 * 0.02, t0 + dur);
    this.brake = { startPos, startTime: t0, r0, dur };
  }

  // Backspin: the last moment of the song plays backwards and slows to a stop.
  // The deck is paused (the caller must also set its "playing" state to false).
  backspin(dur = 1.4) {
    if (!this.buffer || !this.playing) return;
    const pos = this.position;
    const seg = Math.min(1.2, pos);
    this.pause();
    if (seg < 0.2) return;

    const sr = this.buffer.sampleRate;
    const n = Math.floor(seg * sr);
    const startIdx = Math.floor((pos - seg) * sr);
    const rev = this.ctx.createBuffer(this.buffer.numberOfChannels, n, sr);
    for (let c = 0; c < rev.numberOfChannels; c++) {
      const from = this.buffer.getChannelData(c);
      const to = rev.getChannelData(c);
      for (let i = 0; i < n; i++) to[i] = from[startIdx + n - 1 - i];
    }

    const s = this.ctx.createBufferSource();
    s.buffer = rev;
    s.connect(this.low);
    const t = this.ctx.currentTime;
    s.playbackRate.setValueAtTime(2.2, t);
    s.playbackRate.exponentialRampToValueAtTime(0.05, t + dur);
    s.start(t);
    s.stop(t + dur + 0.1);

    // The song resumes from a little earlier, like a real backspin
    this.offset = Math.max(0, pos - 0.8);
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

  // Applies the mixer knobs/faders/tempo/FX to the real sound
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

      // Filter: negative = low-pass (muffled), positive = high-pass (thin)
      if (s.filter === 0) {
        deck.filter.type = "lowpass";
        deck.filter.frequency.setTargetAtTime(20000, t, 0.02);
      } else if (s.filter < 0) {
        deck.filter.type = "lowpass";
        deck.filter.frequency.setTargetAtTime(20000 * Math.pow(200 / 20000, -s.filter / 100), t, 0.02);
      } else {
        deck.filter.type = "highpass";
        deck.filter.frequency.setTargetAtTime(20 * Math.pow(8000 / 20, s.filter / 100), t, 0.02);
      }

      // Echo: repeats a dotted-eighth note apart, in time with the song
      deck.echoSend.gain.setTargetAtTime((s.echo / 100) * 0.9, t, 0.03);
      if (deck.bpm) {
        const beat = 60 / (deck.bpm * (1 + s.tempo / 100));
        deck.delay.delayTime.setTargetAtTime(Math.min(1.9, beat * 0.75), t, 0.05);
      }
    });
  }
}

