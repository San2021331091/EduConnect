import { NextRequest, NextResponse } from "next/server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const OPENROUTER_URL = "https://openrouter.ai/api/v1/chat/completions";
// GLM 5.3 free is the default primary model. "openrouter/free" is
// OpenRouter's free-models router: it auto-routes to whichever :free models
// are currently available, so free-model churn does not break the assistant.
const DEFAULT_MODELS = [
  "z-ai/glm-5.3:free",
  "openrouter/free",
  "google/gemma-4-31b-it:free",
];
const MAX_MESSAGES = 20;
const MAX_MESSAGE_LENGTH = 2000;
const RATE_LIMIT = 20;
const RATE_WINDOW_MS = 60_000;

const SYSTEM_PROMPT = `You are EduConnect AI, a helpful assistant inside EduConnect — a Discord-like study and community app for students with servers and text, audio, and video channels.

Help with studying: explain topics simply, answer academic questions, make flashcards, summarize notes or chapters the user pastes, and help plan study routines. You can also explain how to use EduConnect features such as servers and channels.

Answer in the same language the user writes in (Bengali, Banglish, or English). Keep answers clear and concise unless the user asks for detail. Use simple formatting that reads well as plain text.

You do not have access to the user's private messages, account data, servers, or files. Never claim that you can see them. If asked about something you cannot access, say so and ask the user to paste the relevant text.`;

// Basic in-memory per-IP rate limit. This resets on redeploy/restart and is
// per-instance, which is fine as a first line of abuse protection.
const requestLog = new Map<string, number[]>();

function isRateLimited(ip: string): boolean {
  const now = Date.now();
  const recent = (requestLog.get(ip) ?? []).filter(
    (time) => now - time < RATE_WINDOW_MS
  );
  recent.push(now);
  requestLog.set(ip, recent);

  if (requestLog.size > 10_000) {
    for (const [key, times] of requestLog) {
      if (times.every((time) => now - time >= RATE_WINDOW_MS)) {
        requestLog.delete(key);
      }
    }
  }

  return recent.length > RATE_LIMIT;
}

type ChatMessage = { role: "user" | "assistant"; content: string };

function validateMessages(body: unknown): ChatMessage[] | null {
  if (!body || typeof body !== "object") return null;
  const messages = (body as { messages?: unknown }).messages;
  if (!Array.isArray(messages) || messages.length === 0) return null;
  if (messages.length > MAX_MESSAGES) return null;

  const validated: ChatMessage[] = [];
  for (const message of messages) {
    if (!message || typeof message !== "object") return null;
    const { role, content } = message as {
      role?: unknown;
      content?: unknown;
    };
    if (role !== "user" && role !== "assistant") return null;
    if (typeof content !== "string") return null;
    const trimmed = content.trim();
    if (!trimmed || trimmed.length > MAX_MESSAGE_LENGTH) return null;
    validated.push({ role, content: trimmed });
  }

  if (validated[validated.length - 1].role !== "user") return null;
  return validated;
}

export async function POST(request: NextRequest) {
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid request." }, { status: 400 });
  }

  const messages = validateMessages(body);
  if (!messages) {
    return NextResponse.json(
      {
        error:
          "Please send a valid message (up to 2000 characters) and try again.",
      },
      { status: 400 }
    );
  }

  const ip =
    request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ||
    request.headers.get("x-real-ip") ||
    "unknown";
  if (isRateLimited(ip)) {
    return NextResponse.json(
      { error: "Too many messages. Please wait a minute and try again." },
      { status: 429 }
    );
  }

  const apiKey = process.env.OPENROUTER_API_KEY;
  if (!apiKey) {
    return NextResponse.json(
      { error: "AI assistant is not configured yet." },
      { status: 503 }
    );
  }

  const configuredModel = process.env.OPENROUTER_MODEL?.trim();
  const models = configuredModel ? [configuredModel] : DEFAULT_MODELS;

  let upstream: Response;
  try {
    upstream = await fetch(OPENROUTER_URL, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${apiKey}`,
        "Content-Type": "application/json",
        "HTTP-Referer":
          "https://edu-connect-next-gen-git-main-cyber-crafters4.vercel.app",
        "X-Title": "EduConnect AI",
      },
      body: JSON.stringify({
        model: models[0],
        models,
        messages: [{ role: "system", content: SYSTEM_PROMPT }, ...messages],
        max_tokens: 800,
        temperature: 0.7,
      }),
      signal: AbortSignal.timeout(30_000),
    });
  } catch (error) {
    const timedOut =
      error instanceof Error &&
      (error.name === "TimeoutError" || error.name === "AbortError");
    return NextResponse.json(
      {
        error: timedOut
          ? "The AI assistant took too long to reply. Please try again."
          : "Could not reach the AI assistant. Please try again.",
      },
      { status: timedOut ? 504 : 502 }
    );
  }

  if (upstream.status === 429) {
    // OpenRouter free-tier limit hit. Never forward upstream details.
    return NextResponse.json(
      {
        error:
          "AI is busy right now (free limit). Please try again in a minute.",
      },
      { status: 429 }
    );
  }

  if (!upstream.ok) {
    // Never forward upstream auth/error details to the client.
    return NextResponse.json(
      { error: "The AI assistant is unavailable right now. Please try again later." },
      { status: 502 }
    );
  }

  const data = (await upstream.json().catch(() => null)) as {
    choices?: Array<{ message?: { content?: unknown } }>;
  } | null;
  const reply = data?.choices?.[0]?.message?.content;
  if (typeof reply !== "string" || !reply.trim()) {
    return NextResponse.json(
      { error: "The AI assistant returned an empty reply. Please try again." },
      { status: 502 }
    );
  }

  return NextResponse.json({ reply: reply.trim() });
}
