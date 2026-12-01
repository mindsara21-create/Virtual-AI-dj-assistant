export type Analysis = { duration: number; bpm: number | null };

// Rough tempo estimate: low-pass the audio, find the beat pulses, then look for the repeat interval
export async function detectBpm(buffer: AudioBuffer): Promise<number | null> {
  try {
    const seconds = Math.min(buffer.duration, 60);
    const sampleRate = 11025;
    const offline = new OfflineAudioContext(1, Math.floor(seconds * sampleRate), sampleRate);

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

    // Energy envelope in 5 ms windows
    const win = Math.floor(sampleRate * 0.005);
    const env: number[] = [];
    for (let i = 0; i + win < data.length; i += win) {
      let sum = 0;
      for (let j = 0; j < win; j++) sum += Math.abs(data[i + j]);
      env.push(sum / win);
    }

    // Onset strength = how much the energy jumps up
    const onset = env.map((v, i) => (i === 0 ? 0 : Math.max(0, v - env[i - 1])));

    const fps = sampleRate / win;
    const minLag = Math.floor((fps * 60) / 180);
    const maxLag = Math.ceil((fps * 60) / 70);

    let best = 0;
    let bestLag = 0;
    for (let lag = minLag; lag <= maxLag; lag++) {
      let sum = 0;
      for (let i = lag; i < onset.length; i++) sum += onset[i] * onset[i - lag];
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

export async function analyzeFile(file: File): Promise<Analysis> {
  const ctx = new AudioContext();
  try {
    const buffer = await ctx.decodeAudioData(await file.arrayBuffer());
    return { duration: buffer.duration, bpm: await detectBpm(buffer) };
  } finally {
    void ctx.close();
  }
}
