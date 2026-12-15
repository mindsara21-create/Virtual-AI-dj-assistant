
import { askBrain } from "@/lib/brain";
import type { LiveAudioMetrics } from "@/lib/audio-engine";
import type { DeckId } from "@/lib/mixer";

export type LiveAIDJInput = {
  activeDeck: DeckId;
  trackTitle: string;
  mixer: unknown;
  liveMetrics: LiveAudioMetrics;
  playbackPosition: number;
  playbackDuration: number;
};

export type LiveAIDJDecision = {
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

const clamp = (value: number, min: number, max: number) =>
  Math.max(min, Math.min(max, value));

function safeNumber(
  value: unknown,
  min: number,
  max: number
): number {
  if (typeof value !== "number" || !Number.isFinite(value)) {
    return 0;
  }

  return clamp(value, min, max);
}

export async function askLiveAIDJ(
  input: LiveAIDJInput
): Promise<LiveAIDJDecision> {
  const deck = input.activeDeck;

  const metrics: LiveAudioMetrics = {
    rms: safeNumber(input.liveMetrics.rms, 0, 4),
    energy: safeNumber(input.liveMetrics.energy, 0, 100),
    bass: safeNumber(input.liveMetrics.bass, 0, 100),
    mid: safeNumber(input.liveMetrics.mid, 0, 100),
    treble: safeNumber(input.liveMetrics.treble, 0, 100),
    transient: safeNumber(input.liveMetrics.transient, 0, 100),
  };

  const prompt = `
You are the LIVE DJ MIXER CONTROLLER for Galaxy Mix AI.

Analyze the current audio metrics and mixer state.

Active deck: ${deck}

Track:
${String(input.trackTitle).slice(0, 120)}

Playback position:
${safeNumber(input.playbackPosition, 0, 86400)} seconds

Track duration:
${safeNumber(input.playbackDuration, 0, 86400)} seconds

Live audio metrics:
${JSON.stringify(metrics)}

Current mixer:
${JSON.stringify(input.mixer)}

Your task is to make subtle, musical adjustments.

You may ONLY adjust:
- EQ low
- EQ mid
- EQ high
- Volume
- Tempo
- Filter
- Echo

Never:
- Start or stop playback.
- Load or select tracks.
- Generate music.
- Change the crossfader.
- Start transitions.
- Change the other deck.

Use small adjustments only.

Maximum adjustment per request:
- EQ: -2 to +2
- Volume: -5 to +5
- Tempo: -1 to +1
- Filter: -15 to +15
- Echo: -10 to +10

If the mix is already balanced, return no actions.

Return ONLY JSON in this format:
{
  "reply": "Short reason",
  "actions": [
    {
      "type": "eq",
      "deck": "${deck}",
      "band": "low",
      "delta": 0
    },
    {
      "type": "volume",
      "deck": "${deck}",
      "delta": 0
    },
    {
      "type": "tempo",
      "deck": "${deck}",
      "delta": 0
    },
    {
      "type": "filter",
      "deck": "${deck}",
      "delta": 0
    },
    {
      "type": "echo",
      "deck": "${deck}",
      "delta": 0
    }
  ]
}

Do not return actions for the other deck.
`;

  const result = await askBrain(
    [{ role: "user", content: prompt }],
    input.mixer,
    []
  );

  const decision: LiveAIDJDecision = {
    deck,
    lowDelta: 0,
    midDelta: 0,
    highDelta: 0,
    volumeDelta: 0,
    tempoDelta: 0,
    filterDelta: 0,
    echoDelta: 0,
    reason: result.reply.slice(0, 160),
  };

  for (const raw of result.actions.slice(0, 20)) {
    if (!raw || typeof raw !== "object") continue;

    const action = raw as Record<string, unknown>;

    if (action.deck !== deck) continue;

    if (action.type === "eq") {
      const delta = safeNumber(action.delta, -2, 2);

      if (action.band === "low") {
        decision.lowDelta = clamp(
          decision.lowDelta + delta,
          -2,
          2
        );
      } else if (action.band === "mid") {
        decision.midDelta = clamp(
          decision.midDelta + delta,
          -2,
          2
        );
      } else if (action.band === "high") {
        decision.highDelta = clamp(
          decision.highDelta + delta,
          -2,
          2
        );
      }
    } else if (action.type === "volume") {
      decision.volumeDelta = clamp(
        decision.volumeDelta + safeNumber(action.delta, -5, 5),
        -5,
        5
      );
    } else if (action.type === "tempo") {
      decision.tempoDelta = clamp(
        decision.tempoDelta + safeNumber(action.delta, -1, 1),
        -1,
        1
      );
    } else if (action.type === "filter") {
      decision.filterDelta = clamp(
        decision.filterDelta + safeNumber(action.delta, -15, 15),
        -15,
        15
      );
    } else if (action.type === "echo") {
      decision.echoDelta = clamp(
        decision.echoDelta + safeNumber(action.delta, -10, 10),
        -10,
        10
      );
    }
  }

  return decision;
}
