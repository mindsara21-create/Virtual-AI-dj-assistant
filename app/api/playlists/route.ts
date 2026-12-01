import { NextResponse } from "next/server";
import { headers } from "next/headers";
import { and, asc, desc, eq } from "drizzle-orm";
import { auth } from "@/lib/auth";
import { db } from "@/db";
import { playlists, playlistTracks, tracks } from "@/db/schema";

async function getUserId() {
  const session = await auth.api.getSession({ headers: await headers() });
  return session?.user.id ?? null;
}

const unauthorized = () =>
  NextResponse.json({ ok: false, error: "Unauthorized" }, { status: 401 });

// GET /api/playlists            -> all playlists of the user
// GET /api/playlists?id=...     -> the tracks of one playlist, in order
export async function GET(req: Request) {
  const userId = await getUserId();
  if (!userId) return unauthorized();

  const id = new URL(req.url).searchParams.get("id");

  if (id) {
    const [pl] = await db
      .select({ id: playlists.id })
      .from(playlists)
      .where(and(eq(playlists.id, id), eq(playlists.userId, userId)));
    if (!pl) return NextResponse.json({ ok: false, error: "Not found" }, { status: 404 });

    const items = await db
      .select({
        trackId: tracks.id,
        title: tracks.title,
        bpm: tracks.bpm,
        durationSec: tracks.durationSec,
        position: playlistTracks.position,
      })
      .from(playlistTracks)
      .innerJoin(tracks, eq(playlistTracks.trackId, tracks.id))
      .where(eq(playlistTracks.playlistId, id))
      .orderBy(asc(playlistTracks.position));

    return NextResponse.json({ ok: true, items });
  }

  const rows = await db
    .select({ id: playlists.id, name: playlists.name })
    .from(playlists)
    .where(eq(playlists.userId, userId))
    .orderBy(desc(playlists.createdAt));

  return NextResponse.json({ ok: true, playlists: rows });
}

export async function POST(req: Request) {
  const userId = await getUserId();
  if (!userId) return unauthorized();

  const body = await req.json().catch(() => ({}));
  const name = String(body.name ?? "").trim().slice(0, 100);
  if (!name) return NextResponse.json({ ok: false, error: "Name is required" }, { status: 400 });

  const [row] = await db
    .insert(playlists)
    .values({ userId, name })
    .returning({ id: playlists.id, name: playlists.name });

  return NextResponse.json({ ok: true, playlist: row });
}

export async function DELETE(req: Request) {
  const userId = await getUserId();
  if (!userId) return unauthorized();

  const id = new URL(req.url).searchParams.get("id");
  if (!id) return NextResponse.json({ ok: false, error: "Missing id" }, { status: 400 });

  // The playlist's track links are removed automatically (cascade)
  await db.delete(playlists).where(and(eq(playlists.id, id), eq(playlists.userId, userId)));
  return NextResponse.json({ ok: true });
}