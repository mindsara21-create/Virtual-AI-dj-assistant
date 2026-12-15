
import { getSetting } from "@/lib/settings";
import type { TrackAnalysisData } from "@/lib/analyze";
import type { LiveAudioMetrics } from "@/lib/audio-engine";

export type ChatMessage = {
  role: "user" | "assistant";
  content: string;
};

export type BrainResult = {
  reply: string;
  actions: unknown[];
};

export type LibraryTrack = {
  title: string;
  bpm: number | null;
};

type ProviderProtocol = "openai" | "anthropic" | "gemini" | "lmstudio";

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
  protocol: ProviderProtocol;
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

const GENRES = [
  "house",
  "techno",
  "hiphop",
  "trap",
  "dnb",
  "reggaeton",
  "baila",
  "pop",
  "lofi",
  "edm",
] as const;

const MOODS = [
  "energetic",
  "dark",
  "happy",
  "chill",
  "aggressive",
  "dreamy",
] as const;

function buildSystemPrompt(
  mixer: unknown,
  library: LibraryTrack[]
) {
  const libraryText =
    library.length === 0
      ? "The library is empty."
      : library
          .map(
            (t) =>
              `- "${t.title.slice(0, 80)}"${
                t.bpm ? ` (${Math.round(t.bpm)} BPM)` : ""
              }`
          )
          .join("\n");

  return `You are MixGPT, a Virtual AI DJ Assistant inside the Galaxy Mix AI app (by Galaxy Workers Music).

You control a two-deck DJ mixer and music generation system.

Keep replies short, clear and friendly.

Understand English, Sinhala and Romanized Sinhala.

Current mixer state:
${JSON.stringify(mixer)}

Library:
${libraryText}

Answer with ONLY a JSON object:
{"reply":"short message","actions":[]}

ALLOWED ACTIONS:

{"type":"eq","deck":"A"|"B"|"both","band":"low"|"mid"|"high","delta":number}
{"type":"volume","deck":"A"|"B"|"both","delta":number}
{"type":"crossfader","value":number}
{"type":"play"|"pause","deck":"A"|"B"|"both"}
{"type":"reset_eq","deck":"A"|"B"|"both"}
{"type":"load","deck":"A"|"B","query":"words from a Library title"}

{"type":"mix","to":"A"|"B","seconds":number,"style":"crossfade"|"cut"|"fade"|"bass_swap"|"filter_sweep"|"highpass_sweep"|"echo_out"|"backspin"|"brake"|"loop_roll"}

{"type":"filter","deck":"A"|"B"|"both","value":number}
{"type":"echo","deck":"A"|"B"|"both","value":number}
{"type":"tempo","deck":"A"|"B"|"both","delta":number}
{"type":"sync","deck":"A"|"B"}
{"type":"cue_set","deck":"A"|"B"}
{"type":"cue_go","deck":"A"|"B"}
{"type":"loop","deck":"A"|"B","beats":1|2|4|8}
{"type":"loop_off","deck":"A"|"B"}

{"type":"dj_show","style":"auto"|"tamil_live"|"sinhala_party"|"edm_festival"|"hiphop"|"deep_house"|"smooth_lounge","transitionSeconds":number}
{"type":"dj_stop"}

{"type":"generate","genre":"house"|"techno"|"hiphop"|"trap"|"dnb"|"reggaeton"|"baila"|"pop"|"lofi"|"edm","mood":"energetic"|"dark"|"happy"|"chill"|"aggressive"|"dreamy","bpm":number,"bars":number,"key":"A minor","energy":number,"count":number,"melody":boolean}

GENERATION RULES:

- Understand English, Sinhala and Romanized Sinhala music-generation requests.
- "Make a beat", "create a track", "generate music" are generation requests.
- "Beat ekak hadanna", "track ekak hadala denna", "sindu beat ekak hadanna" are generation requests.
- Sinhala phrases such as "බීට් එකක් හදන්න", "සින්දුවක් හදන්න", "සංගීතය නිර්මාණය කරන්න" are generation requests.
- Tamil and Kollywood requests should use the closest available pop genre.
- Sinhala and Baila requests should use baila.
- Never invent unsupported genre IDs.
- Always include a generate action for an explicit generation request.
- Do not generate music when the user is only asking a question about music.
- BPM must be between 60 and 200.
- Bars must be between 8 and 64.
- Count must be between 1 and 10.
- Energy must be between 1 and 10.
- Use optional values only when appropriate.

DJ SHOW RULES:

- When the user requests an automatic live DJ show, continuous DJ set, or automatic mixing of uploaded songs, include a dj_show action.
- "Start DJ show", "start live DJ", "auto mix my songs" are DJ show requests.
- "Live DJ show ekak patan ganna", "songs tika auto mix karanna" are DJ show requests.
- Choose the closest requested style; otherwise use auto.
- Use transitionSeconds between 5 and 15.
- When the user asks to stop the automatic DJ show, include a dj_stop action.

MIXER RULES:

- Only load tracks that exist in the Library.
- If nothing matches, say so and use no load action.
- If the user only chats or asks a question, use actions: [].
- Do not claim an action was completed unless you include that action.

Example:
"Drop the bass"
{"reply":"Dropping the bass!","actions":[{"type":"eq","deck":"both","band":"low","delta":6}]}

"Generate a house beat"
{"reply":"Creating your house beat!","actions":[{"type":"generate","genre":"house","count":1}]}

"Start a Sinhala live DJ show"
{"reply":"Starting your Sinhala DJ show!","actions":[{"type":"dj_show","style":"sinhala_party","transitionSeconds":8}]}`;
}

