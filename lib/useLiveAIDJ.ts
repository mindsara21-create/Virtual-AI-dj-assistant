
"use client";

import {
  useEffect,
  useRef,
  useState,
} from "react";

import type { Dispatch, SetStateAction } from "react";
import type { LiveAudioMetrics } from "@/lib/audio-engine";
import {
  clamp,
  patchDeck,
  type DeckId,
  type MixerState,
} from "@/lib/mixer";
import type { DeckInfo } from "@/lib/useDjEngine";

type Decision = {
  deck: DeckId;
  lowDelta: number;
  midDelta: number;
  highDelta: number;
  volumeDelta: number;
  tempoDelta: number;
  filterDelta: number;
  echoDelta: number;
  reason: string;
};

type LiveAIDJProps = {
  enabled: boolean;
  mixer: MixerState;
  info: Record<DeckId, DeckInfo>;
  liveMetrics: Record<DeckId, LiveAudioMetrics>;
  setMixer: Dispatch<SetStateAction<MixerState>>;
};

function getActiveDeck(mixer: MixerState): DeckId | null {
  if (mixer.A.playing && !mixer.B.playing) return "A";
  if (mixer.B.playing && !mixer.A.playing) return "B";

  if (mixer.A.playing && mixer.B.playing) {
    return mixer.crossfader >= 50 ? "B" : "A";
  }

  return null;
}

function validDecision(value: unknown): value is Decision {
  if (!value || typeof value !== "object") return false;

  const item = value as Record<string, unknown>;

  if (item.deck !== "A" && item.deck !== "B") return false;

  const fields = [
    "lowDelta",
    "midDelta",
    "highDelta",
    "volumeDelta",
    "tempoDelta",
    "filterDelta",
    "echoDelta",
  ];

  return fields.every(
    (field) =>
      typeof item[field] === "number" &&
      Number.isFinite(item[field])
  );
}

type LatestState = {
  mixer: MixerState;
  info: Record<DeckId, DeckInfo>;
  liveMetrics: Record<DeckId, LiveAudioMetrics>;
};

export function useLiveAIDJ({
  enabled,
  mixer,
  info,
  liveMetrics,
  setMixer,
}: LiveAIDJProps) {
  const [busy, setBusy] = useState(false);
  const [lastReason, setLastReason] = useState("");
  const [lastUpdate, setLastUpdate] = useState("");

  const latestRef = useRef<LatestState>({
    mixer,
    info,
    liveMetrics,
  });

  useEffect(() => {
    latestRef.current = {
      mixer,
      info,
      liveMetrics,
    };
  }, [mixer, info, liveMetrics]);

  useEffect(() => {
    if (!enabled) {
      setBusy(false);
      return;
    }

    let disposed = false;
    let inFlight = false;
    let controller: AbortController | null = null;

    async function runControl() {
      if (disposed || inFlight) return;

      const latest = latestRef.current;
      const activeDeck = getActiveDeck(latest.mixer);

      if (!activeDeck) return;

      const activeInfo = latest.info[activeDeck];
      const metrics = latest.liveMetrics[activeDeck];
      const trackTitle = latest.mixer[activeDeck].title;

      if (
        !metrics ||
        activeInfo.duration <= 0 ||
        !latest.mixer[activeDeck].playing
      ) {
        return;
      }

      inFlight = true;
      controller = new AbortController();

      setBusy(true);

      try {
        const response = await fetch("/api/dj-live-control", {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
          },
          signal: controller.signal,
          body: JSON.stringify({
            activeDeck,
            trackTitle,
            mixer: latest.mixer,
            liveMetrics: metrics,
            playbackPosition: activeInfo.position,
            playbackDuration: activeInfo.duration,
          }),
        });

        if (!response.ok) {
          throw new Error(`Live AI request failed: ${response.status}`);
        }

        const data = await response.json();

        if (!data?.ok || !validDecision(data.decision)) {
          throw new Error("Invalid Live AI decision.");
        }

        const decision = data.decision;

        if (
          disposed ||
          decision.deck !== activeDeck
        ) {
          return;
        }

        setMixer((previous) => {
          const current = previous[activeDeck];

          // Do not apply an old decision to a different track.
          if (
            !current.playing ||
            current.title !== trackTitle
          ) {
            return previous;
          }

          return patchDeck(previous, activeDeck, {
            low: clamp(
              current.low + clamp(decision.lowDelta, -2, 2),
              -12,
              12
            ),
            mid: clamp(
              current.mid + clamp(decision.midDelta, -2, 2),
              -12,
              12
            ),
            high: clamp(
              current.high + clamp(decision.highDelta, -2, 2),
              -12,
              12
            ),
            volume: clamp(
              current.volume + clamp(decision.volumeDelta, -5, 5),
              0,
              100
            ),
            tempo: clamp(
              current.tempo + clamp(decision.tempoDelta, -1, 1),
              -16,
              16
            ),
            filter: clamp(
              current.filter + clamp(decision.filterDelta, -15, 15),
              -100,
              100
            ),
            echo: clamp(
              current.echo + clamp(decision.echoDelta, -10, 10),
              0,
              100
            ),
          });
        });

        if (!disposed) {
          setLastReason(decision.reason || "Live mixer adjusted.");
          setLastUpdate(new Date().toLocaleTimeString());
        }
      } catch (error) {
        if (!disposed) {
          console.warn(
            "Live AI DJ:",
            error instanceof Error ? error.message : error
          );
        }
      } finally {
        inFlight = false;
        controller = null;

        if (!disposed) {
          setBusy(false);
        }
      }
    }

    void runControl();

    const interval = window.setInterval(() => {
      void runControl();
    }, 20000);

    return () => {
      disposed = true;
      window.clearInterval(interval);
      controller?.abort();
    };
  }, [enabled, setMixer]);

  return {
    busy,
    lastReason,
    lastUpdate,
  };
}
