import { NextResponse } from "next/server";
import { eq } from "drizzle-orm";
import { db } from "@/db";
import { appSettings } from "@/db/schema";
import { getAdmin } from "@/lib/admin";
import { decrypt, encrypt } from "@/lib/crypto";
import { clearSettingsCache } from "@/lib/settings";

const CONFIG_NAME = "AI_PROVIDERS_CONFIG";
const MAX_CONFIG_LENGTH = 100_000;

type Protocol = "openai" | "anthropic" | "gemini" | "lmstudio";

type ProviderKey = {
  id: string;
  label: string;
  value: string;
  enabled: boolean;
  priority: number;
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

const forbidden = () =>
  NextResponse.json({ ok: false, error: "Forbidden" }, { status: 403 });

function safeConfig(config: ProviderConfig) {
  return {
    defaultProviderId: config.defaultProviderId,
    providers: config.providers.map((provider) => ({
      id: provider.id,
      name: provider.name,
      protocol: provider.protocol,
      baseUrl: provider.baseUrl,
      enabled: provider.enabled,
      models: provider.models,
      defaultModel: provider.defaultModel,
      keys: provider.keys.map((key) => ({
        id: key.id,
        label: key.label,
        enabled: key.enabled,
        priority: key.priority,
        configured: Boolean(key.value),
        preview: key.value ? `********${key.value.slice(-4)}` : "",
      })),
    })),
  };
}

async function readConfig(): Promise<ProviderConfig> {
  const rows = await db
    .select()
    .from(appSettings)
    .where(eq(appSettings.name, CONFIG_NAME))
    .limit(1);

  if (!rows.length) return EMPTY_CONFIG;

  const parsed = JSON.parse(decrypt(rows[0].value));

  if (
    !parsed ||
    !Array.isArray(parsed.providers) ||
    typeof parsed.defaultProviderId !== "string"
  ) {
    throw new Error("Saved AI provider configuration is invalid.");
  }

  return parsed as ProviderConfig;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function validateProvider(
  input: unknown,
  existing: Provider | undefined
): Provider {
  if (!isRecord(input)) {
    throw new Error("Invalid provider entry.");
  }

  const id = String(input.id ?? "").trim().toLowerCase();
  const name = String(input.name ?? "").trim();
  const protocol = String(input.protocol ?? "") as Protocol;
  const baseUrl = String(input.baseUrl ?? "").trim();
  const enabled = input.enabled === true;
  const defaultModel = String(input.defaultModel ?? "").trim();

  if (!/^[a-z0-9][a-z0-9_-]{0,39}$/.test(id)) {
    throw new Error("Provider ID must contain lowercase letters, numbers, _ or -.");
  }

  if (!name || name.length > 80) {
    throw new Error("Provider name is required (maximum 80 characters).");
  }

  if (!["openai", "anthropic", "gemini", "lmstudio"].includes(protocol)) {
    throw new Error(`Unsupported protocol for provider ${name}.`);
  }

  if (baseUrl) {
    let url: URL;

    try {
      url = new URL(baseUrl);
    } catch {
      throw new Error(`Invalid Base URL for ${name}.`);
    }

    const isLocal =
      url.hostname === "localhost" ||
      url.hostname === "127.0.0.1" ||
      url.hostname === "::1";

    if (
      url.protocol !== "https:" &&
      !(protocol === "lmstudio" && isLocal && url.protocol === "http:")
    ) {
      throw new Error(`Base URL for ${name} must use HTTPS.`);
    }

    if (url.username || url.password) {
      throw new Error("Do not put credentials inside a Base URL.");
    }
  }

  if (!Array.isArray(input.models) || input.models.length > 50) {
    throw new Error(`Models for ${name} must be an array (maximum 50).`);
  }

  const models = input.models
    .map((model) => String(model).trim())
    .filter(Boolean);

  if (models.some((model) => model.length > 160)) {
    throw new Error(`A model name for ${name} is too long.`);
  }

  if (defaultModel && !models.includes(defaultModel)) {
    throw new Error(`Default model for ${name} must be in its models list.`);
  }

  if (!Array.isArray(input.keys) || input.keys.length > 20) {
    throw new Error(`Keys for ${name} must be an array (maximum 20).`);
  }

  const oldKeys = new Map(
    (existing?.keys ?? []).map((key) => [key.id, key])
  );

  const seenKeyIds = new Set<string>();

  const keys: ProviderKey[] = input.keys.map((rawKey) => {
    if (!isRecord(rawKey)) {
      throw new Error(`Invalid API key entry for ${name}.`);
    }

    const keyId = String(rawKey.id ?? "").trim();
    const label = String(rawKey.label ?? "").trim();
    const submittedValue = String(rawKey.value ?? "");
    const previous = oldKeys.get(keyId);

    if (!/^[a-zA-Z0-9_-]{1,40}$/.test(keyId)) {
      throw new Error(`Invalid API key ID for ${name}.`);
    }

    if (seenKeyIds.has(keyId)) {
      throw new Error(`Duplicate API key ID in ${name}.`);
    }

    seenKeyIds.add(keyId);

    if (!label || label.length > 80) {
      throw new Error(`API key label is required for ${name}.`);
    }

    if (submittedValue.length > 4000) {
      throw new Error(`API key is too long for ${name}.`);
    }

    const value = submittedValue.trim() || previous?.value || "";

    if (!value && protocol !== "lmstudio") {
      throw new Error(`Enter an API key for "${label}" in ${name}.`);
    }

    return {
      id: keyId,
      label,
      value,
      enabled: rawKey.enabled !== false,
      priority:
        Number.isInteger(rawKey.priority) && Number(rawKey.priority) >= 0
          ? Number(rawKey.priority)
          : 0,
    };
  });

  return {
    id,
    name,
    protocol,
    baseUrl,
    enabled,
    models: [...new Set(models)],
    defaultModel,
    keys,
  };
}

export async function GET() {
  const admin = await getAdmin();
  if (!admin) return forbidden();

  try {
    const config = await readConfig();

    return NextResponse.json({
      ok: true,
      config: safeConfig(config),
    });
  } catch {
    return NextResponse.json(
      { ok: false, error: "Could not read AI provider settings." },
      { status: 500 }
    );
  }
}

export async function PUT(req: Request) {
  const admin = await getAdmin();
  if (!admin) return forbidden();

  try {
    const body: unknown = await req.json();

    if (!isRecord(body) || !Array.isArray(body.providers)) {
      return NextResponse.json(
        { ok: false, error: "A providers array is required." },
        { status: 400 }
      );
    }

    if (body.providers.length > 20) {
      return NextResponse.json(
        { ok: false, error: "Maximum 20 providers are allowed." },
        { status: 400 }
      );
    }

    const existing = await readConfig();
    const existingById = new Map(
      existing.providers.map((provider) => [provider.id, provider])
    );

    const providers = body.providers.map((provider) => {
      const id =
        isRecord(provider) && typeof provider.id === "string"
          ? provider.id.trim().toLowerCase()
          : "";

      return validateProvider(provider, existingById.get(id));
    });

    const ids = new Set<string>();

    for (const provider of providers) {
      if (ids.has(provider.id)) {
        throw new Error(`Duplicate provider ID: ${provider.id}`);
      }
      ids.add(provider.id);
    }

    const defaultProviderId = String(
      body.defaultProviderId ?? ""
    ).trim();

    if (
      defaultProviderId &&
      !providers.some(
        (provider) =>
          provider.id === defaultProviderId &&
          provider.enabled &&
          (
            provider.protocol === "lmstudio" ||
            provider.keys.some((key) => key.enabled && key.value)
          )
      )
    ) {
      throw new Error(
        "Default provider must be enabled and have an enabled API key, unless it is LM Studio."
      );
    }

    const config: ProviderConfig = {
      defaultProviderId,
      providers,
    };

    const serialized = JSON.stringify(config);

    if (serialized.length > MAX_CONFIG_LENGTH) {
      return NextResponse.json(
        { ok: false, error: "Provider configuration is too large." },
        { status: 400 }
      );
    }

    const encrypted = encrypt(serialized);

    await db
      .insert(appSettings)
      .values({
        name: CONFIG_NAME,
        value: encrypted,
        isSecret: true,
        updatedBy: admin.email,
      })
      .onConflictDoUpdate({
        target: appSettings.name,
        set: {
          value: encrypted,
          isSecret: true,
          updatedAt: new Date(),
          updatedBy: admin.email,
        },
      });

    clearSettingsCache();

    return NextResponse.json({ ok: true });
  } catch (error) {
    const message =
      error instanceof Error ? error.message : "Could not save providers.";

    return NextResponse.json(
      { ok: false, error: message },
      { status: 400 }
    );
  }
}