function parseBrainOutput(text: string): BrainResult {
  try {
    const cleaned = text
      .replace(/```json/gi, "")
      .replace(/```/g, "")
      .trim();

    const start = cleaned.indexOf("{");
    const end = cleaned.lastIndexOf("}");

    if (start !== -1 && end > start) {
      const obj = JSON.parse(
        cleaned.slice(start, end + 1)
      );

      return {
        reply:
          typeof obj.reply === "string"
            ? obj.reply
            : "Done!",
        actions: Array.isArray(obj.actions)
          ? obj.actions
          : [],
      };
    }
  } catch {
    // Use fallback response.
  }

  return {
    reply: text.trim() || "Sorry, I could not understand that.",
    actions: [],
  };
}

function isGenerationRequest(message: string): boolean {
  const text = message.toLowerCase();

  const englishRequest =
    /\b(generate|create|make|produce|compose|build)\b.{0,120}\b(track|beat|song|music|instrumental|loop)\b/i.test(
      text
    ) ||
    /\b(track|beat|song|music|instrumental|loop)\b.{0,80}\b(generate|create|make|produce|compose|build)\b/i.test(
      text
    );

  const romanizedSinhalaRequest =
    /\b(?:hadanna|hadala denna|nirmanaya karanna|sada denna|beat ekak|track ekak|sindu hadanna|music ekak hadanna)\b/i.test(
      text
    );

  const sinhalaRequest =
    /(?:හදන්න|හදලා දෙන්න|නිර්මාණය කරන්න|සාදන්න|උත්පාදනය කරන්න)/u.test(
      text
    ) &&
    /(?:බීට්|සින්දු|ගීත|සංගීත|ට්‍රැක්)/u.test(text);

  return (
    englishRequest ||
    romanizedSinhalaRequest ||
    sinhalaRequest
  );
}

function createGenerationAction(message: string) {
  const text = message.toLowerCase();

  let genre: (typeof GENRES)[number] = "house";

  if (
    /\btamil\b|\bkollywood\b|தமிழ்|தமிழ் பாடல்/u.test(text)
  ) {
    genre = "pop";
  } else if (
    /\bsinhala\b|\bbaila\b|සිංහල/u.test(text)
  ) {
    genre = "baila";
  } else {
    const matchedGenre = GENRES.find((item) => {
      if (item === "hiphop") {
        return (
          text.includes("hip hop") ||
          text.includes("hiphop")
        );
      }

      if (item === "dnb") {
        return (
          text.includes("dnb") ||
          text.includes("drum and bass")
        );
      }

      return text.includes(item);
    });

    if (matchedGenre) genre = matchedGenre;
  }

  const mood = MOODS.find((item) =>
    text.includes(item)
  );

  const bpmMatch = text.match(
    /\b(\d{2,3})\s*bpm\b/i
  );

  const countMatch = text.match(
    /\b(\d{1,2})\s*(?:different\s+|new\s+|unique\s+)?(tracks?|beats?|songs?|loops?)\b/i
  );

  const barsMatch = text.match(
    /\b(\d{1,2})\s*bars?\b/i
  );

  const bpm = bpmMatch
    ? Math.min(
        200,
        Math.max(60, Number(bpmMatch[1]))
      )
    : undefined;

  const count = countMatch
    ? Math.min(
        10,
        Math.max(1, Number(countMatch[1]))
      )
    : 1;

  const bars = barsMatch
    ? Math.min(
        64,
        Math.max(8, Number(barsMatch[1]))
      )
    : 8;

  return {
    type: "generate",
    genre,
    ...(mood ? { mood } : {}),
    ...(bpm ? { bpm } : {}),
    bars,
    count,
  };
}

