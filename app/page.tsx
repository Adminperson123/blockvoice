"use client";

// The whole UI lives in this file: a chat that streams from /api/chat and
// shows a "Tool used" line whenever Claude calls a tool.

import { useEffect, useRef, useState } from "react";
// Type only. Never import code from lib/claude in a client file.
import type { ChatEvent } from "@/lib/claude";

type Part =
  | { kind: "text"; text: string }
  | { kind: "tool"; name: string; input: unknown; result?: string; isError?: boolean };

type Message = { id: number; role: "user" | "assistant"; parts: Part[] };

type ServerEvent = ChatEvent | { type: "error"; message: string } | { type: "done" };

// Must match PASSCODE_HEADER in lib/guard.ts.
const PASSCODE_HEADER = "x-demo-passcode";
const PASSCODE_KEY = "demo-passcode";

const SUGGESTIONS = [
  "What time is it in Tokyo right now?",
  "Give me three app ideas I could build in two hours.",
  "Explain what you can do in two sentences.",
];

function addEvent(parts: Part[], event: ChatEvent): Part[] {
  const next = [...parts];
  const last = next[next.length - 1];
  if (event.type === "text") {
    if (last?.kind === "text") next[next.length - 1] = { kind: "text", text: last.text + event.text };
    else next.push({ kind: "text", text: event.text });
  } else if (event.type === "tool") {
    const { type: _type, ...call } = event;
    next.push({ kind: "tool", ...call });
  } else if (event.type === "retry") {
    // The server is running the turn again: take back the text it had streamed.
    let drop = event.drop;
    while (drop > 0 && next.length > 0) {
      const tail = next[next.length - 1];
      if (tail.kind !== "text") break;
      if (tail.text.length > drop) {
        next[next.length - 1] = { kind: "text", text: tail.text.slice(0, -drop) };
        drop = 0;
      } else {
        drop -= tail.text.length;
        next.pop();
      }
    }
  }
  return next;
}

function plainText(message: Message): string {
  return message.parts
    .map((part) => (part.kind === "text" ? part.text : ""))
    .join("")
    .trim();
}

