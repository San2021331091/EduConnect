"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import { ArrowUp, Sparkles, SquarePen, X } from "lucide-react";

type ChatMessage = {
  role: "user" | "assistant";
  content: string;
};

const SUGGESTIONS = [
  "Explain a topic to me simply",
  "Make flashcards from my notes",
  "Summarize a chapter for me",
  "আমাকে পড়া বুঝিয়ে দাও",
];

/**
 * Minimal, safe markdown renderer for assistant replies.
 * Builds React nodes only — model output is never injected as raw HTML.
 * Supports headings, bold/italic/strikethrough, inline + fenced code,
 * links, lists, blockquotes, tables, and horizontal rules.
 */
const INLINE_PATTERN =
  /(`[^`\n]+`)|(\*\*[^*]+?\*\*)|(__[^_]+?__)|(~~[^~]+?~~)|(\[[^\]\n]+\]\([^)\s]+\))|(\*[^*\n]+?\*)|(_[^_\n]+?_)/g;

const renderInline = (text: string, keyPrefix: string): ReactNode[] => {
  const nodes: ReactNode[] = [];
  let lastIndex = 0;
  let match: RegExpExecArray | null;
  // Fresh regex per call: renderInline recurses for nested formatting,
  // and a shared global regex would corrupt the outer loop's lastIndex.
  const pattern = new RegExp(INLINE_PATTERN.source, "g");

  while ((match = pattern.exec(text)) !== null) {
    if (match.index > lastIndex) {
      nodes.push(text.slice(lastIndex, match.index));
    }
    const token = match[0];
    const key = `${keyPrefix}-${match.index}`;

    if (match[1]) {
      nodes.push(
        <code
          key={key}
          className="rounded-md bg-zinc-800 px-1.5 py-0.5 font-mono text-[13px] text-zinc-100"
        >
          {token.slice(1, -1)}
        </code>
      );
    } else if (match[2] || match[3]) {
      nodes.push(
        <strong key={key} className="font-semibold text-white">
          {renderInline(token.slice(2, -2), key)}
        </strong>
      );
    } else if (match[4]) {
      nodes.push(<del key={key}>{renderInline(token.slice(2, -2), key)}</del>);
    } else if (match[5]) {
      const linkMatch = token.match(/^\[([^\]]+)\]\(([^)\s]+)\)$/);
      const label = linkMatch?.[1] ?? token;
      const href = linkMatch?.[2] ?? "";
      if (/^(https?:\/\/|mailto:)/i.test(href)) {
        nodes.push(
          <a
            key={key}
            href={href}
            target="_blank"
            rel="noopener noreferrer"
            className="font-medium text-sky-400 underline decoration-sky-400/40 underline-offset-2 hover:text-sky-300"
          >
            {renderInline(label, key)}
          </a>
        );
      } else {
        nodes.push(renderInline(label, key));
      }
    } else {
      nodes.push(<em key={key}>{renderInline(token.slice(1, -1), key)}</em>);
    }
    lastIndex = match.index + token.length;
  }

  if (lastIndex < text.length) nodes.push(text.slice(lastIndex));
  return nodes;
};

const splitTableRow = (line: string): string[] =>
  line
    .trim()
    .replace(/^\|/, "")
    .replace(/\|$/, "")
    .split("|")
    .map((cell) => cell.trim());

const isTableSeparator = (line: string): boolean =>
  /^\|?[\s:|-]+\|?$/.test(line.trim()) && line.includes("-");

const MarkdownContent = ({ content }: { content: string }) => {
  const lines = content.replace(/\r\n/g, "\n").split("\n");
  const blocks: ReactNode[] = [];
  let i = 0;

  while (i < lines.length) {
    const line = lines[i];
    const key = `block-${i}`;

    if (!line.trim()) {
      i += 1;
      continue;
    }

    // Fenced code block
    if (/^\s*```/.test(line)) {
      const codeLines: string[] = [];
      i += 1;
      while (i < lines.length && !/^\s*```/.test(lines[i])) {
        codeLines.push(lines[i]);
        i += 1;
      }
      i += 1; // closing fence (or EOF)
      blocks.push(
        <pre
          key={key}
          className="max-w-full overflow-x-auto rounded-xl border border-zinc-800 bg-zinc-900 px-3.5 py-3"
        >
          <code className="font-mono text-[13px] leading-6 whitespace-pre text-zinc-100">
            {codeLines.join("\n")}
          </code>
        </pre>
      );
      continue;
    }

    // Heading
    const heading = line.match(/^(#{1,6})\s+(.*)$/);
    if (heading) {
      const level = heading[1].length;
      const className =
        level === 1
          ? "text-xl font-semibold tracking-tight text-white"
          : level === 2
            ? "text-lg font-semibold tracking-tight text-white"
            : "text-base font-semibold text-white";
      const children = renderInline(heading[2].trim(), key);
      blocks.push(
        level === 1 ? (
          <h3 key={key} className={className}>{children}</h3>
        ) : level === 2 ? (
          <h4 key={key} className={className}>{children}</h4>
        ) : (
          <h5 key={key} className={className}>{children}</h5>
        )
      );
      i += 1;
      continue;
    }

    // Horizontal rule
    if (/^\s*(-{3,}|\*{3,}|_{3,})\s*$/.test(line)) {
      blocks.push(<hr key={key} className="border-zinc-800" />);
      i += 1;
      continue;
    }

    // Table
    if (line.includes("|") && i + 1 < lines.length && isTableSeparator(lines[i + 1])) {
      const header = splitTableRow(line);
      i += 2;
      const rows: string[][] = [];
      while (i < lines.length && lines[i].trim() && lines[i].includes("|")) {
        rows.push(splitTableRow(lines[i]));
        i += 1;
      }
      blocks.push(
        <div key={key} className="max-w-full overflow-x-auto rounded-xl border border-zinc-800">
          <table className="w-full border-collapse text-left text-sm leading-6">
            <thead>
              <tr className="bg-zinc-900">
                {header.map((cell, cellIndex) => (
                  <th
                    key={cellIndex}
                    className="border-b border-zinc-800 px-3 py-2 font-semibold whitespace-nowrap text-white"
                  >
                    {renderInline(cell, `${key}-h-${cellIndex}`)}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {rows.map((row, rowIndex) => (
                <tr key={rowIndex} className="border-b border-zinc-800/60 last:border-0">
                  {row.map((cell, cellIndex) => (
                    <td key={cellIndex} className="px-3 py-2 align-top">
                      {renderInline(cell, `${key}-${rowIndex}-${cellIndex}`)}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      );
      continue;
    }

    // Blockquote
    if (/^\s*>/.test(line)) {
      const quoteLines: string[] = [];
      while (i < lines.length && /^\s*>/.test(lines[i])) {
        quoteLines.push(lines[i].replace(/^\s*>\s?/, ""));
        i += 1;
      }
      blocks.push(
        <blockquote
          key={key}
          className="border-l-2 border-zinc-700 pl-3 text-zinc-300 italic"
        >
          {quoteLines.map((quoteLine, quoteIndex) => (
            <span key={quoteIndex}>
              {quoteIndex > 0 && <br />}
              {renderInline(quoteLine, `${key}-${quoteIndex}`)}
            </span>
          ))}
        </blockquote>
      );
      continue;
    }

    // List (bullet or numbered, flat with indent levels)
    const listItemPattern = /^(\s*)(?:[-*+]|\d+[.)])\s+(.*)$/;
    if (listItemPattern.test(line)) {
      const ordered = /^\s*\d+[.)]\s+/.test(line);
      const items: { indent: number; text: string }[] = [];
      while (i < lines.length) {
        const item = lines[i].match(listItemPattern);
        if (!item) break;
        items.push({
          indent: Math.floor(item[1].length / 2),
          text: item[2].replace(/^\[[ xX]\]\s+/, ""),
        });
        i += 1;
      }
      const ListTag = ordered ? "ol" : "ul";
      blocks.push(
        <ListTag
          key={key}
          className={`space-y-1.5 pl-5 ${ordered ? "list-decimal" : "list-disc"} marker:text-zinc-500`}
        >
          {items.map((item, itemIndex) => (
            <li
              key={itemIndex}
              className="pl-1"
              style={item.indent ? { marginLeft: `${item.indent * 16}px` } : undefined}
            >
              {renderInline(item.text, `${key}-${itemIndex}`)}
            </li>
          ))}
        </ListTag>
      );
      continue;
    }

    // Paragraph (until blank line or another block starts)
    const paragraphLines: string[] = [];
    while (i < lines.length && lines[i].trim()) {
      const current = lines[i];
      if (
        paragraphLines.length > 0 &&
        (/^\s*```/.test(current) ||
          /^#{1,6}\s+/.test(current) ||
          /^\s*>/.test(current) ||
          listItemPattern.test(current) ||
          (current.includes("|") &&
            i + 1 < lines.length &&
            isTableSeparator(lines[i + 1])))
      ) {
        break;
      }
      paragraphLines.push(current.trim());
      i += 1;
    }
    blocks.push(
      <p key={key}>
        {paragraphLines.map((paragraphLine, lineIndex) => (
          <span key={lineIndex}>
            {lineIndex > 0 && <br />}
            {renderInline(paragraphLine, `${key}-${lineIndex}`)}
          </span>
        ))}
      </p>
    );
  }

  return (
    <div className="min-w-0 space-y-3 break-words [overflow-wrap:anywhere]">
      {blocks}
    </div>
  );
};

