
import { promises as fs } from "fs";
import path from "path";
import { createClient } from "@supabase/supabase-js";
import { getSetting } from "@/lib/settings";

const ROOT =
  process.env.UPLOAD_DIR ||
  path.join(process.cwd(), "..", "galaxy-mix-uploads");

const BUCKET = "music-tracks";

const CONTENT_TYPES: Record<string, string> = {
  ".mp3": "audio/mpeg",
  ".wav": "audio/wav",
  ".ogg": "audio/ogg",
  ".m4a": "audio/mp4",
  ".flac": "audio/flac",
  ".aac": "audio/aac",
  ".webm": "audio/webm",
};

async function getSupabase() {
  const url = await getSetting("SUPABASE_URL");
  const secretKey = await getSetting("SUPABASE_SECRET_KEY");

  if (!url || !secretKey) {
    throw new Error("Supabase Storage credentials are missing.");
  }

  return createClient(url, secretKey, {
    auth: {
      autoRefreshToken: false,
      persistSession: false,
      detectSessionInUrl: false,
    },
  });
}

export async function saveFile(key: string, data: Buffer) {
  const supabase = await getSupabase();

  const extension = path.extname(key).toLowerCase();
  const contentType =
    CONTENT_TYPES[extension] ?? "application/octet-stream";

  const { error } = await supabase.storage
    .from(BUCKET)
    .upload(key, data, {
      contentType,
      upsert: false,
    });

  if (error) {
    throw new Error(`Supabase upload failed: ${error.message}`);
  }
}

export async function readStoredFile(key: string): Promise<Buffer> {
  try {
    const supabase = await getSupabase();

    const { data, error } = await supabase.storage
      .from(BUCKET)
      .download(key);

    if (error) {
      throw error;
    }

    return Buffer.from(await data.arrayBuffer());
  } catch (error) {
    // Support older tracks that were saved on the local PC.
    try {
      return await fs.readFile(path.join(ROOT, key));
    } catch {
      throw error;
    }
  }
}

export async function removeFile(key: string) {
  const supabase = await getSupabase();

  const { error } = await supabase.storage
    .from(BUCKET)
    .remove([key]);

  if (error) {
    throw new Error(`Supabase delete failed: ${error.message}`);
  }
}
