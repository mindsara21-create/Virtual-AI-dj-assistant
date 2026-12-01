import { NextResponse } from "next/server";
import { headers } from "next/headers";
import { and, eq } from "drizzle-orm";
import { auth } from "@/lib/auth";
import { db } from "@/db";
import { playlists, playlistTracks, tracks } from "@/db/schema";

async function getUserId() {
  const session = await auth.api.getSession({ headers: await headers() });
  return session?.user.id ?? null;
}

const unauthorized = () =>
  NextResponse.json({ ok: false, error: "Unauthorized" }, { status: 401 });

async function ownsPlaylist(userId: string, playlistId: string) {
  const [pl] = await db
    .select({ id: playlists.id })
    .from(playlists)
    .where(and(eq(playlists.id, playlistId), eq(playlists.userId, userId)));
  return !!pl;
}

// Add a track to a playlist (at the end)
export async function POST(req: Request) {
  const userId = await getUserId();
  if (!userId) return unauthorized();

  const body = await req.json().catch(() => ({}));
  const playlistId = String(body.playlistId ?? "");
  const trackId = String(body.trackId ?? "");
  if (!playlistId || !trackId) {
    return NextResponse.json({ ok: false, error: "Missing ids" }, { status: 400 });
  }
  if (!(await ownsPlaylist(userId, playlistId))) {
    return NextResponse.json({ ok: false, error: "Playlist not found" }, { status: 404 });
  }

  const [track] = await db
    .select({ id: tracks.id })
    .from(tracks)
    .where(and(eq(tracks.id, trackId), eq(tracks.userId, userId)));
  if (!track) return NextResponse.json({ ok: false, error: "Track not found" }, { status: 404 });

  const existing = await db
    .select({ trackId: playlistTracks.trackId, position: playlistTracks.position })
    .from(playlistTracks)
    .where(eq(playlistTracks.playlistId, playlistId));

  if (existing.some((r) => r.trackId === trackId)) {
    return NextResponse.json({ ok: true, already: true });
  }

  const position = existing.length === 0 ? 0 : Math.max(...existing.map((r) => r.position)) + 1;
  await db.insert(playlistTracks).values({ playlistId, trackId, position });

  return NextResponse.json({ ok: true });
}

// Save a new order, e.g. after Smart Sort
export async function PUT(req: Request) {
  const userId = await getUserId();
  if (!userId) return unauthorized();

  const body = await req.json().catch(() => ({}));
  const playlistId = String(body.playlistId ?? "");
  const order: unknown = body.order;
  if (!playlistId || !Array.isArray(order) || order.some((x) => typeof x !== "string")) {
    return NextResponse.json({ ok: false, error: "Bad request" }, { status: 400 });
  }
  if (!(await ownsPlaylist(userId, playlistId))) {
    return NextResponse.json({ ok: false, error: "Playlist not found" }, { status: 404 });
  }

  for (let i = 0; i < order.length; i++) {
    await db
      .update(playlistTracks)
      .set({ position: i })
      .where(and(eq(playlistTracks.playlistId, playlistId), eq(playlistTracks.trackId, order[i] as string)));
  }

  return NextResponse.json({ ok: true });
}

// Remove a track from a playlist (the track itself stays in the Library)
export async function DELETE(req: Request) {
  const userId = await getUserId();
  if (!userId) return unauthorized();

  const params = new URL(req.url).searchParams;
  const playlistId = params.get("playlistId");
  const trackId = params.get("trackId");
  if (!playlistId || !trackId) {
    return NextResponse.json({ ok: false, error: "Missing ids" }, { status: 400 });
  }
  if (!(await ownsPlaylist(userId, playlistId))) {
    return NextResponse.json({ ok: false, error: "Playlist not found" }, { status: 404 });
  }

  await db
    .delete(playlistTracks)
    .where(and(eq(playlistTracks.playlistId, playlistId), eq(playlistTracks.trackId, trackId)));

  return NextResponse.json({ ok: true });
}
