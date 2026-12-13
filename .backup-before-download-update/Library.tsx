"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { Upload, Trash2, Music } from "lucide-react";
import { analyzeFile } from "@/lib/analyze";
import type { DeckId } from "@/lib/mixer";

type Track = {
  id: string;
  title: string;
  artist: string | null;
  source: string;
  durationSec: number | null;
  bpm: number | null;
  musicalKey: string | null;
};

function formatTime(sec: number | null) {
  if (!sec) return "--:--";
  return Math.floor(sec / 60) + ":" + String(Math.floor(sec % 60)).padStart(2, "0");
}

export default function Library({
  onLoadToDeck,
}: {
  onLoadToDeck: (deck: DeckId, file: File) => void;
}) {
  const [tracks, setTracks] = useState<Track[]>([]);
  const [status, setStatus] = useState("");
  const [busy, setBusy] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);

  const refresh = useCallback(async () => {
    try {
      const res = await fetch("/api/tracks");
      const data = await res.json();
      if (data.ok) setTracks(data.tracks);
    } catch {
      setStatus("Could not load the library.");
    }
  }, []);

  useEffect(() => {
    refresh();
  }, [refresh]);

  async function uploadFiles(files: FileList | File[]) {
    const list = Array.from(files).filter(
      (f) => f.type.startsWith("audio/") || /\.(mp3|wav|ogg|m4a|flac|aac)$/i.test(f.name)
    );
    if (list.length === 0) {
      setStatus("No audio files found.");
      return;
    }

    setBusy(true);
    for (let i = 0; i < list.length; i++) {
      const f = list[i];
      const label = `${i + 1}/${list.length}: ${f.name}`;

      setStatus(`Analyzing ${label}`);
      let duration = 0;
      let bpm: number | null = null;
      try {
        const a = await analyzeFile(f);
        duration = a.duration;
        bpm = a.bpm;
      } catch {
        // If analysis fails we still upload the file
      }

      setStatus(`Uploading ${label}`);
      const form = new FormData();
      form.append("file", f);
      form.append("duration", String(duration));
      if (bpm) form.append("bpm", String(bpm));

      const res = await fetch("/api/tracks", { method: "POST", body: form });
      const data = await res.json().catch(() => ({ ok: false, error: "Bad response" }));
      if (!data.ok) {
        setStatus(`Failed: ${f.name} (${data.error})`);
        setBusy(false);
        await refresh();
        return;
      }
    }

    setStatus(`Done: ${list.length} track(s) added.`);
    setBusy(false);
    await refresh();
  }

  async function loadToDeck(t: Track, deck: DeckId) {
    setStatus(`Loading ${t.title}...`);
    const res = await fetch(`/api/tracks/file?id=${encodeURIComponent(t.id)}`);
    if (!res.ok) {
      setStatus("Could not load the file.");
      return;
    }
    const blob = await res.blob();
    onLoadToDeck(deck, new File([blob], t.title, { type: blob.type }));
    setStatus("");
  }

  async function remove(t: Track) {
    if (!confirm(`Delete "${t.title}"?`)) return;
    const res = await fetch(`/api/tracks?id=${encodeURIComponent(t.id)}`, { method: "DELETE" });
    if (res.ok) await refresh();
    else setStatus("Delete failed.");
  }

  return (
    <div
      className="rounded-2xl border border-white/10 bg-white/5 p-4"
      onDragOver={(e) => e.preventDefault()}
      onDrop={(e) => {
        e.preventDefault();
        if (!busy) uploadFiles(e.dataTransfer.files);
      }}
    >
      <div className="mb-3 flex items-center justify-between">
        <div className="flex items-center gap-2">
          <Music size={16} className="text-purple-400" />
          <h2 className="text-sm font-semibold">Library</h2>
          <span className="text-xs text-gray-500">{tracks.length} tracks</span>
        </div>
        <button
          onClick={() => fileRef.current?.click()}
          disabled={busy}
          className="flex items-center gap-2 rounded-lg bg-purple-600 px-3 py-1.5 text-xs font-semibold hover:bg-purple-700 disabled:opacity-50"
        >
          <Upload size={14} /> Add tracks
        </button>
        <input
          ref={fileRef}
          type="file"
          accept="audio/*"
          multiple
          className="hidden"
          onChange={(e) => {
            if (e.target.files) uploadFiles(e.target.files);
            e.target.value = "";
          }}
        />
      </div>

      <p className="mb-3 rounded-lg border border-dashed border-white/15 py-3 text-center text-xs text-gray-400">
        Drag &amp; drop one or many audio files here
      </p>

      {status && <p className="mb-3 text-xs text-purple-300">{status}</p>}

      <ul className="max-h-64 space-y-1 overflow-y-auto">
        {tracks.map((t) => (
          <li key={t.id} className="flex items-center gap-2 rounded-lg px-2 py-1.5 hover:bg-white/5">
            <div className="min-w-0 flex-1">
              <p className="truncate text-sm">{t.title}</p>
              <p className="text-[11px] text-gray-500">
                {t.bpm ? `${Math.round(t.bpm)} BPM` : "BPM ?"} · {formatTime(t.durationSec)}
                {t.musicalKey ? ` · ${t.musicalKey}` : ""} · {t.source === "uploaded" ? "uploaded" : "AI"}
              </p>
            </div>
            <button
              onClick={() => loadToDeck(t, "A")}
              className="rounded bg-white/10 px-2 py-1 text-xs hover:bg-purple-600"
              title="Load to Deck A"
            >
              A
            </button>
            <button
              onClick={() => loadToDeck(t, "B")}
              className="rounded bg-white/10 px-2 py-1 text-xs hover:bg-purple-600"
              title="Load to Deck B"
            >
              B
            </button>
            <button
              onClick={() => remove(t)}
              className="rounded p-1 text-gray-500 hover:text-red-400"
              title="Delete"
              aria-label="Delete track"
            >
              <Trash2 size={14} />
            </button>
          </li>
        ))}
        {tracks.length === 0 && (
          <li className="py-4 text-center text-xs text-gray-500">No tracks yet. Add some above.</li>
        )}
      </ul>
    </div>
  );
}