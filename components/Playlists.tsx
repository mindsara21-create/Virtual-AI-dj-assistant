
"use client";

import { useCallback, useEffect, useState } from "react";
import {
  ListMusic,
  Plus,
  Trash2,
  ArrowUpDown,
  X,
  Download,
} from "lucide-react";
import type { DeckId } from "@/lib/mixer";

type Playlist = { id: string; name: string };

type Item = {
  trackId: string;
  title: string;
  bpm: number | null;
  durationSec: number | null;
  position: number;
};

type TrackOption = { id: string; title: string };

function formatTime(sec: number | null) {
  if (!sec) return "--:--";

  return (
    Math.floor(sec / 60) +
    ":" +
    String(Math.floor(sec % 60)).padStart(2, "0")
  );
}

const jsonHeaders = { "Content-Type": "application/json" };

export default function Playlists({
  onLoadToDeck,
}: {
  onLoadToDeck: (deck: DeckId, file: File) => void;
}) {
  const [playlists, setPlaylists] = useState<Playlist[]>([]);
  const [selectedId, setSelectedId] = useState("");
  const [items, setItems] = useState<Item[]>([]);
  const [options, setOptions] = useState<TrackOption[]>([]);
  const [toAdd, setToAdd] = useState("");
  const [newName, setNewName] = useState("");
  const [status, setStatus] = useState("");

  const loadPlaylists = useCallback(async () => {
    try {
      const res = await fetch("/api/playlists");
      const data = await res.json();

      if (data.ok) {
        setPlaylists(data.playlists);
      }
    } catch {
      setStatus("Could not load playlists.");
    }
  }, []);

  const loadOptions = useCallback(async () => {
    try {
      const res = await fetch("/api/tracks");
      const data = await res.json();

      if (data.ok) {
        setOptions(
          data.tracks.map(
            (t: { id: string; title: string }) => ({
              id: t.id,
              title: t.title,
            })
          )
        );
      }
    } catch {
      // Library list is optional here.
    }
  }, []);

  const loadItems = useCallback(async (id: string) => {
    if (!id) {
      setItems([]);
      return;
    }

    try {
      const res = await fetch(
        `/api/playlists?id=${encodeURIComponent(id)}`
      );

      const data = await res.json();

      if (data.ok) {
        setItems(data.items);
      }
    } catch {
      setStatus("Could not load the playlist.");
    }
  }, []);

  useEffect(() => {
    loadPlaylists();
    loadOptions();
  }, [loadPlaylists, loadOptions]);

  useEffect(() => {
    loadItems(selectedId);
  }, [selectedId, loadItems]);

  async function createPlaylist() {
    const name = newName.trim();

    if (!name) return;

    const res = await fetch("/api/playlists", {
      method: "POST",
      headers: jsonHeaders,
      body: JSON.stringify({ name }),
    });

    const data = await res.json();

    if (data.ok) {
      setNewName("");
      await loadPlaylists();
      setSelectedId(data.playlist.id);
      setStatus("");
    } else {
      setStatus(`Could not create: ${data.error}`);
    }
  }

  async function deletePlaylist() {
    const pl = playlists.find((p) => p.id === selectedId);

    if (
      !pl ||
      !confirm(
        `Delete playlist "${pl.name}"? (The tracks stay in your Library)`
      )
    ) {
      return;
    }

    const res = await fetch(
      `/api/playlists?id=${encodeURIComponent(pl.id)}`,
      { method: "DELETE" }
    );

    if (res.ok) {
      setSelectedId("");
      await loadPlaylists();
    } else {
      setStatus("Delete failed.");
    }
  }

  async function addTrack() {
    if (!selectedId || !toAdd) return;

    const res = await fetch("/api/playlists/tracks", {
      method: "POST",
      headers: jsonHeaders,
      body: JSON.stringify({
        playlistId: selectedId,
        trackId: toAdd,
      }),
    });

    const data = await res.json();

    if (data.ok) {
      setStatus(
        data.already
          ? "That track is already in this playlist."
          : ""
      );

      await loadItems(selectedId);
    } else {
      setStatus(`Could not add: ${data.error}`);
    }
  }

  async function removeTrack(trackId: string) {
    const res = await fetch(
      `/api/playlists/tracks?playlistId=${encodeURIComponent(
        selectedId
      )}&trackId=${encodeURIComponent(trackId)}`,
      { method: "DELETE" }
    );

    if (res.ok) {
      await loadItems(selectedId);
    } else {
      setStatus("Remove failed.");
    }
  }

  async function smartSort() {
    if (items.length < 2) return;

    setStatus("Sorting by BPM...");

    const sorted = [...items].sort(
      (a, b) => (a.bpm ?? 9999) - (b.bpm ?? 9999)
    );

    const res = await fetch("/api/playlists/tracks", {
      method: "PUT",
      headers: jsonHeaders,
      body: JSON.stringify({
        playlistId: selectedId,
        order: sorted.map((i) => i.trackId),
      }),
    });

    if (res.ok) {
      await loadItems(selectedId);
      setStatus("Sorted by BPM (low to high).");
    } else {
      setStatus("Sort failed.");
    }
  }

  async function loadToDeck(item: Item, deck: DeckId) {
    setStatus(`Loading ${item.title}...`);

    const res = await fetch(
      `/api/tracks/file?id=${encodeURIComponent(item.trackId)}`
    );

    if (!res.ok) {
      setStatus("Could not load the file.");
      return;
    }

    const blob = await res.blob();

    onLoadToDeck(
      deck,
      new File([blob], item.title, { type: blob.type })
    );

    setStatus("");
  }

  const selectClass =
    "min-w-0 flex-1 rounded-lg border border-white/10 bg-black/40 px-2 py-1.5 text-xs outline-none focus:border-purple-400";

  return (
    <div className="rounded-2xl border border-white/10 bg-white/5 p-4">
      <div className="mb-3 flex items-center gap-2">
        <ListMusic size={16} className="text-purple-400" />

        <h2 className="text-sm font-semibold">Playlists</h2>
      </div>

      <div className="mb-2 flex gap-2">
        <select
          value={selectedId}
          onChange={(e) => setSelectedId(e.target.value)}
          className={selectClass}
        >
          <option value="">Select a playlist...</option>

          {playlists.map((p) => (
            <option key={p.id} value={p.id}>
              {p.name}
            </option>
          ))}
        </select>

        <button
          onClick={deletePlaylist}
          disabled={!selectedId}
          className="rounded-lg p-2 text-gray-500 hover:text-red-400 disabled:opacity-30"
          title="Delete playlist"
          aria-label="Delete playlist"
        >
          <Trash2 size={14} />
        </button>
      </div>

      <div className="mb-3 flex gap-2">
        <input
          value={newName}
          onChange={(e) => setNewName(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter") createPlaylist();
          }}
          placeholder="New playlist name..."
          className={selectClass}
        />

        <button
          onClick={createPlaylist}
          className="flex items-center gap-1 rounded-lg bg-purple-600 px-3 py-1.5 text-xs font-semibold hover:bg-purple-700"
        >
          <Plus size={14} />
          Create
        </button>
      </div>

      {selectedId && (
        <>
          <div className="mb-3 flex gap-2">
            <select
              value={toAdd}
              onChange={(e) => setToAdd(e.target.value)}
              onFocus={loadOptions}
              className={selectClass}
            >
              <option value="">Add a track from the Library...</option>

              {options.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.title}
                </option>
              ))}
            </select>

            <button
              onClick={addTrack}
              disabled={!toAdd}
              className="rounded-lg bg-white/10 px-3 py-1.5 text-xs hover:bg-purple-600 disabled:opacity-40"
            >
              Add
            </button>

            <button
              onClick={smartSort}
              disabled={items.length < 2}
              className="flex items-center gap-1 rounded-lg bg-white/10 px-3 py-1.5 text-xs hover:bg-purple-600 disabled:opacity-40"
              title="Sort by BPM, slowest to fastest"
            >
              <ArrowUpDown size={14} />
              Smart sort
            </button>
          </div>

          <ol className="max-h-64 space-y-1 overflow-y-auto">
            {items.map((it, i) => (
              <li
                key={it.trackId}
                className="flex items-center gap-2 rounded-lg px-2 py-1.5 hover:bg-white/5"
              >
                <span className="w-5 text-center text-xs text-gray-500">
                  {i + 1}
                </span>

                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm">{it.title}</p>

                  <p className="text-[11px] text-gray-500">
                    {it.bpm
                      ? `${Math.round(it.bpm)} BPM`
                      : "BPM ?"}
                    {" · "}
                    {formatTime(it.durationSec)}
                  </p>
                </div>

                <button
                  onClick={() => loadToDeck(it, "A")}
                  className="rounded bg-white/10 px-2 py-1 text-xs hover:bg-purple-600"
                  title="Load to Deck A"
                >
                  A
                </button>

                <button
                  onClick={() => loadToDeck(it, "B")}
                  className="rounded bg-white/10 px-2 py-1 text-xs hover:bg-purple-600"
                  title="Load to Deck B"
                >
                  B
                </button>

                <a
                  href={`/api/tracks/file?id=${encodeURIComponent(
                    it.trackId
                  )}&download=1`}
                  className="rounded p-1 text-gray-400 hover:bg-purple-600 hover:text-white"
                  title="Download track"
                  aria-label={`Download ${it.title}`}
                >
                  <Download size={14} />
                </a>

                <button
                  onClick={() => removeTrack(it.trackId)}
                  className="rounded p-1 text-gray-500 hover:text-red-400"
                  title="Remove from playlist"
                  aria-label="Remove from playlist"
                >
                  <X size={14} />
                </button>
              </li>
            ))}

            {items.length === 0 && (
              <li className="py-4 text-center text-xs text-gray-500">
                This playlist is empty. Add tracks above.
              </li>
            )}
          </ol>
        </>
      )}

      {status && (
        <p className="mt-3 text-xs text-purple-300">{status}</p>
      )}
    </div>
  );
}
