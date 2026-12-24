import { NextRequest, NextResponse } from "next/server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const GATEWAY_URL = "https://ai-gateway.vercel.sh/v1/chat/completions";
const DEFAULT_MODEL = "google/gemini-2.5-flash";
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

  const apiKey = process.env.AI_GATEWAY_API_KEY;
  if (!apiKey) {
    return NextResponse.json(
      { error: "AI assistant is not configured yet." },
      { status: 503 }
    );
  }

  const model = process.env.AI_GATEWAY_MODEL || DEFAULT_MODEL;

  let upstream: Response;
  try {
    upstream = await fetch(GATEWAY_URL, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${apiKey}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        model,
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
