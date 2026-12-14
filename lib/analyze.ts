
export type MusicSectionType =
  | "intro_candidate"
  | "build_candidate"
  | "drop_candidate"
  | "breakdown_candidate"
  | "outro_candidate"
  | "transition_candidate";

export type MusicEnergyPoint = {
  time: number;
  energy: number;
};

export type MusicSection = {
  type: MusicSectionType;
  start: number;
  end: number;
  confidence: number;
  reason: string;
};

export type TrackAnalysisData = {
  version: 1;
  sampleIntervalSec: number;
  averageEnergy: number;
  energyPoints: MusicEnergyPoint[];
  sections: MusicSection[];
  cuePoints: number[];
};

export type Analysis = {
  duration: number;
  bpm: number | null;
  key: string | null;
  analysisData: TrackAnalysisData;
};

const NOTES = [
  "C", "C#", "D", "D#", "E", "F",
  "F#", "G", "G#", "A", "A#", "B",
];

const MAJOR_PROFILE = [
  6.35, 2.23, 3.48, 2.33, 4.38, 4.09,
  2.52, 5.19, 2.39, 3.66, 2.29, 2.88,
];

const MINOR_PROFILE = [
  6.33, 2.68, 3.52, 5.38, 2.60, 3.53,
  2.54, 4.75, 3.98, 2.69, 3.34, 3.17,
];

const ANALYSIS_INTERVAL = 2;

function detectKey(buffer: AudioBuffer): string | null {
  try {
    const sampleRate = buffer.sampleRate;
    const duration = Math.min(buffer.duration, 90);
    const sampleCount = Math.floor(duration * sampleRate);

    if (sampleCount < sampleRate * 5) return null;

    const chroma = new Array(12).fill(0);

    const fftSize = 8192;
    const hopSize = 4096;
    const channelCount = buffer.numberOfChannels;

    const channels = Array.from(
      { length: channelCount },
      (_, index) => buffer.getChannelData(index)
    );

    for (
      let start = 0;
      start + fftSize < sampleCount;
      start += hopSize
    ) {
      const spectrum = new Float32Array(fftSize);

      for (let i = 0; i < fftSize; i++) {
        let sample = 0;

        for (let channel = 0; channel < channelCount; channel++) {
          sample += channels[channel][start + i];
        }

        sample /= channelCount;

        const window =
          0.5 - 0.5 * Math.cos(
            (2 * Math.PI * i) / (fftSize - 1)
          );

        spectrum[i] = sample * window;
      }

      for (let midi = 36; midi <= 84; midi++) {
        const frequency =
          440 * Math.pow(2, (midi - 69) / 12);

        const bin = Math.round(
          (frequency * fftSize) / sampleRate
        );

        if (bin < 1 || bin >= fftSize / 2) continue;

        let real = 0;
        let imaginary = 0;

        for (let i = 0; i < fftSize; i++) {
          const angle =
            (2 * Math.PI * bin * i) / fftSize;

          real += spectrum[i] * Math.cos(angle);
          imaginary -= spectrum[i] * Math.sin(angle);
        }

        const energy =
          real * real + imaginary * imaginary;

        chroma[midi % 12] += Math.sqrt(energy);
      }
    }

    const total = chroma.reduce(
      (sum, value) => sum + value,
      0
    );

    if (total <= 0) return null;

    const normalized = chroma.map(
      (value) => value / total
    );

    let bestScore = -Infinity;
    let bestKey: string | null = null;

    for (let root = 0; root < 12; root++) {
      for (const mode of ["major", "minor"] as const) {
        const profile =
          mode === "major"
            ? MAJOR_PROFILE
            : MINOR_PROFILE;

        let score = 0;

        for (let note = 0; note < 12; note++) {
          score +=
            normalized[(note + root) % 12] *
            profile[note];
        }

        if (score > bestScore) {
          bestScore = score;
          bestKey = `${NOTES[root]} ${mode}`;
        }
      }
    }

    return bestKey;
  } catch {
    return null;
  }
}

