import { GoogleGenAI } from "@google/genai";
import { getSetting } from "@/lib/settings";

export type ChatMessage = { role: "user" | "assistant"; content: string };

export type BrainResult = { reply: string; actions: unknown[] };

export type LibraryTrack = { title: string; bpm: number | null };

function buildSystemPrompt(mixer: unknown, library: LibraryTrack[]) {
  const libraryText =
    library.length === 0
      ? "The library is empty."
      : library
          .map((t) => `- "${t.title.slice(0, 80)}"${t.bpm ? ` (${Math.round(t.bpm)} BPM)` : ""}`)
          .join("\n");

  return `You are MixGPT, a Virtual AI DJ Assistant inside the Galaxy Mix AI app (by Galaxy Workers Music).
You control a two-deck DJ mixer. Keep replies short and friendly.

Ranges: EQ (low, mid, high) is -12 to +12 dB. Volume is 0 to 100. Crossfader is 0 (Deck A) to 100 (Deck B). Tempo is -16 to +16 percent.
Current mixer state: ${JSON.stringify(mixer)}

Library:
${libraryText}

Answer with ONLY a JSON object, no other text:
{"reply": "short message", "actions": [ ...zero or more actions... ]}

Allowed actions:
{"type":"eq","deck":"A"|"B"|"both","band":"low"|"mid"|"high","delta":number}   (or "value" for an exact dB)
{"type":"volume","deck":"A"|"B"|"both","delta":number}   (or "value" 0-100 for an exact level)
{"type":"crossfader","value":number}
{"type":"play"|"pause","deck":"A"|"B"|"both"}
{"type":"reset_eq","deck":"A"|"B"|"both"}
{"type":"load","deck":"A"|"B","query":"words from a title in the Library"}
{"type":"mix","to":"A"|"B","seconds":number,"style":"crossfade"|"cut"|"fade"|"bass_swap"|"filter_sweep"|"highpass_sweep"|"echo_out"|"backspin"|"brake"|"loop_roll"}   (DJ transition into that deck; "style" is optional and defaults to crossfade)
{"type":"filter","deck":"A"|"B"|"both","value":number}   (-100 closes a low-pass filter, +100 opens a high-pass filter, 0 is off)
{"type":"echo","deck":"A"|"B"|"both","value":number}   (echo amount 0-100)
{"type":"tempo","deck":"A"|"B"|"both","delta":number}   (speed change in percent, -16 to +16; use "value" for an exact amount)
{"type":"sync","deck":"A"|"B"}   (match this deck's BPM to the other deck)
{"type":"cue_set","deck":"A"|"B"}   (remember the current position)
{"type":"cue_go","deck":"A"|"B"}   (jump to the remembered position)
{"type":"loop","deck":"A"|"B","beats":1|2|4|8}
{"type":"loop_off","deck":"A"|"B"}
{"type":"generate","genre":"house"|"techno"|"hiphop"|"trap"|"dnb"|"reggaeton"|"baila"|"pop"|"lofi"|"edm","mood":"energetic"|"dark"|"happy"|"chill"|"aggressive"|"dreamy","bpm":number,"bars":number,"key":"A minor","energy":number,"count":number,"melody":boolean}   (creates brand new beats with the built-in beat maker and adds them to the Library. Everything except genre is optional: energy 1-10, count 1-10 different tracks, bpm 60-200, bars 8-64, melody false means drums and bass only. Choose genre, mood and energy from the description the user gives.)
When the user asks you to create, make or generate a beat, track or music, use "generate" and pick the closest genre.

Rules: only load tracks that exist in the Library. If nothing matches, say so and use no actions.
Example: "Drop the bass" -> {"reply":"Dropping the bass!","actions":[{"type":"eq","deck":"both","band":"low","delta":6}]}
If the user only chats or asks a question, use "actions": [].`;
}

function parseBrainOutput(text: string): BrainResult {
  try {
    const cleaned = text.replace(/```json|```/g, "").trim();
    const start = cleaned.indexOf("{");
    const end = cleaned.lastIndexOf("}");
    if (start !== -1 && end > start) {
      const obj = JSON.parse(cleaned.slice(start, end + 1));
      return {
        reply: typeof obj.reply === "string" ? obj.reply : "Done!",
        actions: Array.isArray(obj.actions) ? obj.actions : [],
      };
    }
  } catch {
    // If the JSON is broken we fall back to plain text below
  }
  return { reply: text.trim() || "Sorry, I could not understand that.", actions: [] };
}

async function askLmStudio(messages: ChatMessage[], system: string) {
  const base = (await getSetting("LMSTUDIO_URL")) || "http://localhost:1234/v1";
  let model = await getSetting("LMSTUDIO_MODEL");

  if (!model) {
    const r = await fetch(`${base}/models`);
    const data = await r.json();
    model = data?.data?.[0]?.id;
    if (!model) throw new Error("LM Studio: no model is loaded");
  }

  const res = await fetch(`${base}/chat/completions`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      model,
      messages: [{ role: "system", content: system }, ...messages],
      temperature: 0.2,
      max_tokens: 300,
    }),
  });
  if (!res.ok) throw new Error(`LM Studio error ${res.status}: ${await res.text()}`);
  const data = await res.json();
  return (data.choices?.[0]?.message?.content ?? "") as string;
}

async function askGemini(messages: ChatMessage[], system: string) {
  const apiKey = await getSetting("GEMINI_API_KEY");
  if (!apiKey) throw new Error("GEMINI_API_KEY is not set (add it in /admin)");

  const ai = new GoogleGenAI({ apiKey });
  const response = await ai.models.generateContent({
    model: (await getSetting("GEMINI_MODEL")) || "gemini-3.5-flash",
    contents: messages.map((m) => ({
      role: m.role === "assistant" ? "model" : "user",
      parts: [{ text: m.content }],
    })),
    config: { systemInstruction: system, responseMimeType: "application/json" },
  });
  return response.text ?? "";
}

async function withRetry<T>(fn: () => Promise<T>, tries = 3): Promise<T> {
  let lastError: unknown;
  for (let i = 0; i < tries; i++) {
    try {
      return await fn();
    } catch (e) {
      lastError = e;
      await new Promise((r) => setTimeout(r, 800 * (i + 1)));
    }
  }
  throw lastError;
}

// BRAIN_PROVIDER (Admin dashboard, or .env.local) decides which AI answers: "gemini" (default) or "lmstudio"
export async function askBrain(
  messages: ChatMessage[],
  mixer: unknown,
  library: LibraryTrack[] = []
): Promise<BrainResult> {
  const system = buildSystemPrompt(mixer, library);
  const recent = messages.slice(-4);
  const provider = ((await getSetting("BRAIN_PROVIDER")) || "gemini").trim().toLowerCase();

  const text = await withRetry(() =>
    provider === "lmstudio" ? askLmStudio(recent, system) : askGemini(recent, system)
  );
  return parseBrainOutput(text);
}

