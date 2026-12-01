import { promises as fs } from "fs";
import path from "path";

// Tracks are stored on this PC for now (outside the project folder).
// Later this file is the only one we change to use Supabase Storage on Vercel.
const ROOT = process.env.UPLOAD_DIR || path.join(process.cwd(), "..", "galaxy-mix-uploads");

export async function saveFile(key: string, data: Buffer) {
  const full = path.join(ROOT, key);
  await fs.mkdir(path.dirname(full), { recursive: true });
  await fs.writeFile(full, data);
}

export async function readStoredFile(key: string) {
  return fs.readFile(path.join(ROOT, key));
}

export async function removeFile(key: string) {
  await fs.rm(path.join(ROOT, key), { force: true });
}