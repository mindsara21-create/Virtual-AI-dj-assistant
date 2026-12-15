
"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type { Dispatch, SetStateAction } from "react";
import {
  chooseNextDJTrack,
  isDJStyle,
  type DJStyle,
  type DJTrack,
} from "@/lib/auto-dj";
import type { DeckId, MixerState } from "@/lib/mixer";
import type { DeckInfo } from "@/lib/useDjEngine";
import type { LiveAudioMetrics } from "@/lib/audio-engine";
import type { TransitionId } from "@/lib/transitions";

type AutoDJProps = {
  info: Record<DeckId, DeckInfo>;
  liveMetrics: Record<DeckId, LiveAudioMetrics>;
  mixer: MixerState;
  loadFile: (id: DeckId, file: File) => Promise<boolean>;
  seekTo: (id: DeckId, seconds: number) => void;
  setMixer: Dispatch<SetStateAction<MixerState>>;
  resumeAudio: () => void;
  startTransition: (
    style: TransitionId,
    to: DeckId,
    seconds: number
  ) => Promise<string>;
};

const otherDeck = (id: DeckId): DeckId =>
  id === "A" ? "B" : "A";

const wait = (ms: number) =>
  new Promise<void>((resolve) => setTimeout(resolve, ms));

export function useAutoDJ({
  info,
  liveMetrics,
  mixer,
  loadFile,
  seekTo,
  setMixer,
  resumeAudio,
  startTransition,
}: AutoDJProps) {
  const [running, setRunning] = useState(false);
  const [currentTrack, setCurrentTrack] = useState("");
  const [trackCount, setTrackCount] = useState(0);
  const [playedCount, setPlayedCount] = useState(0);

  const infoRef = useRef(info);
  const liveMetricsRef = useRef(liveMetrics);
  const mixerRef = useRef(mixer);
  const runningRef = useRef(false);
  const runIdRef = useRef(0);

  useEffect(() => {
    infoRef.current = info;
  }, [info]);

  useEffect(() => {
    liveMetricsRef.current = liveMetrics;
  }, [liveMetrics]);

  useEffect(() => {
    mixerRef.current = mixer;
  }, [mixer]);

  const stop = useCallback(() => {
    runningRef.current = false;
    runIdRef.current += 1;

    setRunning(false);
    setCurrentTrack("");

    setMixer((m) => ({
      ...m,
      A: { ...m.A, playing: false },
      B: { ...m.B, playing: false },
    }));
  }, [setMixer]);

  const start = useCallback(async (
    requestedStyle: unknown = "auto",
    requestedSeconds: unknown = 8
  ) => {
    if (runningRef.current) return;

    const style: DJStyle = isDJStyle(requestedStyle)
      ? requestedStyle
      : "auto";

    const transitionSeconds = Math.max(
      5,
      Math.min(15, Number(requestedSeconds) || 8)
    );

    const runId = ++runIdRef.current;

    runningRef.current = true;
    setRunning(true);
    setPlayedCount(0);

    resumeAudio();

    const isCurrentRun = () =>
      runningRef.current && runIdRef.current === runId;

    try {
      setCurrentTrack("Reading your Library...");

      const response = await fetch("/api/tracks");
      const data = await response.json();

      if (!response.ok || !data.ok || !Array.isArray(data.tracks)) {
        throw new Error("Could not read your Library.");
      }

      const tracks: DJTrack[] = data.tracks
        .filter((t: Record<string, unknown>) =>
          typeof t.id === "string" &&
          typeof t.title === "string"
        )
        .map((t: Record<string, unknown>) => ({
          id: String(t.id),
          title: String(t.title),
          bpm: typeof t.bpm === "number" ? t.bpm : null,
          genre: typeof t.genre === "string" ? t.genre : null,
          musicalKey:
            typeof t.musicalKey === "string"
              ? t.musicalKey
              : null,
          durationSec:
            typeof t.durationSec === "number"
              ? t.durationSec
              : null,
          analysisData: t.analysisData && typeof t.analysisData === "object" ? t.analysisData as DJTrack["analysisData"] : null,
        }));

      if (!isCurrentRun()) return;

      if (tracks.length === 0) {
        throw new Error("Your Library has no playable tracks.");
      }

      const usedIds = new Set<string>();

      const first = chooseNextDJTrack(
        tracks,
        null,
        usedIds,
        style,
        null
      );

      if (!first) {
        throw new Error("Could not choose the first track.");
      }

      const loadTrack = async (deck: DeckId, track: DJTrack) => {
        const fileResponse = await fetch(
          `/api/tracks/file?id=${encodeURIComponent(track.id)}`
        );

        if (!fileResponse.ok) {
          throw new Error(`Could not download "${track.title}".`);
        }

        const blob = await fileResponse.blob();

        const file = new File(
          [blob],
          track.title,
          { type: blob.type || "audio/mpeg" }
        );

        const loaded = await loadFile(deck, file);

        if (!loaded) {
          throw new Error(`Could not load "${track.title}".`);
        }
      };

      await loadTrack("A", first);

      if (!isCurrentRun()) return;

      usedIds.add(first.id);

      setCurrentTrack(first.title);
      setTrackCount(tracks.length);
      setPlayedCount(1);

      setMixer((m) => ({
        ...m,
        crossfader: 0,
        A: { ...m.A, playing: true },
        B: { ...m.B, playing: false },
      }));

      let activeDeck: DeckId = "A";
      let activeTrack = first;
      let nextTrack: DJTrack | null = null;
      let nextTransitionStyle: TransitionId = "crossfade";
      let nextTransitionSeconds = transitionSeconds;
      let nextCuePoint = 0;

      const selectNext = async (): Promise<{ track: DJTrack; transitionStyle: TransitionId; transitionSeconds: number; cuePoint: number } | null> => {
        const fallback = () =>
          chooseNextDJTrack(
            tracks,
            activeTrack.bpm,
            usedIds,
            style,
            activeTrack.musicalKey
          );

        let candidates = tracks.filter(
          (track) => !usedIds.has(track.id)
        );

        // All tracks have been played: start a new cycle.
        if (candidates.length === 0) {
          usedIds.clear();

          // Avoid immediately repeating the current track when alternatives exist.
          if (tracks.length > 1) {
            usedIds.add(activeTrack.id);
          }

          candidates = tracks.filter(
            (track) => !usedIds.has(track.id)
          );
        }

        if (candidates.length === 0) return null;

        try {
          const controller = new AbortController();
          const timeout = setTimeout(() => controller.abort(), 25000);

          try {
            const response = await fetch("/api/dj-director", {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              signal: controller.signal,
              body: JSON.stringify({
                currentTrackId: activeTrack.id,
                usedIds: Array.from(usedIds),
                style,
                liveMetrics: liveMetricsRef.current[activeDeck],
                playbackPosition: infoRef.current[activeDeck].position,
                playbackDuration: infoRef.current[activeDeck].duration,
              }),
            });

            if (!response.ok) {
              throw new Error("DJ Director request failed.");
            }

            const data = await response.json();
            const selected = candidates.find(
              (track) => track.id === data?.decision?.trackId
            );

            if (!selected) {
              throw new Error("Invalid AI track selection.");
            }

            const allowedTransitions: TransitionId[] = [
              "crossfade",
              "bass_swap",
              "filter_sweep",
              "echo_out",
              "fade",
            ];

            const transitionStyle = allowedTransitions.includes(
              data?.decision?.transitionStyle
            )
              ? data.decision.transitionStyle as TransitionId
              : "crossfade";

            const seconds = Number(data?.decision?.transitionSeconds);
            const requestedCuePoint = Number(data?.decision?.cuePoint);
            const validCuePoints = selected.analysisData?.cuePoints ?? [];
            const cuePoint = validCuePoints.find((point) =>
              Number.isFinite(requestedCuePoint) && Math.abs(point - requestedCuePoint) < 0.001
            ) ?? 0;

            return {
              track: selected,
              transitionStyle,
              transitionSeconds: Number.isFinite(seconds)
                ? Math.max(5, Math.min(15, seconds))
                : transitionSeconds,
                          cuePoint,
            };
          } finally {
            clearTimeout(timeout);
          }
        } catch (error) {
          console.warn("AI DJ Director fallback:", error);
          const track = fallback();
          return track ? { track, transitionStyle: "crossfade", transitionSeconds, cuePoint: 0 } : null;
        }
      };

      const firstDecision = await selectNext();
      nextTrack = firstDecision?.track ?? null;
      nextTransitionStyle = firstDecision?.transitionStyle ?? "crossfade";
      nextTransitionSeconds = firstDecision?.transitionSeconds ?? transitionSeconds;
      nextCuePoint = firstDecision?.cuePoint ?? 0;

      if (nextTrack) {
        await loadTrack("B", nextTrack);
        seekTo("B", nextCuePoint);
      }

      while (isCurrentRun()) {
        const activeInfo = infoRef.current[activeDeck];

        if (activeInfo.duration <= 0) {
          await wait(250);
          continue;
        }

        const remaining =
          activeInfo.duration - activeInfo.position;

        if (remaining <= nextTransitionSeconds + 1) {
          break;
        }

        await wait(250);
      }

      while (isCurrentRun() && nextTrack) {
        const incomingDeck = otherDeck(activeDeck);
        const incomingTrack = nextTrack;

        if (!isCurrentRun()) return;

        setCurrentTrack(incomingTrack.title);

        const transitionResult = await startTransition(
          nextTransitionStyle,
          incomingDeck,
          nextTransitionSeconds
        );

        if (!isCurrentRun()) return;

        if (!transitionResult.endsWith(" done.")) {
          throw new Error(transitionResult);
        }

        if (!isCurrentRun()) return;

        activeDeck = incomingDeck;
        activeTrack = incomingTrack;

        usedIds.add(incomingTrack.id);

        setPlayedCount(usedIds.size);

        const nextDecision = await selectNext();
        nextTrack = nextDecision?.track ?? null;
        nextTransitionStyle = nextDecision?.transitionStyle ?? "crossfade";
        nextTransitionSeconds = nextDecision?.transitionSeconds ?? transitionSeconds;
        nextCuePoint = nextDecision?.cuePoint ?? 0;

        if (nextTrack) {
          await loadTrack(otherDeck(activeDeck), nextTrack);
          seekTo(otherDeck(activeDeck), nextCuePoint);
        }

        while (isCurrentRun()) {
          const active = infoRef.current[activeDeck];

          if (active.duration <= 0) {
            await wait(250);
            continue;
          }

          const remaining =
            active.duration - active.position;

          if (remaining <= nextTransitionSeconds + 1) {
            break;
          }

          await wait(250);
        }
      }

      // No unused tracks remain: wait until the last deck stops.
      if (isCurrentRun()) {
        const finalDeck = activeDeck;

        while (isCurrentRun()) {
          const finalInfo = infoRef.current[finalDeck];

          if (
            finalInfo.duration > 0 &&
            !mixerRef.current[finalDeck].playing
          ) {
            break;
          }

          await wait(300);
        }

        if (isCurrentRun()) {
          runningRef.current = false;
          setRunning(false);
          setCurrentTrack("");
        }
      }
    } catch (error) {
      if (isCurrentRun()) {
        runningRef.current = false;
        setRunning(false);
        setCurrentTrack("");

        setMixer((m) => ({
          ...m,
          A: { ...m.A, playing: false },
          B: { ...m.B, playing: false },
        }));

        console.error("Auto DJ error:", error);
      }
    }
  }, [
    loadFile,
    resumeAudio,
    setMixer,
    startTransition,
  ]);

  return {
    running,
    currentTrack,
    trackCount,
    playedCount,
    start,
    stop,
  };
}