function ensureGenerationAction(
  result: BrainResult,
  messages: ChatMessage[]
): BrainResult {
  const latestUserMessage = [...messages]
    .reverse()
    .find((message) => message.role === "user");

  if (!latestUserMessage) return result;

  if (!isGenerationRequest(latestUserMessage.content)) {
    return result;
  }

  const alreadyHasGenerate = result.actions.some(
    (action) =>
      typeof action === "object" &&
      action !== null &&
      (action as Record<string, unknown>).type ===
        "generate"
  );

  if (alreadyHasGenerate) return result;

  return {
    ...result,
    actions: [
      ...result.actions,
      createGenerationAction(latestUserMessage.content),
    ],
  };
}

function isRecord(
  value: unknown
): value is Record<string, unknown> {
  return (
    typeof value === "object" &&
    value !== null &&
    !Array.isArray(value)
  );
}

async function readProviderConfig(): Promise<ProviderConfig | null> {
  const raw = await getSetting("AI_PROVIDERS_CONFIG");

  if (!raw) return null;

  try {
    const parsed: unknown = JSON.parse(raw);

    if (
      !isRecord(parsed) ||
      !Array.isArray(parsed.providers) ||
      typeof parsed.defaultProviderId !== "string"
    ) {
      throw new Error("Invalid provider configuration");
    }

    return parsed as unknown as ProviderConfig;
  } catch {
    throw new Error(
      "Saved AI provider configuration is invalid."
    );
  }
}

function defaultBaseUrl(provider: Provider): string {
  if (provider.baseUrl.trim()) {
    return provider.baseUrl.trim().replace(/\/+$/, "");
  }

  const defaults: Record<string, string> = {
    openai: "https://api.openai.com/v1",
    groq: "https://api.groq.com/openai/v1",
    openrouter: "https://openrouter.ai/api/v1",
    xai: "https://api.x.ai/v1",
    grok: "https://api.x.ai/v1",
    deepseek: "https://api.deepseek.com",
    anthropic: "https://api.anthropic.com/v1",
    gemini:
      "https://generativelanguage.googleapis.com/v1beta",
    lmstudio: "http://127.0.0.1:1234/v1",
  };

  return defaults[provider.id.toLowerCase()] ?? "";
}

async function askOpenAICompatible(
  provider: Provider,
  key: string,
  messages: ChatMessage[],
  system: string
): Promise<string> {
  const base = defaultBaseUrl(provider);

  if (!base) {
    throw new Error(
      `Base URL is missing for ${provider.name}.`
    );
  }

  const model =
    provider.defaultModel ||
    provider.models.find(Boolean);

  if (!model) {
    throw new Error(
      `No model is configured for ${provider.name}.`
    );
  }

  const response = await fetch(
    `${base}/chat/completions`,
    {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        ...(key
          ? { Authorization: `Bearer ${key}` }
          : {}),
        ...(provider.id.toLowerCase() === "openrouter"
          ? {
              "HTTP-Referer":
                "https://galaxy-mix-ai.local",
              "X-Title": "Galaxy Mix AI",
            }
          : {}),
      },
      signal: AbortSignal.timeout(45000),
      body: JSON.stringify({
        model,
        messages: [
          { role: "system", content: system },
          ...messages,
        ],
        temperature: 0.2,
        max_tokens: 2000,
        stream: false,
      }),
    }
  );

  if (!response.ok) {
    throw new Error(
      `${provider.name} error: ${response.status}`
    );
  }

  const data = await response.json();
  const content = data?.choices?.[0]?.message?.content;

  if (typeof content === "string") {
    return content;
  }

  if (Array.isArray(content)) {
    return content
      .map((part: { text?: string }) => part?.text ?? "")
      .join("");
  }

  throw new Error(
    `${provider.name} returned an empty response.`
  );
}

