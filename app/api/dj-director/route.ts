import { NextResponse } from "next/server";
import { headers } from "next/headers";
import { desc, eq } from "drizzle-orm";
import { auth } from "@/lib/auth";
import { db } from "@/db";
import { tracks } from "@/db/schema";
import { askDJDirector, type DJDirectorTrack } from "@/lib/brain";
import { chooseNextDJTrack, isDJStyle, type DJTrack } from "@/lib/auto-dj";
import type { LiveAudioMetrics } from "@/lib/audio-engine";

function readLiveAudioMetrics(value: unknown): LiveAudioMetrics | null {
  if (!value || typeof value !== "object") return null;

  const source = value as Record<string, unknown>;
  const readNumber = (
    key: keyof LiveAudioMetrics,
    min: number,
    max: number
  ): number | null => {
    const candidate = source[key];
    if (
      typeof candidate !== "number" ||
      !Number.isFinite(candidate) ||
      candidate < min ||
      candidate > max
    ) {
      return null;
    }
    return candidate;
  };

  const rms = readNumber("rms", 0, 4);
  const energy = readNumber("energy", 0, 100);
  const bass = readNumber("bass", 0, 100);
  const mid = readNumber("mid", 0, 100);
  const treble = readNumber("treble", 0, 100);
  const transient = readNumber("transient", 0, 100);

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

  return { rms, energy, bass, mid, treble, transient };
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

    const rawBody: unknown = await req.json();
    const body =
      rawBody && typeof rawBody === "object"
        ? rawBody as Record<string, unknown>
        : {};

    const currentTrackId = String(body.currentTrackId ?? "");
    const style = String(body.style ?? "auto");
    const liveMetrics = readLiveAudioMetrics(body.liveMetrics);
    const playbackPosition =
      typeof body.playbackPosition === "number" &&
      Number.isFinite(body.playbackPosition) &&
      body.playbackPosition >= 0
        ? body.playbackPosition
        : null;
    const playbackDuration =
      typeof body.playbackDuration === "number" &&
      Number.isFinite(body.playbackDuration) &&
      body.playbackDuration >= 0
        ? body.playbackDuration
        : null;

    const usedIds = Array.isArray(body.usedIds)
      ? body.usedIds.filter(
          (id: unknown): id is string => typeof id === "string"
        ).slice(0, 200)
      : [];

    if (!currentTrackId) {
      return NextResponse.json(
        { ok: false, error: "Current track ID is required." },
        { status: 400 }
      );
    }

    const userTracks = await db
      .select({
        id: tracks.id,
        title: tracks.title,
        bpm: tracks.bpm,
        genre: tracks.genre,
        musicalKey: tracks.musicalKey,
        durationSec: tracks.durationSec,
        analysisData: tracks.analysisData,
      })
      .from(tracks)
      .where(eq(tracks.userId, session.user.id))
      .orderBy(desc(tracks.createdAt))
      .limit(200);

    const currentTrack = userTracks.find(
      (track) => track.id === currentTrackId
    );

    if (!currentTrack) {
      return NextResponse.json(
        { ok: false, error: "Current track not found." },
        { status: 404 }
      );
    }

    const usedSet = new Set<string>(usedIds as string[]);
    usedSet.add(currentTrackId);

    const djStyle = isDJStyle(style) ? style : "auto";
    const shortlist: DJTrack[] = [];
    const selectionIds = new Set<string>(usedSet);

    for (let i = 0; i < 8; i++) {
      const next = chooseNextDJTrack(
        userTracks as DJTrack[],
        currentTrack.bpm,
        selectionIds,
        djStyle,
        currentTrack.musicalKey
      );

      if (!next) break;

      shortlist.push(next);
      selectionIds.add(next.id);
    }

    const candidates = shortlist;

    if (candidates.length === 0) {
      return NextResponse.json(
        { ok: false, error: "No unused tracks remain." },
        { status: 404 }
      );
    }

    const decision = await askDJDirector(
      currentTrack as DJDirectorTrack,
      candidates as DJDirectorTrack[],
      style.slice(0, 40),
      liveMetrics,
      playbackPosition,
      playbackDuration
    );

    return NextResponse.json({
      ok: true,
      decision,
    });
  } catch (error) {
    console.error("DJ Director error:", error);

    return NextResponse.json(
      {
        ok: false,
        error: "DJ Director is temporarily unavailable.",
      },
      { status: 500 }
    );
  }
}
