
import { NextResponse } from "next/server";
import { headers } from "next/headers";
import { auth } from "@/lib/auth";
import { askLiveAIDJ } from "@/lib/live-ai";
import type { LiveAudioMetrics } from "@/lib/audio-engine";
import type { DeckId } from "@/lib/mixer";

function isRecord(value: unknown): value is Record<string, unknown> {
  return (
    typeof value === "object" &&
    value !== null &&
    !Array.isArray(value)
  );
}

function readNumber(
  value: unknown,
  min: number,
  max: number
): number | null {
  if (
    typeof value !== "number" ||
    !Number.isFinite(value) ||
    value < min ||
    value > max
  ) {
    return null;
  }

  return value;
}

function readMetrics(value: unknown): LiveAudioMetrics | null {
  if (!isRecord(value)) return null;

  const rms = readNumber(value.rms, 0, 4);
  const energy = readNumber(value.energy, 0, 100);
  const bass = readNumber(value.bass, 0, 100);
  const mid = readNumber(value.mid, 0, 100);
  const treble = readNumber(value.treble, 0, 100);
  const transient = readNumber(value.transient, 0, 100);

  if (
    rms === null ||
    energy === null ||
    bass === null ||
    mid === null ||
    treble === null ||
    transient === null
  ) {
    return null;
  }

  return {
    rms,
    energy,
    bass,
    mid,
    treble,
    transient,
  };
}

export async function POST(req: Request) {
  try {
    const session = await auth.api.getSession({
      headers: await headers(),
    });

    if (!session) {
      return NextResponse.json(
        { ok: false, error: "Unauthorized" },
        { status: 401 }
      );
    }

    const raw: unknown = await req.json();

    if (!isRecord(raw)) {
      return NextResponse.json(
        { ok: false, error: "Invalid request." },
        { status: 400 }
      );
    }

    const activeDeck: DeckId | null =
      raw.activeDeck === "A" || raw.activeDeck === "B"
        ? raw.activeDeck
        : null;

    const liveMetrics = readMetrics(raw.liveMetrics);

    const playbackPosition = readNumber(
      raw.playbackPosition,
      0,
      86400
    );

    const playbackDuration = readNumber(
      raw.playbackDuration,
      0,
      86400
    );

    if (
      !activeDeck ||
      !liveMetrics ||
      playbackPosition === null ||
      playbackDuration === null
    ) {
      return NextResponse.json(
        { ok: false, error: "Invalid DJ data." },
        { status: 400 }
      );
    }

    const trackTitle =
      typeof raw.trackTitle === "string"
        ? raw.trackTitle.slice(0, 120)
        : "";

    const decision = await askLiveAIDJ({
      activeDeck,
      trackTitle,
      mixer: raw.mixer,
      liveMetrics,
      playbackPosition,
      playbackDuration,
    });

    return NextResponse.json({
      ok: true,
      decision,
    });
  } catch (error) {
    console.error("Live AI DJ error:", error);

    return NextResponse.json(
      {
        ok: false,
        error: "Live AI DJ is temporarily unavailable.",
      },
      { status: 500 }
    );
  }
}