export default function Home() {
  const [messages, setMessages] = useState<Message[]>([]);
  const [input, setInput] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // The passcode field shows only after the server asks for one (a 401).
  const [passcode, setPasscode] = useState("");
  const [askPasscode, setAskPasscode] = useState(false);
  const nextId = useRef(1);
  const abortRef = useRef<AbortController | null>(null);
  const endRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    endRef.current?.scrollIntoView({ block: "end" });
  }, [messages, busy, error]);

  useEffect(() => {
    setPasscode(sessionStorage.getItem(PASSCODE_KEY) ?? "");
  }, []);

  function savePasscode(value: string) {
    setPasscode(value);
    sessionStorage.setItem(PASSCODE_KEY, value); // kept for this browser tab only
  }

  function handle(event: ServerEvent) {
    if (event.type === "done") return;
    if (event.type === "error") return setError(event.message);
    if (event.type === "refusal") return setError("Claude declined to answer that. Try rephrasing it.");
    if (event.type === "truncated") return setError("The reply hit the length limit. Ask for the rest.");
    setMessages((current) => {
      const last = current[current.length - 1];
      if (!last || last.role !== "assistant") return current;
      return [...current.slice(0, -1), { ...last, parts: addEvent(last.parts, event) }];
    });
  }

  async function send(text: string) {
    const content = text.trim();
    if (!content || busy) return;

    const user: Message = { id: nextId.current++, role: "user", parts: [{ kind: "text", text: content }] };
    const reply: Message = { id: nextId.current++, role: "assistant", parts: [] };
    const history = [...messages, user];
    setMessages([...history, reply]);
    setInput("");
    setError(null);
    setBusy(true);

    const controller = new AbortController();
    abortRef.current = controller;
    try {
      const response = await fetch("/api/chat", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          ...(passcode ? { [PASSCODE_HEADER]: passcode } : {}),
        },
        body: JSON.stringify({
          messages: history
            // The server takes at most 8,000 characters per message.
            .map((message) => ({ role: message.role, content: plainText(message).slice(0, 8000) }))
            .filter((message) => message.content),
        }),
        signal: controller.signal,
      });
      if (!response.ok || !response.body) {
        // Nothing was sent to Claude: take the message back out and return it to the box.
        setMessages(messages);
        setInput(content);
        if (response.status === 401) {
          setAskPasscode(true);
          setError(
            passcode
              ? "That passcode is not right. Fix it below, then send again."
              : "This demo needs a passcode. Enter it below, then send again.",
          );
          return;
        }
        const data = await response.json().catch(() => null);
        throw new Error(data?.error ?? `The request failed (${response.status})`);
      }

      // The reply arrives as JSON lines. Read them as they come in.
      const reader = response.body.getReader();
      const decoder = new TextDecoder();
      let buffer = "";
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });
        const lines = buffer.split("\n");
        buffer = lines.pop() ?? "";
        for (const line of lines) {
          if (line.trim()) handle(JSON.parse(line) as ServerEvent);
        }
      }
    } catch (caught) {
      if (!controller.signal.aborted) {
        setError(caught instanceof Error ? caught.message : "Something went wrong");
      }
    } finally {
      abortRef.current = null;
      setBusy(false);
      // Drop the reply bubble if nothing arrived.
      setMessages((current) => current.filter((m) => m.role === "user" || m.parts.length > 0));
    }
  }

  const last = messages[messages.length - 1];
  const lastPart = last?.parts[last.parts.length - 1];
  const waiting = busy && last?.role === "assistant" && lastPart?.kind !== "text";

  return (
    <div className="mx-auto flex min-h-dvh w-full max-w-2xl flex-col px-4">
      <header className="border-b border-stone-200 py-5">
        <div className="flex items-center justify-between gap-3">
          <h1 className="text-lg font-semibold tracking-tight">Build event starter</h1>
          {messages.length > 0 && !busy ? (
            <button
              type="button"
              onClick={() => {
                setMessages([]);
                setError(null);
              }}
              className="rounded-md px-2 py-1 text-sm font-medium text-stone-600 underline-offset-4 hover:text-stone-900 hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-stone-900"
            >
              New chat
            </button>
          ) : null}
        </div>
        <p className="mt-1 text-sm text-stone-600">
          Streaming chat with Claude and one example tool. Ask for the time to see the tool run.
        </p>
      </header>

      <main className="flex-1 py-6" aria-live="polite">
        {messages.length === 0 ? (
          <div className="space-y-3">
            <p className="text-sm font-medium text-stone-700">Try one of these</p>
            <ul className="space-y-2">
              {SUGGESTIONS.map((suggestion) => (
                <li key={suggestion}>
                  <button
                    type="button"
                    onClick={() => send(suggestion)}
                    className="min-h-11 w-full rounded-lg border border-stone-300 bg-white px-4 py-2.5 text-left text-[15px] text-stone-800 transition-colors hover:border-stone-500 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-stone-900"
                  >
                    {suggestion}
                  </button>
                </li>
              ))}
            </ul>
          </div>
        ) : (
          <ol className="space-y-5">
            {messages.map((message) =>
              message.role === "user" ? (
                <li key={message.id} className="flex justify-end">
                  <p className="max-w-[85%] rounded-2xl rounded-br-md bg-stone-900 px-4 py-2.5 text-[15px] leading-relaxed whitespace-pre-wrap text-white [overflow-wrap:anywhere]">
                    {plainText(message)}
                  </p>
                </li>
              ) : (
                <li key={message.id} className="space-y-3">
                  {message.parts.map((part, index) =>
                    part.kind === "text" ? (
                      <p
                        key={index}
                        className="text-[15px] leading-relaxed whitespace-pre-wrap text-stone-900 [overflow-wrap:anywhere]"
                      >
                        {part.text}
                      </p>
                    ) : (
                      <ToolLine key={index} part={part} />
                    ),
                  )}
                  {waiting && message === last ? (
                    <p className="animate-pulse text-sm text-stone-500">Thinking</p>
                  ) : null}
                </li>
              ),
            )}
          </ol>
        )}

        {error ? (
          <p
            role="alert"
            className="mt-5 rounded-lg border border-red-300 bg-red-50 px-4 py-3 text-sm text-red-900"
          >
            {error}
          </p>
        ) : null}
        <div ref={endRef} />
      </main>

      <div className="sticky bottom-0 border-t border-stone-200 bg-stone-50 pt-3 pb-[max(0.75rem,env(safe-area-inset-bottom))]">
        {askPasscode ? (
          <div className="mb-3">
            <label htmlFor="passcode" className="block text-sm font-medium text-stone-700">
              Demo passcode
            </label>
            <input
              id="passcode"
              type="password"
              autoComplete="off"
              value={passcode}
              onChange={(event) => savePasscode(event.target.value)}
              className="mt-1 h-11 w-full rounded-lg border border-stone-300 bg-white px-3.5 text-base text-stone-900 focus:border-stone-900 focus:outline-none"
            />
          </div>
        ) : null}
        <form
          onSubmit={(event) => {
            event.preventDefault();
            send(input);
          }}
          className="flex items-end gap-2"
        >
          <label htmlFor="message" className="sr-only">
            Message
          </label>
          <textarea
            id="message"
            rows={1}
            value={input}
            onChange={(event) => setInput(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === "Enter" && !event.shiftKey && !event.nativeEvent.isComposing) {
                event.preventDefault();
                send(input);
              }
            }}
            maxLength={8000}
            placeholder="Ask something"
            className="field-sizing-content max-h-40 min-h-11 flex-1 resize-none rounded-lg border border-stone-300 bg-white px-3.5 py-2.5 text-base leading-snug text-stone-900 placeholder:text-stone-400 focus:border-stone-900 focus:outline-none"
          />
          {busy ? (
            <button
              type="button"
              onClick={() => abortRef.current?.abort()}
              className="h-11 rounded-lg border border-stone-300 bg-white px-4 text-sm font-medium text-stone-900 transition-colors hover:border-stone-500 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-stone-900"
            >
              Stop
            </button>
          ) : (
            <button
              type="submit"
              disabled={!input.trim()}
              className="h-11 rounded-lg bg-stone-900 px-4 text-sm font-medium text-white transition-colors hover:bg-stone-700 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-stone-900 disabled:bg-stone-300 disabled:text-stone-500"
            >
              Send
            </button>
          )}
        </form>
      </div>
    </div>
  );
}

function ToolLine({ part }: { part: Extract<Part, { kind: "tool" }> }) {
  const input = JSON.stringify(part.input ?? {});
  return (
    <div className="rounded-lg border border-stone-200 bg-white px-3.5 py-2.5 text-sm">
      <p className="flex flex-wrap items-center gap-x-2 gap-y-1">
        <span
          className={`size-2 rounded-full ${part.isError ? "bg-red-600" : "bg-emerald-600"}`}
          aria-hidden="true"
        />
        <span className="font-medium text-stone-900">Tool used</span>
        <code className="font-mono text-[13px] text-stone-700 [overflow-wrap:anywhere]">
          {part.name}
          {input === "{}" ? "()" : `(${input})`}
        </code>
      </p>
      {part.result ? (
        <p className="mt-1.5 pl-4 text-[13px] text-stone-600 [overflow-wrap:anywhere]">
          {part.isError ? "Failed: " : "Returned: "}
          {part.result}
        </p>
      ) : null}
    </div>
  );
}