// Rough tempo estimate using audio energy changes.
export async function detectBpm(
  buffer: AudioBuffer
): Promise<number | null> {
  try {
    const seconds = Math.min(buffer.duration, 60);
    const sampleRate = 11025;

    const offline = new OfflineAudioContext(
      1,
      Math.floor(seconds * sampleRate),
      sampleRate
    );

    const source = offline.createBufferSource();
    source.buffer = buffer;

    const filter = offline.createBiquadFilter();
    filter.type = "lowpass";
    filter.frequency.value = 150;

    source.connect(filter);
    filter.connect(offline.destination);
    source.start(0);

    const rendered = await offline.startRendering();
    const data = rendered.getChannelData(0);

    const win = Math.floor(sampleRate * 0.005);
    const env: number[] = [];

    for (let i = 0; i + win < data.length; i += win) {
      let sum = 0;

      for (let j = 0; j < win; j++) {
        sum += Math.abs(data[i + j]);
      }

      env.push(sum / win);
    }

    const onset = env.map((value, index) =>
      index === 0
        ? 0
        : Math.max(0, value - env[index - 1])
    );

    const fps = sampleRate / win;
    const minLag = Math.floor((fps * 60) / 180);
    const maxLag = Math.ceil((fps * 60) / 70);

    let best = 0;
    let bestLag = 0;

    for (let lag = minLag; lag <= maxLag; lag++) {
      let sum = 0;

      for (let i = lag; i < onset.length; i++) {
        sum += onset[i] * onset[i - lag];
      }

      if (sum > best) {
        best = sum;
        bestLag = lag;
      }
    }

    if (!bestLag) return null;

    let bpm = (60 * fps) / bestLag;

    while (bpm < 80) bpm *= 2;
    while (bpm > 180) bpm /= 2;

    return Math.round(bpm * 10) / 10;
  } catch {
    return null;
  }
}

// Calculate approximate energy for each audio interval.
function analyzeEnergy(
  buffer: AudioBuffer
): MusicEnergyPoint[] {
  const points: MusicEnergyPoint[] = [];

  const channels = Array.from(
    { length: buffer.numberOfChannels },
    (_, index) => buffer.getChannelData(index)
  );

  const sampleRate = buffer.sampleRate;
  const intervalSamples = Math.max(
    1,
    Math.floor(sampleRate * ANALYSIS_INTERVAL)
  );

  for (
    let start = 0;
    start < buffer.length;
    start += intervalSamples
  ) {
    const end = Math.min(
      start + intervalSamples,
      buffer.length
    );

    let sumSquares = 0;
    let count = 0;

    for (let channel = 0; channel < channels.length; channel++) {
      const data = channels[channel];

      for (let i = start; i < end; i++) {
        const sample = data[i];
        sumSquares += sample * sample;
        count++;
      }
    }

    const rms = count > 0
      ? Math.sqrt(sumSquares / count)
      : 0;

    // Convert RMS into a normalized display-friendly value.
    const energy = Math.max(
      0,
      Math.min(100, Math.round(rms * 180))
    );

    points.push({
      time: Math.round((start / sampleRate) * 10) / 10,
      energy,
    });
  }

  return points;
}