async function askAnthropic(
  provider: Provider,
  key: string,
  messages: ChatMessage[],
  system: string
): Promise<string> {
  const base = defaultBaseUrl(provider);

  if (!base) {
    throw new Error("Anthropic Base URL is missing.");
  }

  const model =
    provider.defaultModel ||
    provider.models.find(Boolean);

  if (!model) {
    throw new Error("No Claude model is configured.");
  }

  if (!key) {
    throw new Error("Anthropic API key is missing.");
  }

  const response = await fetch(`${base}/messages`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "x-api-key": key,
      "anthropic-version": "2023-06-01",
    },
    signal: AbortSignal.timeout(45000),
    body: JSON.stringify({
      model,
      system,
      messages: messages.map((message) => ({
        role: message.role,
        content: message.content,
      })),
      max_tokens: 2000,
      temperature: 0.2,
    }),
  });

  if (!response.ok) {
    throw new Error(
      `Anthropic error: ${response.status}`
    );
  }

  const data = await response.json();

  return Array.isArray(data.content)
    ? data.content
        .map((part: { text?: string }) => part?.text ?? "")
        .join("")
    : "";
}

async function askGeminiProvider(
  provider: Provider,
  key: string,
  messages: ChatMessage[],
  system: string
): Promise<string> {
  const model =
    provider.defaultModel ||
    provider.models.find(Boolean);

  if (!model) {
    throw new Error("No Gemini model is configured.");
  }

  if (!key) {
    throw new Error("Gemini API key is missing.");
  }

  const base = defaultBaseUrl(provider);

  if (!base) {
    throw new Error("Gemini Base URL is missing.");
  }

  const response = await fetch(
    `${base}/models/${encodeURIComponent(
      model
    )}:generateContent?key=${encodeURIComponent(key)}`,
    {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
      },
      signal: AbortSignal.timeout(45000),
      body: JSON.stringify({
        systemInstruction: {
          parts: [{ text: system }],
        },
        contents: messages.map((message) => ({
          role:
            message.role === "assistant"
              ? "model"
              : "user",
          parts: [{ text: message.content }],
        })),
        generationConfig: {
          temperature: 0.2,
          maxOutputTokens: 2000,
          responseMimeType: "application/json",
        },
      }),
    }
  );

  if (!response.ok) {
    throw new Error(
      `Gemini error: ${response.status}`
    );
  }

  const data = await response.json();

  return (
    data?.candidates?.[0]?.content?.parts
      ?.map((part: { text?: string }) => part?.text ?? "")
      .join("") ?? ""
  );
}

async function askConfiguredProvider(
  provider: Provider,
  key: string,
  messages: ChatMessage[],
  system: string
): Promise<string> {
  switch (provider.protocol) {
    case "openai":
    case "lmstudio":
      return askOpenAICompatible(
        provider,
        key,
        messages,
        system
      );

    case "anthropic":
      return askAnthropic(
        provider,
        key,
        messages,
        system
      );

    case "gemini":
      return askGeminiProvider(
        provider,
        key,
        messages,
        system
      );

    default:
      throw new Error(
        `Unsupported protocol for ${provider.name}.`
      );
  }
}

async function askLegacyLmStudio(
  messages: ChatMessage[],
  system: string
): Promise<string> {
  const base =
    (await getSetting("LMSTUDIO_URL")) ||
    "http://127.0.0.1:1234/v1";

  let model = await getSetting("LMSTUDIO_MODEL");

  if (!model) {
    const response = await fetch(`${base}/models`, {
      signal: AbortSignal.timeout(10000),
    });

    if (!response.ok) {
      throw new Error(
        `LM Studio models error: ${response.status}`
      );
    }

    const data = await response.json();
    model = data?.data?.[0]?.id;

    if (!model) {
      throw new Error("LM Studio: no model is loaded");
    }
  }

  const response = await fetch(
    `${base.replace(/\/+$/, "")}/chat/completions`,
    {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
      },
      signal: AbortSignal.timeout(45000),
      body: JSON.stringify({
        model,
        messages: [
          { role: "system", content: system },
          ...messages,
        ],
        temperature: 0.2,
        max_tokens: 2000,
        stream: false,
      }),
    }
  );

  if (!response.ok) {
    throw new Error(
      `LM Studio error: ${response.status}`
    );
  }

  const data = await response.json();

  return data?.choices?.[0]?.message?.content ?? "";
}

