
"use client";

import { useCallback, useEffect, useState } from "react";
import {
  Trash2, Pencil, Eye, EyeOff, ShieldCheck, Plus,
  Bot, KeyRound, Save, RefreshCw, Database, Cloud
} from "lucide-react";

type Item = {
  name: string;
  isSecret: boolean;
  preview: string;
  updatedAt: string;
};

type Protocol = "openai" | "anthropic" | "gemini" | "lmstudio";

type ProviderKey = {
  id: string;
  label: string;
  value: string;
  enabled: boolean;
  priority: number;
  configured?: boolean;
  preview?: string;
};

type Provider = {
  id: string;
  name: string;
  protocol: Protocol;
  baseUrl: string;
  enabled: boolean;
  models: string[];
  defaultModel: string;
  keys: ProviderKey[];
};

type ProviderConfig = {
  defaultProviderId: string;
  providers: Provider[];
};

const EMPTY_CONFIG: ProviderConfig = {
  defaultProviderId: "",
  providers: [],
};

const SUGGESTIONS = [
  { name: "BRAIN_PROVIDER", hint: "gemini or lmstudio", secret: false },
  { name: "GEMINI_API_KEY", hint: "Google AI Studio key", secret: true },
  { name: "GEMINI_MODEL", hint: "Gemini model ID", secret: false },
  { name: "LMSTUDIO_URL", hint: "LM Studio URL", secret: false },
  { name: "LMSTUDIO_MODEL", hint: "LM Studio model", secret: false },
  { name: "ELEVENLABS_API_KEY", hint: "ElevenLabs API key", secret: true },
  { name: "STABILITY_API_KEY", hint: "Stability API key", secret: true },
  { name: "SUPABASE_URL", hint: "Supabase project URL", secret: false },
  { name: "SUPABASE_SECRET_KEY", hint: "Supabase secret key", secret: true },
  { name: "MODAL_TOKEN_ID", hint: "Modal token ID", secret: true },
  { name: "MODAL_TOKEN_SECRET", hint: "Modal token secret", secret: true },
];

const PROVIDER_PRESETS = [
  { id: "groq", name: "Groq", protocol: "openai" as Protocol, baseUrl: "https://api.groq.com/openai/v1" },
  { id: "openrouter", name: "OpenRouter", protocol: "openai" as Protocol, baseUrl: "https://openrouter.ai/api/v1" },
  { id: "grok", name: "Grok (xAI)", protocol: "openai" as Protocol, baseUrl: "https://api.x.ai/v1" },
  { id: "openai", name: "OpenAI", protocol: "openai" as Protocol, baseUrl: "https://api.openai.com/v1" },
  { id: "anthropic", name: "Claude", protocol: "anthropic" as Protocol, baseUrl: "https://api.anthropic.com/v1" },
  { id: "deepseek", name: "DeepSeek", protocol: "openai" as Protocol, baseUrl: "https://api.deepseek.com" },
  { id: "gemini", name: "Google Gemini", protocol: "gemini" as Protocol, baseUrl: "https://generativelanguage.googleapis.com/v1beta" },
  { id: "lmstudio", name: "LM Studio", protocol: "lmstudio" as Protocol, baseUrl: "http://127.0.0.1:1234/v1" },
];

function makeId() {
  return crypto.randomUUID().replace(/-/g, "").slice(0, 16);
}

function newProvider(preset?: typeof PROVIDER_PRESETS[number]): Provider {
  return {
    id: preset?.id ?? `provider-${makeId().slice(0, 8)}`,
    name: preset?.name ?? "New Provider",
    protocol: preset?.protocol ?? "openai",
    baseUrl: preset?.baseUrl ?? "",
    enabled: false,
    models: [],
    defaultModel: "",
    keys: [],
  };
}

