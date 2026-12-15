"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type { Dispatch, SetStateAction } from "react";
import { DjEngine, type LiveAudioMetrics } from "@/lib/audio-engine";
import { patchDeck, type DeckId, type MixerState } from "@/lib/mixer";

export type DeckInfo = {
  position: number;
  duration: number;
  bpm: number | null;
  cue: number | null;
  looping: boolean;
};

const IDS: DeckId[] = ["A", "B"];
const emptyInfo: DeckInfo = { position: 0, duration: 0, bpm: null, cue: null, looping: false };

const emptyMetrics: LiveAudioMetrics = {
  rms: 0,
  energy: 0,
  bass: 0,
  mid: 0,
  treble: 0,
  transient: 0,
};

function snapshot(engine: DjEngine, id: DeckId): DeckInfo {
  const d = engine.decks[id];
  return {
    position: d.position,
    duration: d.duration,
    bpm: d.bpm,
    cue: d.cue,
    looping: d.loop !== null,
  };
}

export function useDjEngine(state: MixerState, setState: Dispatch<SetStateAction<MixerState>>) {
  const engineRef = useRef<DjEngine | null>(null);
  const [info, setInfo] = useState<Record<DeckId, DeckInfo>>({ A: emptyInfo, B: emptyInfo });
  const [peaks, setPeaks] = useState<Record<DeckId, number[]>>({ A: [], B: [] });
  const [liveMetrics, setLiveMetrics] = useState<Record<DeckId, LiveAudioMetrics>>({
    A: { ...emptyMetrics },
    B: { ...emptyMetrics },
  });

  // The AudioContext is created on the first user action (browser rules)
  const getEngine = useCallback(() => {
    if (!engineRef.current) {
      const engine = new DjEngine();
      IDS.forEach((id) => {
        engine.decks[id].onEnded = () => setState((prev) => patchDeck(prev, id, { playing: false }));
      });
      engineRef.current = engine;
    }
    engineRef.current.resume();
    return engineRef.current;
  }, [setState]);

  // Whenever the mixer state changes, apply it to the sound
  useEffect(() => {
    const anyPlaying = state.A.playing || state.B.playing;
    const engine = engineRef.current ?? (anyPlaying ? getEngine() : null);
    if (!engine) return;

    engine.apply(state);
    IDS.forEach((id) => {
      const deck = engine.decks[id];
      if (state[id].playing) {
        if (!deck.play()) {
          // No track loaded, so it cannot play
          setState((prev) => patchDeck(prev, id, { playing: false }));
        }
      } else {
        deck.pause();
      }
    });
  }, [state, setState, getEngine]);

  // Keeps the waveform playhead, time and BPM up to date
  useEffect(() => {
    const timer = setInterval(() => {
      const engine = engineRef.current;
      if (!engine) return;
      setInfo({ A: snapshot(engine, "A"), B: snapshot(engine, "B") });
      setLiveMetrics({
        A: engine.decks.A.getLiveMetrics(),
        B: engine.decks.B.getLiveMetrics(),
      });
    }, 200);
    return () => clearInterval(timer);
  }, []);

  const loadFile = useCallback(
    async (id: DeckId, file: File) => {
      const engine = getEngine();
      try {
        await engine.decks[id].load(file);
        setState((prev) => patchDeck(prev, id, { title: file.name, playing: false }));
        setPeaks((prev) => ({ ...prev, [id]: engine.decks[id].peaks }));
        setInfo((prev) => ({ ...prev, [id]: snapshot(engine, id) }));
        setLiveMetrics((prev) => ({
          ...prev,
          [id]: engine.decks[id].getLiveMetrics(),
        }));
        return true;
      } catch {
        alert("Could not read this file. Please try an mp3, wav or ogg file.");
        return false;
      }
    },
    [getEngine, setState]
  );

  const seekBy = useCallback((id: DeckId, delta: number) => {
    const deck = engineRef.current?.decks[id];
    if (deck) deck.seek(deck.position + delta);
  }, []);

  const seekTo = useCallback((id: DeckId, seconds: number) => {
    engineRef.current?.decks[id].seek(seconds);
  }, []);

  const restart = useCallback((id: DeckId) => {
    engineRef.current?.decks[id].seek(0);
  }, []);

  const setCue = useCallback((id: DeckId) => {
    engineRef.current?.decks[id].setCuePoint();
  }, []);

  const goCue = useCallback((id: DeckId) => {
    engineRef.current?.decks[id].goCue();
  }, []);

  const setLoop = useCallback((id: DeckId, beats: number) => {
    engineRef.current?.decks[id].setLoop(beats);
  }, []);

  const clearLoop = useCallback((id: DeckId) => {
    engineRef.current?.decks[id].clearLoop();
  }, []);

  const backspin = useCallback((id: DeckId) => {
    engineRef.current?.decks[id].backspin();
  }, []);

  const brake = useCallback((id: DeckId, seconds: number) => {
    engineRef.current?.decks[id].startBrake(seconds);
  }, []);

  // Match this deck's BPM to the other deck. Returns a message to show the user.
  const sync = useCallback(
    (to: DeckId): string => {
      const engine = engineRef.current;
      if (!engine) return "Load a track on both decks first.";

      const from: DeckId = to === "A" ? "B" : "A";
      const target = engine.decks[to];
      const ref = engine.decks[from];
      if (!target.bpm || !ref.bpm) {
        return "Both decks need a loaded track with a detected BPM.";
      }

      // The detector sometimes finds half or double the real BPM, so try those too
      const refBpm = ref.bpm * ref.rate;
      const options = [refBpm / 2, refBpm, refBpm * 2].map((b) => (b / target.bpm! - 1) * 100);
      const tempo = options.reduce((best, t) => (Math.abs(t) < Math.abs(best) ? t : best));

      if (Math.abs(tempo) > 16) {
        return `Cannot sync: it would need ${tempo.toFixed(1)}% (the limit is 16%).`;
      }

      // Apply the matched tempo immediately to the audio engine.
    engine.decks[to].setRate(1 + tempo / 100);
    setState((prev) => patchDeck(prev, to, { tempo }));
      return `Deck ${to} synced (${(target.bpm * (1 + tempo / 100)).toFixed(1)} BPM).`;
    },
    [setState]
  );

  return {
    info,
    peaks,
    liveMetrics,
    resumeAudio: () => { getEngine(); },
    loadFile,
    seekBy,
    seekTo,
    restart,
    setCue,
    goCue,
    setLoop,
    clearLoop,
    backspin,
    brake,
    sync,
  };
}

