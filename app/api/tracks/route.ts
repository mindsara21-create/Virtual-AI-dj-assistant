import { NextResponse } from "next/server";
import { headers } from "next/headers";
import path from "path";
import { and, desc, eq } from "drizzle-orm";
import { auth } from "@/lib/auth";
import { db } from "@/db";
import { tracks } from "@/db/schema";
import { saveFile, removeFile } from "@/lib/storage";

const ALLOWED = [".mp3", ".wav", ".ogg", ".m4a", ".flac", ".aac", ".webm"];

const columns = {
  id: tracks.id,
  title: tracks.title,
  artist: tracks.artist,
  source: tracks.source,
  genre: tracks.genre,
  durationSec: tracks.durationSec,
  bpm: tracks.bpm,
  musicalKey: tracks.musicalKey,
  createdAt: tracks.createdAt,
};

async function getUserId() {
  const session = await auth.api.getSession({ headers: await headers() });
  return session?.user.id ?? null;
}

const unauthorized = () =>
  NextResponse.json({ ok: false, error: "Unauthorized" }, { status: 401 });

export async function GET() {
  const userId = await getUserId();
  if (!userId) return unauthorized();

  const rows = await db
    .select(columns)
    .from(tracks)
    .where(eq(tracks.userId, userId))
    .orderBy(desc(tracks.createdAt));

  return NextResponse.json({ ok: true, tracks: rows });
}

export async function POST(req: Request) {
  const userId = await getUserId();
  if (!userId) return unauthorized();

  try {
    const form = await req.formData();
    const file = form.get("file");
    if (!(file instanceof File)) {
      return NextResponse.json({ ok: false, error: "No file" }, { status: 400 });
    }

    const ext = path.extname(file.name).toLowerCase();
    if (!ALLOWED.includes(ext)) {
      return NextResponse.json({ ok: false, error: "Unsupported file type" }, { status: 400 });
    }

    const num = (v: FormDataEntryValue | null) => {
      const n = Number(v);
      return Number.isFinite(n) && n > 0 ? n : null;
    };
    const text = (v: FormDataEntryValue | null, max: number) => {
      const s = String(v ?? "").trim();
      return s ? s.slice(0, max) : null;
    };

    const source = form.get("source") === "ai_generated" ? "ai_generated" : "uploaded";

    const id = crypto.randomUUID();
    const key = `${userId}/${id}${ext}`;
    await saveFile(key, Buffer.from(await file.arrayBuffer()));

    const title = (String(form.get("title") || "") || file.name.replace(/\.[^.]+$/, "")).slice(0, 200);

    const [row] = await db
      .insert(tracks)
      .values({
        id,
        userId,
        title,
        source,
        fileUrl: key,
        durationSec: num(form.get("duration")),
        bpm: num(form.get("bpm")),
        genre: text(form.get("genre"), 50),
        musicalKey: text(form.get("musicalKey"), 30),
      })
      .returning(columns);

    return NextResponse.json({ ok: true, track: row });
  } catch (error) {
    return NextResponse.json({ ok: false, error: String(error) }, { status: 500 });
  }
}

export async function DELETE(req: Request) {
  const userId = await getUserId();
  if (!userId) return unauthorized();

  const id = new URL(req.url).searchParams.get("id");
  if (!id) return NextResponse.json({ ok: false, error: "Missing id" }, { status: 400 });

  const [row] = await db
    .select({ fileUrl: tracks.fileUrl })
    .from(tracks)
    .where(and(eq(tracks.id, id), eq(tracks.userId, userId)));

  if (!row) return NextResponse.json({ ok: false, error: "Not found" }, { status: 404 });

  if (row.fileUrl) await removeFile(row.fileUrl);
  await db.delete(tracks).where(and(eq(tracks.id, id), eq(tracks.userId, userId)));

  return NextResponse.json({ ok: true });
}