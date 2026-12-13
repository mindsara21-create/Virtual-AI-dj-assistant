import { db } from "@/db";
import { appSettings } from "@/db/schema";
import { decrypt } from "@/lib/crypto";

const TTL = 15_000;
let cache: { at: number; map: Map<string, string> } | null = null;

async function loadAll(): Promise<Map<string, string>> {
  if (cache && Date.now() - cache.at < TTL) return cache.map;

  const map = new Map<string, string>();

  try {
    const rows = await db.select().from(appSettings);
    for (const r of rows) {
      try {
        map.set(r.name, decrypt(r.value));
      } catch {
        // Ignore values that cannot be decrypted
      }
    }
  } catch {
    // Fall back to .env.local
  }

  cache = { at: Date.now(), map };
  return map;
}

export function clearSettingsCache() {
  cache = null;
}

export async function getSetting(name: string): Promise<string | undefined> {
  const map = await loadAll();
  const saved = map.get(name)?.trim();
  if (saved) return saved;
  return process.env[name];
}