function buildSections(
  points: MusicEnergyPoint[],
  duration: number
): MusicSection[] {
  if (points.length < 4 || duration < 8) {
    return [];
  }

  const energies = points.map((point) => point.energy);

  const average =
    energies.reduce((sum, value) => sum + value, 0) /
    energies.length;

  const sections: MusicSection[] = [];

  const addSection = (
    type: MusicSectionType,
    start: number,
    end: number,
    confidence: number,
    reason: string
  ) => {
    if (end - start < 2) return;

    sections.push({
      type,
      start: Math.round(start * 10) / 10,
      end: Math.round(end * 10) / 10,
      confidence: Math.max(
        0,
        Math.min(1, Math.round(confidence * 100) / 100)
      ),
      reason,
    });
  };

  const firstPoint = points[0];
  const lastPoint = points[points.length - 1];

  // Intro candidate: beginning of the track.
  if (firstPoint.energy < average * 1.15) {
    addSection(
      "intro_candidate",
      0,
      Math.min(16, duration * 0.15),
      0.35,
      "Opening section with relatively low or moderate energy."
    );
  }

  // Outro candidate: ending of the track.
  if (lastPoint.energy < average * 1.15) {
    addSection(
      "outro_candidate",
      Math.max(0, duration - 16),
      duration,
      0.35,
      "Ending section with relatively low or moderate energy."
    );
  }

  // Detect energy changes across neighboring intervals.
  for (let i = 2; i < points.length - 1; i++) {
    const previous = points[i - 2].energy;
    const current = points[i].energy;
    const next = points[i + 1].energy;

    const time = points[i].time;

    // Rising energy can indicate a build-up candidate.
    if (
      current > previous * 1.3 &&
      next >= current * 0.9 &&
      current > average * 0.65
    ) {
      addSection(
        "build_candidate",
        Math.max(0, time - 4),
        Math.min(duration, time + 2),
        0.45,
        "Energy is increasing across nearby audio intervals."
      );
    }

    // A strong local energy peak can indicate a drop candidate.
    if (
      current >= average * 1.35 &&
      current >= previous &&
      current >= next
    ) {
      addSection(
        "drop_candidate",
        Math.max(0, time - 2),
        Math.min(duration, time + 4),
        0.5,
        "A local energy peak was detected."
      );
    }

    // Lower energy can indicate a breakdown candidate.
    if (
      current < average * 0.55 &&
      previous >= average * 0.7 &&
      next < average * 0.75
    ) {
      addSection(
        "breakdown_candidate",
        Math.max(0, time - 2),
        Math.min(duration, time + 4),
        0.4,
        "Energy is noticeably lower than the track average."
      );
    }
  }

  // Keep candidate list manageable and ordered.
  return sections
    .sort((a, b) => a.start - b.start)
    .filter((section, index, all) => {
      if (index === 0) return true;

      const previous = all[index - 1];

      return !(
        section.type === previous.type &&
        section.start - previous.start < 4
      );
    })
    .slice(0, 100);
}

function buildCuePoints(
  points: MusicEnergyPoint[],
  duration: number
): number[] {
  if (points.length < 3) return [0];

  const cues = new Set<number>();

  cues.add(0);

  for (let i = 1; i < points.length - 1; i++) {
    const previous = points[i - 1].energy;
    const current = points[i].energy;
    const next = points[i + 1].energy;

    const time = points[i].time;

    // Candidate transition locations near energy changes.
    if (
      Math.abs(current - previous) >= 15 ||
      Math.abs(next - current) >= 15
    ) {
      if (time > 4 && time < duration - 4) {
        cues.add(Math.round(time * 10) / 10);
      }
    }
  }

  if (duration > 8) {
    cues.add(Math.round((duration - 4) * 10) / 10);
  }

  return Array.from(cues)
    .sort((a, b) => a - b)
    .slice(0, 60);
}

function createAnalysisData(
  buffer: AudioBuffer
): TrackAnalysisData {
  const energyPoints = analyzeEnergy(buffer);

  const averageEnergy =
    energyPoints.length > 0
      ? Math.round(
          energyPoints.reduce(
            (sum, point) => sum + point.energy,
            0
          ) / energyPoints.length
        )
      : 0;

  return {
    version: 1,
    sampleIntervalSec: ANALYSIS_INTERVAL,
    averageEnergy,
    energyPoints,
    sections: buildSections(
      energyPoints,
      buffer.duration
    ),
    cuePoints: buildCuePoints(
      energyPoints,
      buffer.duration
    ),
  };
}

export async function analyzeFile(
  file: File
): Promise<Analysis> {
  const ctx = new AudioContext();

  try {
    const buffer = await ctx.decodeAudioData(
      await file.arrayBuffer()
    );

    const [bpm] = await Promise.all([
      detectBpm(buffer),
    ]);

    return {
      duration: buffer.duration,
      bpm,
      key: detectKey(buffer),
      analysisData: createAnalysisData(buffer),
    };
  } finally {
    void ctx.close();
  }
}