async function askLegacyGemini(
  messages: ChatMessage[],
  system: string
): Promise<string> {
  const key = await getSetting("GEMINI_API_KEY");

  if (!key) {
    throw new Error(
      "Gemini API key is not configured."
    );
  }

  const model =
    (await getSetting("GEMINI_MODEL")) ||
    "gemini-2.0-flash";

  return askGeminiProvider(
    {
      id: "gemini",
      name: "Gemini",
      protocol: "gemini",
      baseUrl: "",
      enabled: true,
      models: [model],
      defaultModel: model,
      keys: [],
    },
    key,
    messages,
    system
  );
}

async function askWithFallback(
  messages: ChatMessage[],
  system: string
): Promise<string> {
  const config = await readProviderConfig();

  if (config && config.providers.length > 0) {
    const enabledProviders = config.providers
      .filter((provider) => provider.enabled)
      .sort((a, b) => {
        if (a.id === config.defaultProviderId) return -1;
        if (b.id === config.defaultProviderId) return 1;
        return 0;
      });

    const failures: string[] = [];

    for (const provider of enabledProviders) {
      const keys = [...provider.keys]
        .filter(
          (key) =>
            key.enabled &&
            (key.value ||
              provider.protocol === "lmstudio")
        )
        .sort((a, b) => a.priority - b.priority);

      for (const key of keys) {
        try {
          return await askConfiguredProvider(
            provider,
            key.value,
            messages,
            system
          );
        } catch (error) {
          const reason =
            error instanceof Error
              ? error.message
              : "Unknown error";

          console.warn(
            `AI provider "${provider.name}" key "${key.label}" failed:`,
            reason
          );

          failures.push(
            `${provider.name}: ${reason}`
          );
        }
      }
    }

    throw new Error(
      failures.length
        ? "All configured AI providers failed. Check the provider settings and API keys."
        : "No enabled AI provider with an active API key is configured."
    );
  }

  const configuredProvider = (
    (await getSetting("BRAIN_PROVIDER")) || "gemini"
  )
    .trim()
    .toLowerCase();

  const primary =
    configuredProvider === "lmstudio"
      ? askLegacyLmStudio
      : askLegacyGemini;

  const fallback =
    configuredProvider === "lmstudio"
      ? askLegacyGemini
      : askLegacyLmStudio;

  try {
    return await primary(messages, system);
  } catch (primaryError) {
    console.warn(
      "Primary AI provider failed. Trying fallback provider.",
      primaryError instanceof Error
        ? primaryError.message
        : "Unknown error"
    );

    try {
      return await fallback(messages, system);
    } catch (fallbackError) {
      console.error(
        "Both AI providers failed.",
        fallbackError instanceof Error
          ? fallbackError.message
          : "Unknown error"
      );

      throw new Error(
        "MixGPT is temporarily unavailable. Please check the AI provider settings."
      );
    }
  }
}

export async function askBrain(
  messages: ChatMessage[],
  mixer: unknown,
  library: LibraryTrack[] = []
): Promise<BrainResult> {
  const system = buildSystemPrompt(mixer, library);
  const recent = messages.slice(-4);

  const text = await askWithFallback(
    recent,
    system
  );

  const result = parseBrainOutput(text);

  return ensureGenerationAction(result, messages);
}

// AI DJ Director

export type DJDirectorTrack = {
  id: string;
  title: string;
  bpm: number | null;
  genre: string | null;
  musicalKey: string | null;
  durationSec: number | null;
  analysisData?: TrackAnalysisData | null;
};

export type DJDirectorDecision = {
  trackId: string;
  transitionStyle:
    | "crossfade"
    | "bass_swap"
    | "filter_sweep"
    | "echo_out"
    | "fade";
  transitionSeconds: number;
  cuePoint: number;
  reason: string;
};

