import { NextResponse } from "next/server";
import { asc, eq } from "drizzle-orm";
import { db } from "@/db";
import { appSettings } from "@/db/schema";
import { getAdmin } from "@/lib/admin";
import { decrypt, encrypt } from "@/lib/crypto";
import { clearSettingsCache } from "@/lib/settings";

const NAME_RE = /^[A-Z][A-Z0-9_]{1,63}$/;

const forbidden = () => NextResponse.json({ ok: false, error: "Forbidden" }, { status: 403 });

// List: secret values are never sent back, only the last 4 characters
export async function GET() {
  const admin = await getAdmin();
  if (!admin) return forbidden();

  const rows = await db.select().from(appSettings).orderBy(asc(appSettings.name));
  const items = rows.map((r) => {
    let preview = "";
    try {
      const v = decrypt(r.value);
      preview = r.isSecret ? (v.length > 4 ? "••••••••" + v.slice(-4) : "••••") : v;
    } catch {
      preview = "(cannot decrypt)";
    }
    return { name: r.name, isSecret: r.isSecret, preview, updatedAt: r.updatedAt };
  });

  return NextResponse.json({ ok: true, items });
}

// Add or update one setting
export async function PUT(req: Request) {
  const admin = await getAdmin();
  if (!admin) return forbidden();

  const body = await req.json().catch(() => ({}));
  const name = String(body.name ?? "").trim();
  const value = String(body.value ?? "").trim();
  const isSecret = body.isSecret !== false;

  if (!NAME_RE.test(name)) {
    return NextResponse.json(
      { ok: false, error: "Name must be CAPITAL letters, digits and underscores (e.g. GEMINI_API_KEY)" },
      { status: 400 }
    );
  }
  if (!value || value.length > 4000) {
    return NextResponse.json({ ok: false, error: "Value is required (max 4000 characters)" }, { status: 400 });
  }

  try {
    const encrypted = encrypt(value);
    await db
      .insert(appSettings)
      .values({ name, value: encrypted, isSecret, updatedBy: admin.email })
      .onConflictDoUpdate({
        target: appSettings.name,
        set: { value: encrypted, isSecret, updatedAt: new Date(), updatedBy: admin.email },
      });
    clearSettingsCache();
    return NextResponse.json({ ok: true });
  } catch (error) {
    return NextResponse.json({ ok: false, error: String(error) }, { status: 500 });
  }
}

export async function DELETE(req: Request) {
  const admin = await getAdmin();
  if (!admin) return forbidden();

  const name = new URL(req.url).searchParams.get("name");
  if (!name) return NextResponse.json({ ok: false, error: "Missing name" }, { status: 400 });

  await db.delete(appSettings).where(eq(appSettings.name, name));
  clearSettingsCache();
  return NextResponse.json({ ok: true });
}