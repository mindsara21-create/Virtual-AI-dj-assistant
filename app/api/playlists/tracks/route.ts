
import { NextResponse } from "next/server";
import { headers } from "next/headers";
import path from "path";
import { and, desc, eq } from "drizzle-orm";
import { auth } from "@/lib/auth";
import { db } from "@/db";
import { tracks } from "@/db/schema";
import { readStoredFile, saveFile, removeFile } from "@/lib/storage";
import type { TrackAnalysisData } from "@/lib/analyze";

const TYPES: Record<string, string> = {
  ".mp3": "audio/mpeg",
  ".wav": "audio/wav",
  ".ogg": "audio/ogg",
  ".m4a": "audio/mp4",
  ".flac": "audio/flac",
  ".aac": "audio/aac",
  ".webm": "audio/webm",
};

const MAX_FILE_SIZE = 50 * 1024 * 1024;
const MAX_ANALYSIS_SIZE = 200 * 1024;

async function getSession() {
  return auth.api.getSession({
    headers: await headers(),
  });
}

function numberOrNull(value: FormDataEntryValue | null) {
  if (value === null || value === "") return null;

  const number = Number(value);
  return Number.isFinite(number) ? number : null;
}

function parseAnalysisData(
  value: FormDataEntryValue | null
): TrackAnalysisData | null {
  if (typeof value !== "string" || !value) {
    return null;
  }

  if (value.length > MAX_ANALYSIS_SIZE) {
    throw new Error("Analysis data is too large");
  }

  let parsed: unknown;

  try {
    parsed = JSON.parse(value);
  } catch {
    throw new Error("Invalid analysis data JSON");
  }

  if (!parsed || typeof parsed !== "object") {
    throw new Error("Invalid analysis data");
  }

  const data = parsed as Partial<TrackAnalysisData>;

  if (
    data.version !== 1 ||
    !Number.isFinite(data.sampleIntervalSec) ||
    !Number.isFinite(data.averageEnergy) ||
    !Array.isArray(data.energyPoints) ||
    !Array.isArray(data.sections) ||
    !Array.isArray(data.cuePoints)
  ) {
    throw new Error("Invalid analysis data structure");
  }

  if (
    data.energyPoints.length > 5000 ||
    data.sections.length > 100 ||
    data.cuePoints.length > 60
  ) {
    throw new Error("Analysis data contains too many entries");
  }

  const validEnergyPoints = data.energyPoints.every(
    (point) =>
      point &&
      Number.isFinite(point.time) &&
      Number.isFinite(point.energy) &&
      point.time >= 0 &&
      point.energy >= 0 &&
      point.energy <= 100
  );

  const validSections = data.sections.every(
    (section) =>
      section &&
      typeof section.type === "string" &&
      Number.isFinite(section.start) &&
      Number.isFinite(section.end) &&
      Number.isFinite(section.confidence) &&
      section.start >= 0 &&
      section.end >= section.start &&
      section.confidence >= 0 &&
      section.confidence <= 1 &&
      typeof section.reason === "string"
  );

  const validCuePoints = data.cuePoints.every(
    (point) => Number.isFinite(point) && point >= 0
  );

  if (!validEnergyPoints || !validSections || !validCuePoints) {
    throw new Error("Analysis data contains invalid values");
  }

  return data as TrackAnalysisData;
}