export async function askDJDirector(
  currentTrack: DJDirectorTrack,
  candidates: DJDirectorTrack[],
  style: string,
  liveMetrics: LiveAudioMetrics | null = null,
  playbackPosition: number | null = null,
  playbackDuration: number | null = null
): Promise<DJDirectorDecision> {
  if (candidates.length === 0) {
    throw new Error(
      "No candidate tracks available."
    );
  }

  const allowedStyles = [
    "crossfade",
    "bass_swap",
    "filter_sweep",
    "echo_out",
    "fade",
  ] as const;

  const system = `
You are the AI DJ Director for Galaxy Mix AI.

Choose the best next track from the supplied candidates.

Consider:
- Musical style and genre compatibility.
- BPM compatibility and musical key compatibility.
- Current and next track energy levels.
- The current deck's live RMS, energy, bass, mid, treble and transient estimates.
- Current playback position and remaining track duration.
- Analyzer energyPoints to understand energy progression.
- intro_candidate, build_candidate, drop_candidate,
  breakdown_candidate and outro_candidate sections.
- cuePoints as possible transition entry points.
- Smooth DJ flow and natural energy progression.

Live audio metrics are sampled from the active deck at the moment this decision request is made.

Energy and frequency-band values are relative estimates, not calibrated loudness values.

Transient is a rough RMS-rise estimate, not a confirmed beat detector.

Use these values as supporting context, not as absolute truth.

Analyzer sections are heuristic estimates, not guaranteed musical structure.

Do not treat low-confidence sections as certain drops or intros.

If analysisData is missing, use the available BPM, key, genre and duration metadata.

You MUST choose a track ID exactly as supplied.

Never invent a track ID.

Never choose the current track.

Choose only one candidate.

Return JSON only:
{
  "trackId": "candidate-id",
  "transitionStyle": "crossfade",
  "transitionSeconds": 8,
  "cuePoint": 0,
  "reason": "Short explanation"
}

Allowed transition styles:
crossfade, bass_swap, filter_sweep, echo_out, fade.

Transition seconds must be between 5 and 15.

Requested DJ style: ${style}
`;

  const userMessage: ChatMessage = {
    role: "user",
    content: JSON.stringify({
      currentTrack,
      candidates,
      liveAudioMetrics: liveMetrics,
      playbackPositionSec: playbackPosition,
      playbackDurationSec: playbackDuration,
    }),
  };

  const response = await askWithFallback(
    [userMessage],
    system
  );

  const cleaned = response
    .replace(/```json/gi, "")
    .replace(/```/g, "")
    .trim();

  const start = cleaned.indexOf("{");
  const end = cleaned.lastIndexOf("}");

  if (start === -1 || end <= start) {
    throw new Error(
      "AI DJ Director returned invalid JSON."
    );
  }

  let parsed: Record<string, unknown>;

  try {
    const value: unknown = JSON.parse(
      cleaned.slice(start, end + 1)
    );

    if (!isRecord(value)) {
      throw new Error("Invalid decision object.");
    }

    parsed = value;
  } catch {
    throw new Error(
      "AI DJ Director could not parse its decision."
    );
  }

  const selected = candidates.find(
    (track) => track.id === parsed.trackId
  );

  if (!selected) {
    throw new Error(
      "AI selected an invalid track ID."
    );
  }

  const requestedStyle = parsed.transitionStyle;

  const transitionStyle =
    typeof requestedStyle === "string" &&
    (allowedStyles as readonly string[]).includes(
      requestedStyle
    )
      ? (requestedStyle as (typeof allowedStyles)[number])
      : "crossfade";

  const seconds = Number(
    parsed.transitionSeconds
  );

  const availableCuePoints = (
    selected.analysisData?.cuePoints ?? []
  ).filter(
    (point) =>
      Number.isFinite(point) &&
      point >= 0 &&
      (selected.durationSec == null ||
        point < selected.durationSec)
  );

  const requestedCuePoint = Number(
    parsed.cuePoint
  );

  const cuePoint =
    availableCuePoints.length === 0
      ? 0
      : availableCuePoints.reduce(
          (best, point) =>
            Number.isFinite(requestedCuePoint) &&
            Math.abs(
              point - requestedCuePoint
            ) <
              Math.abs(
                best - requestedCuePoint
              )
              ? point
              : best,
          availableCuePoints[0]
        );

  return {
    trackId: selected.id,
    transitionStyle,
    transitionSeconds: Number.isFinite(seconds)
      ? Math.max(5, Math.min(15, seconds))
      : 8,
    cuePoint,
    reason:
      typeof parsed.reason === "string"
        ? parsed.reason.slice(0, 200)
        : "Selected for musical compatibility.",
  };
}
