import { NextResponse } from "next/server";
import { headers } from "next/headers";
import path from "path";
import { and, eq } from "drizzle-orm";
import { auth } from "@/lib/auth";
import { db } from "@/db";
import { tracks } from "@/db/schema";
import { readStoredFile } from "@/lib/storage";

const TYPES: Record<string, string> = {
  ".mp3": "audio/mpeg",
  ".wav": "audio/wav",
  ".ogg": "audio/ogg",
  ".m4a": "audio/mp4",
  ".flac": "audio/flac",
  ".aac": "audio/aac",
  ".webm": "audio/webm",
};

export async function GET(req: Request) {
  const session = await auth.api.getSession({ headers: await headers() });
  if (!session) return NextResponse.json({ ok: false, error: "Unauthorized" }, { status: 401 });

  const id = new URL(req.url).searchParams.get("id");
  if (!id) return NextResponse.json({ ok: false, error: "Missing id" }, { status: 400 });

  const [row] = await db
    .select({ fileUrl: tracks.fileUrl })
    .from(tracks)
    .where(and(eq(tracks.id, id), eq(tracks.userId, session.user.id)));

  if (!row?.fileUrl) return NextResponse.json({ ok: false, error: "Not found" }, { status: 404 });

  try {
    const data = await readStoredFile(row.fileUrl);
    const type = TYPES[path.extname(row.fileUrl).toLowerCase()] ?? "application/octet-stream";
    return new Response(new Uint8Array(data), {
      headers: {
        "Content-Type": type,
        "Content-Length": String(data.length),
        "Cache-Control": "private, max-age=3600",
      },
    });
  } catch {
    return NextResponse.json({ ok: false, error: "File missing on disk" }, { status: 404 });
  }
}