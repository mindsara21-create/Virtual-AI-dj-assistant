"use client";

import { useCallback, useEffect, useState } from "react";
import { Trash2, Pencil, Eye, EyeOff, ShieldCheck, Plus } from "lucide-react";
import { authClient } from "@/lib/auth-client";

type Item = { name: string; isSecret: boolean; preview: string; updatedAt: string };

// Names the app already uses, or will use in the next steps
const SUGGESTIONS: { name: string; hint: string; secret: boolean }[] = [
  { name: "BRAIN_PROVIDER", hint: "gemini  or  lmstudio", secret: false },
  { name: "GEMINI_API_KEY", hint: "Google AI Studio key", secret: true },
  { name: "GEMINI_MODEL", hint: "e.g. gemini-3.5-flash", secret: false },
  { name: "LMSTUDIO_URL", hint: "http://localhost:1234/v1", secret: false },
  { name: "LMSTUDIO_MODEL", hint: "e.g. qwen/qwen3-4b-2507", secret: false },
  { name: "ELEVENLABS_API_KEY", hint: "AI music (later step)", secret: true },
  { name: "SUPABASE_URL", hint: "file storage (later step)", secret: false },
  { name: "SUPABASE_SECRET_KEY", hint: "file storage (later step)", secret: true },
];

