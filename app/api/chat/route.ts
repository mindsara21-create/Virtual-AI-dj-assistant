import { NextResponse } from "next/server";
import { headers } from "next/headers";
import { desc, eq } from "drizzle-orm";
import { auth } from "@/lib/auth";
import { db } from "@/db";
import { tracks } from "@/db/schema";
import { askBrain, type ChatMessage } from "@/lib/brain";

export async function POST(req: Request) {
  const session = await auth.api.getSession({ headers: await headers() });
  if (!session) {
    return NextResponse.json({ ok: false, error: "Unauthorized" }, { status: 401 });
  }

  try {
    const body = await req.json();
    const messages = (body.messages ?? []) as ChatMessage[];

    // The AI gets the list of this user's tracks so it can load them by name
    const library = await db
      .select({ title: tracks.title, bpm: tracks.bpm })
      .from(tracks)
      .where(eq(tracks.userId, session.user.id))
      .orderBy(desc(tracks.createdAt))
      .limit(40);

    const result = await askBrain(messages, body.mixer, library);
    return NextResponse.json({ ok: true, ...result });
  } catch (error) {
    return NextResponse.json({ ok: false, error: String(error) }, { status: 500 });
  }
}