const ChatBotWidget = () => {
  const [open, setOpen] = useState(false);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [input, setInput] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const scrollRef = useRef<HTMLDivElement>(null);
  const textareaRef = useRef<HTMLTextAreaElement>(null);

  useEffect(() => {
    if (open) textareaRef.current?.focus();
  }, [open]);

  useEffect(() => {
    const el = scrollRef.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [messages, loading, open]);

  const resizeTextarea = () => {
    const el = textareaRef.current;
    if (!el) return;
    el.style.height = "auto";
    el.style.height = `${Math.min(el.scrollHeight, 160)}px`;
  };

  const send = async (rawText: string) => {
    const text = rawText.trim();
    if (!text || loading) return;

    const nextMessages: ChatMessage[] = [
      ...messages,
      { role: "user", content: text },
    ];
    setMessages(nextMessages);
    setInput("");
    setError(null);
    setLoading(true);
    requestAnimationFrame(resizeTextarea);

    try {
      const res = await fetch("/api/ai-chat", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ messages: nextMessages.slice(-10) }),
      });
      const data = (await res.json().catch(() => null)) as {
        reply?: string;
        error?: string;
      } | null;

      if (!res.ok || !data?.reply) {
        setError(
          data?.error ||
            "Something went wrong. Please try again in a moment."
        );
        return;
      }

      setMessages((prev) => [
        ...prev,
        { role: "assistant", content: data.reply as string },
      ]);
    } catch {
      setError("Could not reach the AI assistant. Check your connection and try again.");
    } finally {
      setLoading(false);
      textareaRef.current?.focus();
    }
  };

  const newChat = () => {
    setMessages([]);
    setInput("");
    setError(null);
    textareaRef.current?.focus();
  };

  return (
    <>
      {/* Floating launcher — sits above the channel message input */}
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-label={open ? "Close EduConnect AI assistant" : "Open EduConnect AI assistant"}
        className="fixed right-4 bottom-24 z-50 flex size-12 items-center justify-center rounded-full bg-white text-zinc-950 shadow-lg shadow-black/40 transition hover:scale-105 hover:bg-zinc-200 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white sm:right-6"
        style={{ marginBottom: "env(safe-area-inset-bottom)" }}
      >
        {open ? <X className="size-5" /> : <Sparkles className="size-5" />}
      </button>

      {open && (
        <div
          role="dialog"
          aria-label="EduConnect AI assistant"
          className="fixed inset-0 z-50 flex animate-in flex-col bg-zinc-950 text-zinc-100 fade-in slide-in-from-bottom-4 duration-200 sm:inset-auto sm:right-6 sm:bottom-40 sm:h-[78dvh] sm:max-h-[760px] sm:w-[460px] sm:max-w-[calc(100vw-3rem)] sm:rounded-3xl sm:border sm:border-zinc-800 sm:shadow-2xl sm:shadow-black/60"
        >
          {/* Header */}
          <div className="flex items-center gap-3 border-b border-zinc-800/80 px-4 py-3">
            <div className="flex size-9 shrink-0 items-center justify-center rounded-full bg-zinc-800">
              <Sparkles className="size-4.5" />
            </div>
            <div className="min-w-0 flex-1 leading-tight">
              <p className="truncate text-[15px] font-semibold">EduConnect AI</p>
              <p className="truncate text-xs text-zinc-400">AI Assistant</p>
            </div>
            <button
              type="button"
              onClick={newChat}
              aria-label="New chat"
              title="New chat"
              className="flex size-10 items-center justify-center rounded-full text-zinc-300 transition hover:bg-zinc-800 hover:text-white"
            >
              <SquarePen className="size-5" />
            </button>
            <button
              type="button"
              onClick={() => setOpen(false)}
              aria-label="Close chat"
              title="Close"
              className="flex size-10 items-center justify-center rounded-full text-zinc-300 transition hover:bg-zinc-800 hover:text-white"
            >
              <X className="size-5" />
            </button>
          </div>

          {/* Messages */}
          <div ref={scrollRef} className="min-h-0 flex-1 overflow-y-auto px-4 py-5 sm:px-5">
            {messages.length === 0 && !loading ? (
              <div className="flex h-full flex-col items-center justify-center gap-6 text-center">
                <div>
                  <div className="mx-auto mb-4 flex size-12 items-center justify-center rounded-full bg-zinc-800">
                    <Sparkles className="size-6" />
                  </div>
                  <h2 className="text-2xl font-semibold tracking-tight">
                    How can I help you today?
                  </h2>
                  <p className="mt-2 text-sm text-zinc-400">
                    Ask about your studies, or pick a suggestion below.
                  </p>
                </div>
                <div className="flex max-w-sm flex-wrap justify-center gap-2">
                  {SUGGESTIONS.map((suggestion) => (
                    <button
                      key={suggestion}
                      type="button"
                      onClick={() => send(suggestion)}
                      className="rounded-full border border-zinc-700/80 px-3.5 py-2 text-sm text-zinc-200 transition hover:border-zinc-500 hover:bg-zinc-800"
                    >
                      {suggestion}
                    </button>
                  ))}
                </div>
              </div>
            ) : (
              <div className="flex flex-col gap-6">
                {messages.map((message, index) =>
                  message.role === "user" ? (
                    <div key={index} className="flex justify-end">
                      <div className="max-w-[85%] rounded-3xl bg-zinc-800 px-4 py-2.5 text-[15px] leading-6 whitespace-pre-wrap break-words">
                        {message.content}
                      </div>
                    </div>
                  ) : (
                    <div key={index} className="flex gap-3">
                      <div className="mt-0.5 flex size-7 shrink-0 items-center justify-center rounded-full bg-zinc-800">
                        <Sparkles className="size-3.5" />
                      </div>
                      <div className="min-w-0 flex-1 pt-0.5 text-[15px] leading-7 text-zinc-100">
                        <MarkdownContent content={message.content} />
                      </div>
                    </div>
                  )
                )}

                {loading && (
                  <div className="flex gap-3" aria-label="AI is typing">
                    <div className="mt-0.5 flex size-7 shrink-0 items-center justify-center rounded-full bg-zinc-800">
                      <Sparkles className="size-3.5" />
                    </div>
                    <div className="flex items-center gap-1.5 pt-2.5">
                      <span className="size-2 animate-bounce rounded-full bg-zinc-400 [animation-delay:0ms]" />
                      <span className="size-2 animate-bounce rounded-full bg-zinc-400 [animation-delay:150ms]" />
                      <span className="size-2 animate-bounce rounded-full bg-zinc-400 [animation-delay:300ms]" />
                    </div>
                  </div>
                )}
              </div>
            )}

            {error && (
              <div
                role="alert"
                className="mt-6 rounded-2xl border border-red-500/30 bg-red-500/10 px-4 py-3 text-sm leading-6 text-red-200"
              >
                {error}
              </div>
            )}
          </div>

          {/* Composer */}
          <div
            className="px-3 pt-1 sm:px-4"
            style={{ paddingBottom: "max(0.75rem, env(safe-area-inset-bottom))" }}
          >
            <div className="flex items-end gap-2 rounded-[28px] border border-zinc-700/70 bg-zinc-900 py-2 pr-2 pl-4 transition focus-within:border-zinc-500">
              <textarea
                ref={textareaRef}
                value={input}
                rows={1}
                maxLength={2000}
                onChange={(e) => {
                  setInput(e.target.value);
                  resizeTextarea();
                }}
                onKeyDown={(e) => {
                  if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
                    e.preventDefault();
                    send(input);
                  }
                }}
                placeholder="Message EduConnect AI…"
                aria-label="Message EduConnect AI"
                className="max-h-40 min-w-0 flex-1 resize-none bg-transparent py-1.5 text-base leading-6 text-zinc-100 outline-none placeholder:text-zinc-500 sm:text-[15px]"
              />
              <button
                type="button"
                onClick={() => send(input)}
                disabled={loading || !input.trim()}
                aria-label="Send message"
                className="flex size-9 shrink-0 items-center justify-center rounded-full bg-white text-zinc-950 transition enabled:hover:bg-zinc-200 disabled:bg-zinc-700 disabled:text-zinc-400"
              >
                <ArrowUp className="size-5" />
              </button>
            </div>
            <p className="px-2 pt-2 text-center text-[11px] text-zinc-500">
              EduConnect AI can make mistakes. Check important information.
            </p>
          </div>
        </div>
      )}
    </>
  );
};

export default ChatBotWidget;
