import { NextResponse } from "next/server";
import { headers } from "next/headers";
import { desc, eq, notInArray } from "drizzle-orm";
import { auth } from "@/lib/auth";
import { db } from "@/db";
import { tracks } from "@/db/schema";
import { askDJDirector } from "@/lib/brain";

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

    const body = await req.json();
    const currentTrackId = String(body.currentTrackId ?? "");
    const style = String(body.style ?? "auto");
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

    const usedSet = new Set(usedIds);
    usedSet.add(currentTrackId);

    const candidates = userTracks.filter(
      (track) => !usedSet.has(track.id)
    );

    if (candidates.length === 0) {
      return NextResponse.json(
        { ok: false, error: "No unused tracks remain." },
        { status: 404 }
      );
    }

    const decision = await askDJDirector(
      currentTrack,
      candidates,
      style.slice(0, 40)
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