export default function AdminPage() {
  const { data: session, isPending } = authClient.useSession();
  const [state, setState] = useState<"loading" | "ok" | "forbidden" | "error">("loading");
  const [items, setItems] = useState<Item[]>([]);
  const [name, setName] = useState("");
  const [value, setValue] = useState("");
  const [secret, setSecret] = useState(true);
  const [show, setShow] = useState(false);
  const [message, setMessage] = useState("");
  const [saving, setSaving] = useState(false);

  const load = useCallback(async () => {
    try {
      const res = await fetch("/api/admin/settings");
      if (res.status === 403 || res.status === 401) {
        setState("forbidden");
        return;
      }
      const data = await res.json();
      if (data.ok) {
        setItems(data.items);
        setState("ok");
      } else {
        setState("error");
      }
    } catch {
      setState("error");
    }
  }, []);

  useEffect(() => {
    if (session) load();
  }, [session, load]);

  async function save() {
    setSaving(true);
    setMessage("");
    try {
      const res = await fetch("/api/admin/settings", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name, value, isSecret: secret }),
      });
      const data = await res.json();
      if (data.ok) {
        setMessage(`Saved ${name}.`);
        setName("");
        setValue("");
        await load();
      } else {
        setMessage(`Error: ${data.error}`);
      }
    } catch (e) {
      setMessage(`Error: ${String(e)}`);
    }
    setSaving(false);
  }

  async function remove(n: string) {
    if (!confirm(`Delete ${n}?`)) return;
    const res = await fetch(`/api/admin/settings?name=${encodeURIComponent(n)}`, { method: "DELETE" });
    if (res.ok) await load();
    else setMessage("Delete failed.");
  }

  const inputClass =
    "w-full rounded-lg border border-white/10 bg-black/40 px-3 py-2 text-sm outline-none focus:border-purple-400";

  if (isPending) {
    return <main className="flex min-h-screen items-center justify-center bg-black text-gray-400">Loading...</main>;
  }

  if (!session) {
    return (
      <main className="flex min-h-screen flex-col items-center justify-center gap-4 bg-black text-white">
        <p>Please sign in with the admin account.</p>
        <a href="/auth" className="rounded-lg bg-purple-600 px-5 py-2 font-semibold hover:bg-purple-700">
          Sign in
        </a>
      </main>
    );
  }

  if (state === "forbidden") {
    return (
      <main className="flex min-h-screen flex-col items-center justify-center gap-3 bg-black px-4 text-center text-white">
        <p className="text-lg font-semibold">This account is not the admin.</p>
        <p className="text-sm text-gray-400">
          Signed in as {session.user.email}. Sign in with the email you put in ADMIN_EMAIL.
        </p>
        <a href="/studio" className="rounded-lg border border-white/20 px-5 py-2 text-sm hover:bg-white/10">
          Back to the studio
        </a>
      </main>
    );
  }

  return (
    <main className="min-h-screen bg-black px-4 py-8 text-white">
      <div className="mx-auto max-w-3xl space-y-6">
        <header className="flex items-center justify-between">
          <div className="flex items-center gap-3">
            <ShieldCheck className="text-purple-400" />
            <div>
              <p className="text-[10px] uppercase tracking-widest text-purple-400">Galaxy Workers Music</p>
              <h1 className="text-xl font-bold leading-tight">Admin Dashboard</h1>
            </div>
          </div>
          <a href="/studio" className="rounded-lg border border-white/20 px-4 py-2 text-sm hover:bg-white/10">
            Open Studio
          </a>
        </header>

        <section className="rounded-2xl border border-white/10 bg-white/5 p-4">
          <h2 className="mb-1 text-sm font-semibold">Add or update a setting</h2>
          <p className="mb-3 text-xs text-gray-400">
            Pick a quick name below or type your own. Saving a name that already exists replaces its value.
          </p>

          <div className="mb-3 flex flex-wrap gap-2">
            {SUGGESTIONS.map((s) => (
              <button
                key={s.name}
                onClick={() => {
                  setName(s.name);
                  setSecret(s.secret);
                }}
                title={s.hint}
                className="rounded-full border border-white/15 px-3 py-1 text-xs text-gray-300 hover:bg-white/10"
              >
                {s.name}
              </button>
            ))}
          </div>

          <div className="grid gap-2 sm:grid-cols-2">
            <input
              value={name}
              onChange={(e) => setName(e.target.value.toUpperCase().replace(/[^A-Z0-9_]/g, "_"))}
              placeholder="NAME (e.g. GEMINI_API_KEY)"
              className={inputClass}
            />
            <div className="relative">
              <input
                value={value}
                onChange={(e) => setValue(e.target.value)}
                type={secret && !show ? "password" : "text"}
                placeholder="Value"
                autoComplete="off"
                className={inputClass + " pr-10"}
              />
              {secret && (
                <button
                  type="button"
                  onClick={() => setShow(!show)}
                  className="absolute right-2 top-1/2 -translate-y-1/2 text-gray-400 hover:text-white"
                  aria-label={show ? "Hide value" : "Show value"}
                >
                  {show ? <EyeOff size={16} /> : <Eye size={16} />}
                </button>
              )}
            </div>
          </div>

          <div className="mt-3 flex items-center justify-between">
            <label className="flex items-center gap-2 text-xs text-gray-300">
              <input
                type="checkbox"
                checked={secret}
                onChange={(e) => setSecret(e.target.checked)}
                className="accent-purple-500"
              />
              Secret (hidden after saving)
            </label>
            <button
              onClick={save}
              disabled={saving || !name || !value}
              className="flex items-center gap-2 rounded-lg bg-purple-600 px-4 py-2 text-sm font-semibold hover:bg-purple-700 disabled:opacity-40"
            >
              <Plus size={14} /> Save
            </button>
          </div>

          {message && <p className="mt-3 text-xs text-purple-300">{message}</p>}
        </section>

        <section className="rounded-2xl border border-white/10 bg-white/5 p-4">
          <h2 className="mb-3 text-sm font-semibold">Saved settings ({items.length})</h2>

          {state === "loading" && <p className="text-xs text-gray-400">Loading...</p>}
          {state === "error" && (
            <p className="text-xs text-red-400">Could not load settings. Did you run npx drizzle-kit push?</p>
          )}

          <ul className="space-y-1">
            {items.map((it) => (
              <li key={it.name} className="flex items-center gap-3 rounded-lg px-2 py-2 hover:bg-white/5">
                <div className="min-w-0 flex-1">
                  <p className="truncate font-mono text-sm">{it.name}</p>
                  <p className="truncate text-xs text-gray-400">
                    {it.preview}
                    <span className="ml-2 rounded bg-white/10 px-1.5 py-0.5 text-[10px] text-gray-300">
                      {it.isSecret ? "secret" : "plain"}
                    </span>
                  </p>
                </div>
                <button
                  onClick={() => {
                    setName(it.name);
                    setSecret(it.isSecret);
                    setValue("");
                    setMessage(`Type the new value for ${it.name} and press Save.`);
                  }}
                  className="rounded p-1.5 text-gray-400 hover:text-white"
                  title="Edit (type a new value)"
                  aria-label={`Edit ${it.name}`}
                >
                  <Pencil size={14} />
                </button>
                <button
                  onClick={() => remove(it.name)}
                  className="rounded p-1.5 text-gray-500 hover:text-red-400"
                  title="Delete"
                  aria-label={`Delete ${it.name}`}
                >
                  <Trash2 size={14} />
                </button>
              </li>
            ))}
            {state === "ok" && items.length === 0 && (
              <li className="py-4 text-center text-xs text-gray-500">
                Nothing saved yet. Until you save something here, the app uses .env.local.
              </li>
            )}
          </ul>
        </section>
      </div>
    </main>
  );
}