// GET: List tracks or play/download one track
export async function GET(req: Request) {
  try {
    const session = await getSession();

    if (!session) {
      return NextResponse.json(
        { ok: false, error: "Unauthorized" },
        { status: 401 }
      );
    }

    const url = new URL(req.url);
    const id = url.searchParams.get("id");
    const shouldDownload = url.searchParams.get("download") === "1";

    if (!id) {
      const userTracks = await db
        .select({
          id: tracks.id,
          title: tracks.title,
          artist: tracks.artist,
          source: tracks.source,
          durationSec: tracks.durationSec,
          bpm: tracks.bpm,
          musicalKey: tracks.musicalKey,
          genre: tracks.genre,
          analysisData: tracks.analysisData,
          createdAt: tracks.createdAt,
        })
        .from(tracks)
        .where(eq(tracks.userId, session.user.id))
        .orderBy(desc(tracks.createdAt));

      return NextResponse.json({
        ok: true,
        tracks: userTracks,
      });
    }

    const [row] = await db
      .select({
        fileUrl: tracks.fileUrl,
        title: tracks.title,
      })
      .from(tracks)
      .where(
        and(
          eq(tracks.id, id),
          eq(tracks.userId, session.user.id)
        )
      );

    if (!row?.fileUrl) {
      return NextResponse.json(
        { ok: false, error: "Not found" },
        { status: 404 }
      );
    }

    const data = await readStoredFile(row.fileUrl);
    const extension = path.extname(row.fileUrl).toLowerCase();
    const type = TYPES[extension] ?? "application/octet-stream";

    const safeTitle = (row.title || "Galaxy-Mix-Track")
      .replace(/[<>:"/\\|?*\x00-\x1F]/g, "_")
      .trim()
      .slice(0, 150) || "Galaxy-Mix-Track";

    const filename = `${safeTitle}${extension}`;

    const responseHeaders: Record<string, string> = {
      "Content-Type": type,
      "Content-Length": String(data.length),
      "Cache-Control": "private, max-age=3600",
    };

    if (shouldDownload) {
      responseHeaders["Content-Disposition"] =
        `attachment; filename="track${extension}"; filename*=UTF-8''${encodeURIComponent(filename)}`;
    } else {
      responseHeaders["Content-Disposition"] =
        `inline; filename="track${extension}"`;
    }

    return new Response(new Uint8Array(data), {
      headers: responseHeaders,
    });
  } catch (error) {
    console.error("Track GET failed:", error);

    return NextResponse.json(
      { ok: false, error: "Could not load tracks" },
      { status: 500 }
    );
  }
}

// POST: Save an uploaded or generated track
export async function POST(req: Request) {
  const session = await getSession();

  if (!session) {
    return NextResponse.json(
      { ok: false, error: "Unauthorized" },
      { status: 401 }
    );
  }

  let savedKey: string | null = null;

  try {
    const form = await req.formData();
    const file = form.get("file");

    if (!(file instanceof File)) {
      return NextResponse.json(
        { ok: false, error: "Audio file is required" },
        { status: 400 }
      );
    }

    if (file.size <= 0 || file.size > MAX_FILE_SIZE) {
      return NextResponse.json(
        { ok: false, error: "File must be between 1 byte and 50 MB" },
        { status: 400 }
      );
    }

    const extension = path.extname(file.name).toLowerCase();
    const contentType = TYPES[extension];

    if (!contentType) {
      return NextResponse.json(
        { ok: false, error: "Unsupported audio format" },
        { status: 400 }
      );
    }

    const title = String(form.get("title") || "Untitled Track")
      .trim()
      .slice(0, 200);

    const sourceValue = String(form.get("source") || "uploaded");
    const source =
      sourceValue === "ai_generated" ? "ai_generated" : "uploaded";

    const analysisRaw = form.get("analysisData");
    const analysisData = parseAnalysisData(analysisRaw);

    const id = crypto.randomUUID();
    const key = `tracks/${id}${extension}`;

    const buffer = Buffer.from(await file.arrayBuffer());

    await saveFile(key, buffer);
    savedKey = key;

    const [track] = await db
      .insert(tracks)
      .values({
        id,
        userId: session.user.id,
        title,
        source,
        fileUrl: key,
        durationSec: numberOrNull(form.get("duration")),
        bpm: numberOrNull(form.get("bpm")),
        musicalKey:
          String(form.get("musicalKey") || "").slice(0, 30) || null,
        genre:
          String(form.get("genre") || "").slice(0, 80) || null,
        analysisData,
      })
      .returning({
        id: tracks.id,
        title: tracks.title,
        source: tracks.source,
      });

    savedKey = null;

    return NextResponse.json({
      ok: true,
      track,
    });
  } catch (error) {
    if (savedKey) {
      await removeFile(savedKey).catch(() => undefined);
    }

    console.error("Track save failed:", error);

    const message =
      error instanceof Error ? error.message : "";

    if (
      message === "Analysis data is too large" ||
      message === "Invalid analysis data JSON" ||
      message === "Invalid analysis data" ||
      message === "Invalid analysis data structure" ||
      message === "Analysis data contains too many entries" ||
      message === "Analysis data contains invalid values"
    ) {
      return NextResponse.json(
        { ok: false, error: message },
        { status: 400 }
      );
    }

    return NextResponse.json(
      { ok: false, error: "Could not save track. Check server logs." },
      { status: 500 }
    );
  }
}

// DELETE: Remove a track from the Library
export async function DELETE(req: Request) {
  try {
    const session = await getSession();

    if (!session) {
      return NextResponse.json(
        { ok: false, error: "Unauthorized" },
        { status: 401 }
      );
    }

    const id = new URL(req.url).searchParams.get("id");

    if (!id) {
      return NextResponse.json(
        { ok: false, error: "Missing track id" },
        { status: 400 }
      );
    }

    const [row] = await db
      .select({
        fileUrl: tracks.fileUrl,
      })
      .from(tracks)
      .where(
        and(
          eq(tracks.id, id),
          eq(tracks.userId, session.user.id)
        )
      );

    if (!row) {
      return NextResponse.json(
        { ok: false, error: "Track not found" },
        { status: 404 }
      );
    }

    await db
      .delete(tracks)
      .where(
        and(
          eq(tracks.id, id),
          eq(tracks.userId, session.user.id)
        )
      );

    if (row.fileUrl) {
      try {
        await removeFile(row.fileUrl);
      } catch (error) {
        console.error("Track storage cleanup failed:", error);
      }
    }

    return NextResponse.json({
      ok: true,
      message: "Track deleted",
    });
  } catch (error) {
    console.error("Track delete failed:", error);

    return NextResponse.json(
      { ok: false, error: "Could not delete track" },
      { status: 500 }
    );
  }
}
