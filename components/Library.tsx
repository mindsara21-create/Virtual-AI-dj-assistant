

"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { Upload, Trash2, Music, Download } from "lucide-react";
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

type LibraryProps = {
  onLoadToDeck: (deck: DeckId, file: File) => void;
  autoDownload?: boolean;
  onAutoDownloadChange?: (enabled: boolean) => void;
};

function formatTime(sec: number | null) {
  if (!sec) return "--:--";

  return (
    Math.floor(sec / 60) +
    ":" +
    String(Math.floor(sec % 60)).padStart(2, "0")
  );
}

export default function Library({
  onLoadToDeck,
  autoDownload = false,
  onAutoDownloadChange,
}: LibraryProps) {
  const [tracks, setTracks] = useState<Track[]>([]);
  const [status, setStatus] = useState("");
  const [busy, setBusy] = useState(false);

  const fileRef = useRef<HTMLInputElement>(null);

  const refresh = useCallback(async () => {
    try {
      const res = await fetch("/api/tracks");
      const data = await res.json();

      if (data.ok) {
        setTracks(data.tracks);
      }
    } catch {
      setStatus("Could not load the library.");
    }
  }, []);

  useEffect(() => {
    refresh();
  }, [refresh]);

  async function uploadFiles(files: FileList | File[]) {
    const list = Array.from(files).filter(
      (f) =>
        f.type.startsWith("audio/") ||
        /\.(mp3|wav|ogg|m4a|flac|aac)$/i.test(f.name)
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
      let musicalKey: string | null = null;
      let analysisData: string | null = null;

      try {
        const analysis = await analyzeFile(f);

        duration = analysis.duration;
        bpm = analysis.bpm;
        musicalKey = analysis.key;
        analysisData = JSON.stringify(analysis.analysisData);
      } catch (error) {
        console.error("Audio analysis failed:", error);
      }

      setStatus(`Uploading ${label}`);

      const form = new FormData();

      form.append("file", f);
      form.append("duration", String(duration));

      if (bpm !== null) {
        form.append("bpm", String(bpm));
      }

      if (musicalKey) {
        form.append("musicalKey", musicalKey);
      }

      if (analysisData) {
        form.append("analysisData", analysisData);
      }

      const res = await fetch("/api/tracks", {
        method: "POST",
        body: form,
      });

      const data = await res
        .json()
        .catch(() => ({ ok: false, error: "Bad response" }));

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

    try {
      const res = await fetch(
        `/api/tracks/file?id=${encodeURIComponent(t.id)}`
      );

      if (!res.ok) {
        setStatus("Could not load the file.");
        return;
      }

      const blob = await res.blob();

      onLoadToDeck(
        deck,
        new File([blob], t.title, {
          type: blob.type || "audio/mpeg",
        })
      );

      setStatus("");
    } catch {
      setStatus("Could not load the file.");
    }
  }

  async function remove(t: Track) {
    if (!confirm(`Delete "${t.title}"?`)) return;

    try {
      const res = await fetch(
        `/api/tracks?id=${encodeURIComponent(t.id)}`,
        { method: "DELETE" }
      );

      if (res.ok) {
        await refresh();
        setStatus("Track deleted.");
      } else {
        setStatus("Delete failed.");
      }
    } catch {
      setStatus("Delete failed.");
    }
  }

  return (
    <div
      className="rounded-2xl border border-white/10 bg-white/5 p-4"
      onDragOver={(e) => e.preventDefault()}
      onDrop={(e) => {
        e.preventDefault();

        if (!busy) {
          void uploadFiles(e.dataTransfer.files);
        }
      }}
    >
      <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2">
          <Music size={16} className="text-purple-400" />

          <h2 className="text-sm font-semibold">Library</h2>

          <span className="text-xs text-gray-500">
            {tracks.length} tracks
          </span>
        </div>

        <button
          onClick={() => fileRef.current?.click()}
          disabled={busy}
          className="flex items-center gap-2 rounded-lg bg-purple-600 px-3 py-1.5 text-xs font-semibold hover:bg-purple-700 disabled:opacity-50"
        >
          <Upload size={14} />
          {busy ? "Uploading..." : "Add tracks"}
        </button>

        <input
          ref={fileRef}
          type="file"
          accept="audio/*"
          multiple
          className="hidden"
          onChange={(e) => {
            if (e.target.files) {
              void uploadFiles(e.target.files);
            }

            e.target.value = "";
          }}
        />
      </div>

      <div className="mb-3 flex items-center justify-between gap-3 rounded-lg border border-white/10 bg-black/20 p-3">
        <div>
          <p className="text-xs font-semibold">
            Auto-download generated tracks
          </p>

          <p className="mt-1 text-[11px] text-gray-400">
            Automatically download newly generated tracks.
            Tracks are saved in your Library either way.
          </p>
        </div>

        <button
          type="button"
          role="switch"
          aria-checked={autoDownload}
          onClick={() => onAutoDownloadChange?.(!autoDownload)}
          className={`relative h-6 w-11 shrink-0 rounded-full transition ${
            autoDownload ? "bg-purple-600" : "bg-gray-600"
          }`}
          title="Toggle automatic downloads"
        >
          <span
            className={`absolute top-1 h-4 w-4 rounded-full bg-white transition ${
              autoDownload ? "left-6" : "left-1"
            }`}
          />
        </button>
      </div>

      <p className="mb-3 rounded-lg border border-dashed border-white/15 py-3 text-center text-xs text-gray-400">
        Drag &amp; drop one or many audio files here
      </p>

      {status && (
        <p className="mb-3 text-xs text-purple-300">
          {status}
        </p>
      )}

      <ul className="max-h-64 space-y-1 overflow-y-auto">
        {tracks.map((t) => (
          <li
            key={t.id}
            className="flex items-center gap-2 rounded-lg px-2 py-1.5 hover:bg-white/5"
          >
            <div className="min-w-0 flex-1">
              <p className="truncate text-sm">{t.title}</p>

              <p className="text-[11px] text-gray-500">
                {t.bpm ? `${Math.round(t.bpm)} BPM` : "BPM ?"}
                {" · "}
                {formatTime(t.durationSec)}
                {t.musicalKey ? ` · ${t.musicalKey}` : ""}
                {" · "}
                {t.source === "uploaded" ? "uploaded" : "AI"}
              </p>
            </div>

            <button
              onClick={() => void loadToDeck(t, "A")}
              className="rounded bg-white/10 px-2 py-1 text-xs hover:bg-purple-600"
              title="Load to Deck A"
            >
              A
            </button>

            <button
              onClick={() => void loadToDeck(t, "B")}
              className="rounded bg-white/10 px-2 py-1 text-xs hover:bg-purple-600"
              title="Load to Deck B"
            >
              B
            </button>

            <a
              href={`/api/tracks/file?id=${encodeURIComponent(t.id)}&download=1`}
              className="rounded p-1 text-gray-400 hover:bg-purple-600 hover:text-white"
              title="Download track"
              aria-label={`Download ${t.title}`}
            >
              <Download size={15} />
            </a>

            <button
              onClick={() => void remove(t)}
              className="rounded p-1 text-gray-500 hover:text-red-400"
              title="Delete"
              aria-label={`Delete ${t.title}`}
            >
              <Trash2 size={14} />
            </button>
          </li>
        ))}

        {tracks.length === 0 && (
          <li className="py-4 text-center text-xs text-gray-500">
            No tracks yet. Add some above.
          </li>
        )}
      </ul>
    </div>
  );
}