export default function AdminPage() {
  const [state, setState] = useState<"loading" | "ok" | "forbidden" | "error">("loading");
  const [items, setItems] = useState<Item[]>([]);
  const [name, setName] = useState("");
  const [value, setValue] = useState("");
  const [secret, setSecret] = useState(true);
  const [show, setShow] = useState(false);
  const [message, setMessage] = useState("");
  const [saving, setSaving] = useState(false);

  const [providerConfig, setProviderConfig] = useState<ProviderConfig>(EMPTY_CONFIG);
  const [providerLoading, setProviderLoading] = useState(false);
  const [providerSaving, setProviderSaving] = useState(false);
  const [providerMessage, setProviderMessage] = useState("");
  const [expandedProvider, setExpandedProvider] = useState<string | null>(null);

  const inputClass =
    "w-full rounded-lg border border-white/10 bg-black/40 px-3 py-2 text-sm text-white outline-none focus:border-purple-400";

  const buttonClass =
    "rounded-lg border border-white/15 px-3 py-2 text-xs text-gray-200 hover:bg-white/10 disabled:opacity-40";

  const scrollToSettingEditor = useCallback(() => {
    document.getElementById("settings-editor")?.scrollIntoView({
      behavior: "smooth",
      block: "center",
    });
  }, []);

  const load = useCallback(async () => {
    try {
      const res = await fetch("/api/admin/settings", { cache: "no-store" });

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

  const loadProviders = useCallback(async () => {
    setProviderLoading(true);

    try {
      const res = await fetch("/api/admin/providers", { cache: "no-store" });

      if (res.status === 401 || res.status === 403) {
        setState("forbidden");
        return;
      }

      const data = await res.json();

      if (!res.ok || !data.ok) {
        throw new Error(data.error || "Could not load providers.");
      }

      const config = data.config as ProviderConfig;

      setProviderConfig({
        defaultProviderId: config.defaultProviderId || "",
        providers: (config.providers || []).map((provider) => ({
          ...provider,
          keys: (provider.keys || []).map((key) => ({
            ...key,
            value: "",
          })),
        })),
      });
    } catch (error) {
      setProviderMessage(
        error instanceof Error ? error.message : "Could not load providers."
      );
    } finally {
      setProviderLoading(false);
    }
  }, []);

  useEffect(() => {
    load();
    loadProviders();
  }, [load, loadProviders]);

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
        setShow(false);
        await load();
      } else {
        setMessage(`Error: ${data.error}`);
      }
    } catch (e) {
      setMessage(`Error: ${String(e)}`);
    } finally {
      setSaving(false);
    }
  }

  async function remove(n: string) {
    if (!confirm(`Delete ${n}?`)) return;

    const res = await fetch(
      `/api/admin/settings?name=${encodeURIComponent(n)}`,
      { method: "DELETE" }
    );

    if (res.ok) {
      await load();
    } else {
      setMessage("Delete failed.");
    }
  }

  function updateProvider(id: string, patch: Partial<Provider>) {
    setProviderConfig((current) => ({
      ...current,
      providers: current.providers.map((provider) =>
        provider.id === id ? { ...provider, ...patch } : provider
      ),
    }));
  }

  function addProvider(preset?: typeof PROVIDER_PRESETS[number]) {
    const provider = newProvider(preset);

    if (providerConfig.providers.some((p) => p.id === provider.id)) {
      setProviderMessage(`${provider.name} is already added.`);
      return;
    }

    setProviderConfig((current) => ({
      ...current,
      providers: [...current.providers, provider],
    }));

    setExpandedProvider(provider.id);
    setProviderMessage("");
  }

  function removeProvider(id: string) {
    const provider = providerConfig.providers.find((p) => p.id === id);

    if (!provider || !confirm(`Remove ${provider.name} from provider configuration?`)) {
      return;
    }

    setProviderConfig((current) => ({
      providers: current.providers.filter((p) => p.id !== id),
      defaultProviderId:
        current.defaultProviderId === id ? "" : current.defaultProviderId,
    }));
  }

  function addKey(providerId: string) {
    const provider = providerConfig.providers.find((p) => p.id === providerId);
    if (!provider || provider.keys.length >= 20) return;

    updateProvider(providerId, {
      keys: [
        ...provider.keys,
        {
          id: makeId(),
          label: `API Key ${provider.keys.length + 1}`,
          value: "",
          enabled: true,
          priority: provider.keys.length,
        },
      ],
    });
  }

  function updateKey(
    providerId: string,
    keyId: string,
    patch: Partial<ProviderKey>
  ) {
    const provider = providerConfig.providers.find((p) => p.id === providerId);
    if (!provider) return;

    updateProvider(providerId, {
      keys: provider.keys.map((key) =>
        key.id === keyId ? { ...key, ...patch } : key
      ),
    });
  }

  function removeKey(providerId: string, keyId: string) {
    const provider = providerConfig.providers.find((p) => p.id === providerId);
    if (!provider) return;

    updateProvider(providerId, {
      keys: provider.keys.filter((key) => key.id !== keyId),
    });
  }

  async function saveProviders() {
    setProviderSaving(true);
    setProviderMessage("");

    try {
      const payload = {
        defaultProviderId: providerConfig.defaultProviderId,
        providers: providerConfig.providers.map((provider) => ({
          ...provider,
          models: provider.models,
          keys: provider.keys.map((key) => ({
            id: key.id,
            label: key.label,
            value: key.value,
            enabled: key.enabled,
            priority: key.priority,
          })),
        })),
      };

      const res = await fetch("/api/admin/providers", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });

      const data = await res.json();

      if (!res.ok || !data.ok) {
        throw new Error(data.error || "Could not save providers.");
      }

      setProviderMessage("AI provider configuration saved successfully.");
      await loadProviders();
    } catch (error) {
      setProviderMessage(
        error instanceof Error ? error.message : "Could not save providers."
      );
    } finally {
      setProviderSaving(false);
    }
  }

  if (state === "loading") {
    return (
      <main className="flex min-h-screen items-center justify-center bg-black text-gray-400">
        Loading...
      </main>
    );
  }

  if (state === "forbidden") {
    return (
      <main className="flex min-h-screen flex-col items-center justify-center gap-4 bg-black px-4 text-center text-white">
        <ShieldCheck className="text-purple-400" size={36} />
        <p className="text-lg font-semibold">Admin access denied</p>
        <p className="text-sm text-gray-400">
          This dashboard is only available to the administrator.
        </p>
        <a
          href="/studio"
          className="rounded-lg border border-white/20 px-5 py-2 text-sm hover:bg-white/10"
        >
          Back to Studio
        </a>
      </main>
    );
  }

  if (state === "error") {
    return (
      <main className="flex min-h-screen flex-col items-center justify-center gap-4 bg-black text-white">
        <p className="text-red-400">Could not load admin settings.</p>
        <button
          onClick={load}
          className="rounded-lg bg-purple-600 px-5 py-2 text-sm font-semibold"
        >
          Retry
        </button>
      </main>
    );
  }

  const hasSetting = (settingName: string) =>
    items.some((item) => item.name === settingName);

  function selectSetting(settingName: string, isSecret: boolean) {
    setName(settingName);
    setSecret(isSecret);
    setValue("");
    setShow(false);
    setMessage(`Enter the new value for ${settingName}, then press Save.`);

    scrollToSettingEditor();
  }

  return (
    <main className="min-h-screen bg-black px-4 py-8 text-white">
      <div className="mx-auto max-w-5xl space-y-6">

        <header className="flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <ShieldCheck className="text-purple-400" />
            <div>
              <p className="text-[10px] uppercase tracking-widest text-purple-400">
                Galaxy Workers Music
              </p>
              <h1 className="text-xl font-bold leading-tight">
                Admin Dashboard
              </h1>
            </div>
          </div>

          <a href="/studio" className={buttonClass}>
            Open Studio
          </a>
        </header>

        {/* AI PROVIDERS */}
        <section className="rounded-2xl border border-purple-400/20 bg-gradient-to-br from-purple-950/30 to-white/[0.03] p-4 sm:p-5">
          <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-3">
              <Bot className="text-purple-300" size={22} />
              <div>
                <h2 className="font-semibold">AI Providers</h2>
                <p className="text-xs text-gray-400">
                  Manage models, API keys, provider priority and fallback.
                </p>
              </div>
            </div>

            <button
              onClick={loadProviders}
              disabled={providerLoading}
              className={buttonClass}
            >
              <span className="inline-flex items-center gap-2">
                <RefreshCw size={13} /> Refresh
              </span>
            </button>
          </div>

          <div className="mb-4 rounded-xl border border-white/10 bg-black/30 p-3">
            <label className="mb-2 block text-xs font-medium text-gray-300">
              Default AI Provider
            </label>

            <select
              value={providerConfig.defaultProviderId}
              onChange={(e) =>
                setProviderConfig((current) => ({
                  ...current,
                  defaultProviderId: e.target.value,
                }))
              }
              className={inputClass}
            >
              <option value="">No default provider selected</option>
              {providerConfig.providers
                .filter((p) => p.enabled)
                .map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name}
                  </option>
                ))}
            </select>

            <p className="mt-2 text-[11px] text-gray-500">
              The selected provider is tried first. Other enabled providers are fallback options.
            </p>
          </div>

          <div className="mb-4">
            <p className="mb-2 text-xs font-medium text-gray-300">
              Quick add provider
            </p>

            <div className="flex flex-wrap gap-2">
              {PROVIDER_PRESETS.map((preset) => {
                const exists = providerConfig.providers.some(
                  (p) => p.id === preset.id
                );

                return (
                  <button
                    key={preset.id}
                    onClick={() => addProvider(preset)}
                    disabled={exists}
                    className={buttonClass}
                    title={exists ? "Already added" : `Add ${preset.name}`}
                  >
                    <span className="inline-flex items-center gap-1">
                      <Plus size={12} /> {preset.name}
                    </span>
                  </button>
                );
              })}

              <button onClick={() => addProvider()} className={buttonClass}>
                <Plus size={12} className="mr-1 inline" /> Custom
              </button>
            </div>
          </div>

          {providerLoading && (
            <p className="py-4 text-center text-xs text-gray-400">
              Loading provider configuration...
            </p>
          )}

          <div className="space-y-3">
            {providerConfig.providers.map((provider) => (
              <article
                key={provider.id}
                className="overflow-hidden rounded-xl border border-white/10 bg-black/30"
              >
                <div className="flex flex-wrap items-center gap-3 p-3">
                  <button
                    type="button"
                    onClick={() =>
                      setExpandedProvider(
                        expandedProvider === provider.id ? null : provider.id
                      )
                    }
                    className="min-w-0 flex-1 text-left"
                  >
                    <span className="block truncate text-sm font-semibold">
                      {provider.name}
                    </span>
                    <span className="block truncate text-[11px] text-gray-500">
                      {provider.id} · {provider.protocol} · {provider.models.length} models · {provider.keys.length} keys
                    </span>
                  </button>

                  <label className="flex items-center gap-2 text-xs text-gray-300">
                    <input
                      type="checkbox"
                      checked={provider.enabled}
                      onChange={(e) =>
                        updateProvider(provider.id, {
                          enabled: e.target.checked,
                        })
                      }
                      className="accent-purple-500"
                    />
                    Enabled
                  </label>

                  <button
                    onClick={() =>
                      setExpandedProvider(
                        expandedProvider === provider.id ? null : provider.id
                      )
                    }
                    className={buttonClass}
                  >
                    <Pencil size={13} />
                  </button>

                  <button
                    onClick={() => removeProvider(provider.id)}
                    className="rounded-lg p-2 text-gray-500 hover:bg-red-500/10 hover:text-red-400"
                    title="Remove provider"
                  >
                    <Trash2 size={14} />
                  </button>
                </div>

                {expandedProvider === provider.id && (
                  <div className="space-y-4 border-t border-white/10 p-3 sm:p-4">
                    <div className="grid gap-3 sm:grid-cols-2">
                      <label className="text-xs text-gray-400">
                        Provider ID
                        <input
                          value={provider.id}
                          disabled={PROVIDER_PRESETS.some(
                            (p) => p.id === provider.id
                          )}
                          onChange={(e) =>
                            updateProvider(provider.id, {
                              id: e.target.value
                                .toLowerCase()
                                .replace(/[^a-z0-9_-]/g, "-"),
                            })
                          }
                          className={`${inputClass} mt-1 disabled:opacity-50`}
                        />
                      </label>

                      <label className="text-xs text-gray-400">
                        Display name
                        <input
                          value={provider.name}
                          onChange={(e) =>
                            updateProvider(provider.id, {
                              name: e.target.value,
                            })
                          }
                          className={`${inputClass} mt-1`}
                        />
                      </label>

                      <label className="text-xs text-gray-400">
                        API protocol
                        <select
                          value={provider.protocol}
                          onChange={(e) =>
                            updateProvider(provider.id, {
                              protocol: e.target.value as Protocol,
                            })
                          }
                          className={`${inputClass} mt-1`}
                        >
                          <option value="openai">OpenAI compatible</option>
                          <option value="anthropic">Anthropic Messages</option>
                          <option value="gemini">Google Gemini</option>
                          <option value="lmstudio">LM Studio</option>
                        </select>
                      </label>

                      <label className="text-xs text-gray-400">
                        Base URL
                        <input
                          value={provider.baseUrl}
                          onChange={(e) =>
                            updateProvider(provider.id, {
                              baseUrl: e.target.value,
                            })
                          }
                          placeholder="Leave blank to use provider default"
                          className={`${inputClass} mt-1`}
                        />
                      </label>
                    </div>

                    <div>
                      <label className="mb-1 block text-xs text-gray-400">
                        Models (one model ID per line)
                      </label>

                      <textarea
                        rows={3}
                        value={provider.models.join("\n")}
                        onChange={(e) => {
                          const models = [
                            ...new Set(
                              e.target.value
                                .split(/\r?\n/)
                                .map((v) => v.trim())
                                .filter(Boolean)
                            ),
                          ];

                          updateProvider(provider.id, {
                            models,
                            defaultModel: models.includes(provider.defaultModel)
                              ? provider.defaultModel
                              : (models[0] ?? ""),
                          });
                        }}
                        placeholder="Enter model IDs, one per line"
                        className={inputClass}
                      />

                      <label className="mt-2 block text-xs text-gray-400">
                        Default model
                        <select
                          value={provider.defaultModel}
                          onChange={(e) =>
                            updateProvider(provider.id, {
                              defaultModel: e.target.value,
                            })
                          }
                          className={`${inputClass} mt-1`}
                        >
                          <option value="">Select a model</option>
                          {provider.models.map((model) => (
                            <option key={model} value={model}>
                              {model}
                            </option>
                          ))}
                        </select>
                      </label>
                    </div>

                    <div className="rounded-xl border border-white/10 bg-white/[0.02] p-3">
                      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                        <div className="flex items-center gap-2">
                          <KeyRound size={15} className="text-purple-300" />
                          <h3 className="text-xs font-semibold">
                            API Keys ({provider.keys.length}/20)
                          </h3>
                        </div>

                        <button
                          onClick={() => addKey(provider.id)}
                          disabled={provider.keys.length >= 20}
                          className={buttonClass}
                        >
                          <Plus size={12} className="mr-1 inline" /> Add key
                        </button>
                      </div>

                      {provider.keys.map((key, index) => (
                        <div
                          key={key.id}
                          className="mb-3 rounded-lg border border-white/10 bg-black/30 p-3 last:mb-0"
                        >
                          <div className="mb-2 flex items-center justify-between gap-2">
                            <span className="text-[11px] font-semibold text-gray-300">
                              Key {index + 1}
                            </span>

                            <button
                              onClick={() => removeKey(provider.id, key.id)}
                              className="text-gray-500 hover:text-red-400"
                              title="Remove key"
                            >
                              <Trash2 size={13} />
                            </button>
                          </div>

                          <div className="grid gap-2 sm:grid-cols-2">
                            <input
                              value={key.label}
                              onChange={(e) =>
                                updateKey(provider.id, key.id, {
                                  label: e.target.value,
                                })
                              }
                              placeholder="Key label"
                              className={inputClass}
                            />

                            <input
                              value={key.value}
                              onChange={(e) =>
                                updateKey(provider.id, key.id, {
                                  value: e.target.value,
                                })
                              }
                              type="password"
                              autoComplete="new-password"
                              placeholder={
                                key.configured
                                  ? `Saved key ${key.preview} (leave blank to keep)`
                                  : "Paste API key"
                              }
                              className={inputClass}
                            />
                          </div>

                          <div className="mt-2 flex flex-wrap items-center gap-4 text-[11px] text-gray-400">
                            <label className="flex items-center gap-2">
                              <input
                                type="checkbox"
                                checked={key.enabled}
                                onChange={(e) =>
                                  updateKey(provider.id, key.id, {
                                    enabled: e.target.checked,
                                  })
                                }
                                className="accent-purple-500"
                              />
                              Enabled
                            </label>

                            <label className="flex items-center gap-2">
                              Priority
                              <input
                                type="number"
                                min={0}
                                max={999}
                                value={key.priority}
                                onChange={(e) =>
                                  updateKey(provider.id, key.id, {
                                    priority: Math.max(
                                      0,
                                      Number(e.target.value) || 0
                                    ),
                                  })
                                }
                                className="w-20 rounded border border-white/10 bg-black px-2 py-1 text-white"
                              />
                            </label>

                            {key.configured && (
                              <span className="text-emerald-400">
                                Saved key configured
                              </span>
                            )}
                          </div>
                        </div>
                      ))}

                      {provider.keys.length === 0 && (
                        <p className="text-xs text-gray-500">
                          {provider.protocol === "lmstudio"
                            ? "LM Studio can run without an API key."
                            : "Add at least one API key to use this provider."}
                        </p>
                      )}
                    </div>
                  </div>
                )}
              </article>
            ))}

            {!providerLoading && providerConfig.providers.length === 0 && (
              <div className="rounded-xl border border-dashed border-white/15 p-6 text-center">
                <Bot className="mx-auto mb-2 text-gray-500" size={26} />
                <p className="text-sm text-gray-300">
                  No AI providers configured
                </p>
                <p className="mt-1 text-xs text-gray-500">
                  Choose a provider above to get started.
                </p>
              </div>
            )}
          </div>

          <div className="mt-4 flex flex-wrap items-center justify-between gap-3">
            <p className="text-[11px] text-gray-500">
              API keys are encrypted on the server. Saved key values are never returned to this page.
            </p>

            <button
              onClick={saveProviders}
              disabled={providerSaving || providerLoading}
              className="flex items-center gap-2 rounded-lg bg-purple-600 px-4 py-2.5 text-sm font-semibold hover:bg-purple-700 disabled:opacity-40"
            >
              <Save size={15} />
              {providerSaving ? "Saving..." : "Save AI Providers"}
            </button>
          </div>

          {providerMessage && (
            <p className="mt-3 rounded-lg border border-white/10 bg-black/30 p-3 text-xs text-purple-200">
              {providerMessage}
            </p>
          )}
        </section>

        {/* SUPABASE STORAGE */}
        <section className="rounded-2xl border border-emerald-400/20 bg-gradient-to-br from-emerald-950/20 to-white/[0.03] p-4 sm:p-5">
          <div className="mb-3 flex items-center gap-3">
            <Database className="text-emerald-300" size={22} />
            <div>
              <h2 className="font-semibold">Supabase Storage</h2>
              <p className="text-xs text-gray-400">
                Configure private storage for generated music files.
              </p>
            </div>
          </div>

          <div className="space-y-3">
            {[
              { name: "SUPABASE_URL", label: "Project URL", secret: false },
              { name: "SUPABASE_SECRET_KEY", label: "Secret Key", secret: true },
            ].map((field) => (
              <div
                key={field.name}
                className="rounded-xl border border-white/10 bg-black/30 p-3"
              >
                <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
                  <label className="text-xs font-medium text-gray-300">
                    {field.label}
                  </label>

                  <span
                    className={`text-[10px] ${
                      hasSetting(field.name)
                        ? "text-emerald-400"
                        : "text-gray-500"
                    }`}
                  >
                    {hasSetting(field.name) ? "Saved" : "Not configured"}
                  </span>
                </div>

                <button
                  onClick={() => selectSetting(field.name, field.secret)}
                  className={buttonClass}
                >
                  <Pencil size={12} className="mr-1 inline" />
                  {hasSetting(field.name) ? "Update value" : "Add value"}
                </button>
              </div>
            ))}
          </div>

          <p className="mt-3 text-[11px] text-gray-500">
            Use your Supabase project URL and a server-side secret key. Keep the music-tracks bucket private.
          </p>
        </section>

        {/* MODAL CLOUD GPU */}
        <section className="rounded-2xl border border-blue-400/20 bg-gradient-to-br from-blue-950/20 to-white/[0.03] p-4 sm:p-5">
          <div className="mb-3 flex items-center gap-3">
            <Cloud className="text-blue-300" size={22} />
            <div>
              <h2 className="font-semibold">Modal Cloud GPU</h2>
              <p className="text-xs text-gray-400">
                Securely store Modal credentials for the cloud music-generation integration.
              </p>
            </div>
          </div>

          <div className="space-y-3">
            {[
              { name: "MODAL_TOKEN_ID", label: "Modal Token ID" },
              { name: "MODAL_TOKEN_SECRET", label: "Modal Token Secret" },
            ].map((field) => (
              <div
                key={field.name}
                className="rounded-xl border border-white/10 bg-black/30 p-3"
              >
                <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
                  <label className="text-xs font-medium text-gray-300">
                    {field.label}
                  </label>

                  <span
                    className={`text-[10px] ${
                      hasSetting(field.name)
                        ? "text-emerald-400"
                        : "text-gray-500"
                    }`}
                  >
                    {hasSetting(field.name) ? "Saved" : "Not configured"}
                  </span>
                </div>

                <button
                  onClick={() => selectSetting(field.name, true)}
                  className={buttonClass}
                >
                  <Pencil size={12} className="mr-1 inline" />
                  {hasSetting(field.name) ? "Update value" : "Add value"}
                </button>
              </div>
            ))}
          </div>

          <p className="mt-3 text-[11px] text-gray-500">
            Saving credentials does not deploy the ACE-Step model. Modal deployment and GPU configuration are separate steps.
          </p>
        </section>

        {/* ADD OR UPDATE SETTING */}
        <section
          id="settings-editor"
          className="rounded-2xl border border-white/10 bg-white/5 p-4"
        >
          <h2 className="mb-1 text-sm font-semibold">
            Add or update a setting
          </h2>

          <p className="mb-3 text-xs text-gray-400">
            Pick a quick name below or type your own. Saving an existing name replaces its value.
          </p>

          <div className="mb-3 flex flex-wrap gap-2">
            {SUGGESTIONS.map((s) => (
              <button
                key={s.name}
                onClick={() => {
                  setName(s.name);
                  setSecret(s.secret);
                  setValue("");
                  setShow(false);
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
              onChange={(e) =>
                setName(
                  e.target.value.toUpperCase().replace(/[^A-Z0-9_]/g, "_")
                )
              }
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
              disabled={saving || !name.trim() || !value.trim()}
              className="flex items-center gap-2 rounded-lg bg-purple-600 px-4 py-2 text-sm font-semibold hover:bg-purple-700 disabled:opacity-40"
            >
              <Plus size={14} />
              {saving ? "Saving..." : "Save"}
            </button>
          </div>

          {message && (
            <p className="mt-3 text-xs text-purple-300">{message}</p>
          )}
        </section>

        {/* SAVED SETTINGS */}
        <section className="rounded-2xl border border-white/10 bg-white/5 p-4">
          <h2 className="mb-3 text-sm font-semibold">
            Saved settings ({items.length})
          </h2>

          <ul className="space-y-1">
            {items.map((it) => (
              <li
                key={it.name}
                className="flex items-center gap-3 rounded-lg px-2 py-2 hover:bg-white/5"
              >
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
                    setShow(false);
                    setMessage(
                      `Type the new value for ${it.name} and press Save.`
                    );
                    scrollToSettingEditor();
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

            {items.length === 0 && (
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
