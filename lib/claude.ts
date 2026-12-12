// The only file that talks to Claude. Server only: import it from route
// handlers, never from a "use client" file. The API key is read from
// process.env.ANTHROPIC_API_KEY and never leaves the server.

import Anthropic from "@anthropic-ai/sdk";
import { betaZodOutputFormat, betaZodTool } from "@anthropic-ai/sdk/helpers/beta/zod";
import { z } from "zod";

/** Main model. Set CLAUDE_MODEL to change it without touching code. */
export const MODEL = process.env.CLAUDE_MODEL || "claude-fable-5-2";
/** Cheap, fast model for quick calls: pass `{ model: FAST_MODEL }`. */
export const FAST_MODEL = "claude-haiku-5-5";

export const MISSING_KEY_MESSAGE = "ANTHROPIC_API_KEY is not set";

export class MissingApiKeyError extends Error {
  constructor() {
    super(MISSING_KEY_MESSAGE);
    this.name = "MissingApiKeyError";
  }
}

export class RefusalError extends Error {
  constructor() {
    super("Claude declined this request");
    this.name = "RefusalError";
  }
}

export type ChatMessage = Anthropic.Beta.BetaMessageParam;
export type Effort = NonNullable<Anthropic.Beta.BetaOutputConfig["effort"]>;
/** A tool made with betaZodTool, or a server tool such as web search. */
export type RunnableTool = Anthropic.Beta.Messages.BetaToolRunnerParams["tools"][number];

export type CallOptions = {
  model?: string;
  system?: string;
  /** low | medium | high | xhigh | max. Medium suits chat; raise it for hard tasks. */
  effort?: Effort;
  maxTokens?: number;
  signal?: AbortSignal;
  /** Replaces the network layer. Tests use it; leave it unset in the app. */
  fetch?: typeof fetch;
};

export type ToolCall = { name: string; input: unknown; result?: string; isError?: boolean };

/** What streamChat yields. The chat route sends each one to the browser as a JSON line. */
export type ChatEvent =
  | { type: "text"; text: string }
  | ({ type: "tool" } & ToolCall)
  | { type: "retry"; drop: number } // remove the last `drop` characters of streamed text
  | { type: "truncated" } // the reply hit maxTokens
  | { type: "refusal" };

const DEFAULT_EFFORT: Effort = "medium";
const MAX_TOOL_TURNS = 10;

function getClient(options: CallOptions): Anthropic {
  const apiKey = process.env.ANTHROPIC_API_KEY;
  if (!apiKey) throw new MissingApiKeyError();
  return new Anthropic({ apiKey, fetch: options.fetch });
}

// If a safety filter declines a request, the API retries it on the model
// Anthropic recommends, inside the same call. Haiku has no such fallback.
const FALLBACK_MODELS = new Set([
  "claude-fable-5-2",
  "claude-fable-5-1",
  "claude-opus-5-5",
  "claude-opus-5",
  "claude-sonnet-5-5",
]);

function refusalFallback(model: string) {
  return FALLBACK_MODELS.has(model)
    ? { betas: ["server-side-fallback-2026-07-01"], fallbacks: "default" as const }
    : {};
}

function textOf(message: Anthropic.Beta.BetaMessage): string {
  return message.content
    .filter((block): block is Anthropic.Beta.BetaTextBlock => block.type === "text")
    .map((block) => block.text)
    .join("");
}

function toolUses(message: Anthropic.Beta.BetaMessage): Anthropic.Beta.BetaToolUseBlock[] {
  return message.content.filter(
    (block): block is Anthropic.Beta.BetaToolUseBlock => block.type === "tool_use",
  );
}

// ---------------------------------------------------------------------------
// Tools. Add a tool: copy this block, change the name, schema and run(), then
// add it to defaultTools. The description tells Claude when to call it.
// ---------------------------------------------------------------------------

export const getCurrentTime = betaZodTool({
  name: "get_current_time",
  description:
    "Get the current date and time. Call this whenever the answer depends on today's date or the time right now. Takes an optional IANA time zone.",
  inputSchema: z.object({
    // Put describe() before optional() so the JSON schema stays flat.
    timezone: z
      .string()
      .describe('IANA time zone such as "America/Los_Angeles". Defaults to UTC.')
      .optional(),
  }),
  eager_input_streaming: true, // tool inputs stream as they are written
  run: ({ timezone }) => {
    const timeZone = timezone ?? "UTC";
    try {
      const now = new Intl.DateTimeFormat("en-US", {
        dateStyle: "full",
        timeStyle: "long",
        timeZone,
      }).format(new Date());
      return `${now} (${timeZone})`;
    } catch {
      return `Unknown time zone "${timeZone}". Use an IANA name such as "Europe/Paris".`;
    }
  },
});

export const defaultTools: RunnableTool[] = [getCurrentTime];

// ---------------------------------------------------------------------------
// (a) streamChat: streams the reply as events. Tools are optional; when Claude
// calls one, the SDK runs it and a "tool" event is emitted with the result.
// ---------------------------------------------------------------------------

class TruncatedToolInput extends Error {
  constructor() {
    super("A tool call was cut off by the output limit. Raise maxTokens and try again.");
  }
}

export async function streamChat(
  messages: ChatMessage[],
  options: CallOptions & { tools?: RunnableTool[] } = {},
): Promise<AsyncGenerator<ChatEvent>> {
  const client = getClient(options); // throws here, before any streaming starts
  return chatEvents(client, messages, options);
}

async function* chatEvents(
  client: Anthropic,
  messages: ChatMessage[],
  options: CallOptions & { tools?: RunnableTool[] },
): AsyncGenerator<ChatEvent> {
  const model = options.model ?? MODEL;
  const requestOptions = { signal: options.signal };
  const request = {
    model,
    max_tokens: options.maxTokens ?? 64000,
    system: options.system,
    output_config: { effort: options.effort ?? DEFAULT_EFFORT },
    messages,
    ...refusalFallback(model),
  };

  // No tools: one plain streamed reply.
  const tools = options.tools ?? [];
  if (tools.length === 0) {
    const stream = client.beta.messages.stream(request, requestOptions);
    for await (const event of stream) {
      if (event.type === "content_block_delta" && event.delta.type === "text_delta") {
        yield { type: "text", text: event.delta.text };
      }
    }
    const message = await stream.finalMessage();
    if (message.stop_reason === "refusal") yield { type: "refusal" };
    if (message.stop_reason === "max_tokens") yield { type: "truncated" };
    return;
  }

  let runner = client.beta.messages.toolRunner(
    {
      ...request,
      tools,
      stream: true,
      thread: false, // short loops: send the full history each turn
      max_iterations: MAX_TOOL_TURNS,
    },
    requestOptions,
  );

  for (let attempt = 0; ; attempt++) {
    let turnChars = 0;
    try {
      // Outer loop: one pass per model turn. Inner loop: that turn's stream.
      for await (const stream of runner) {
        turnChars = 0;
        for await (const event of stream) {
          if (event.type === "content_block_delta" && event.delta.type === "text_delta") {
            turnChars += event.delta.text.length;
            yield { type: "text", text: event.delta.text };
          }
        }
        const message = await stream.finalMessage();
        attempt = 0;

        // Check why the turn stopped before any tool runs.
        if (message.stop_reason === "refusal") {
          yield { type: "refusal" };
          return;
        }
        const calls = toolUses(message);
        if (message.stop_reason === "max_tokens") {
          if (calls.length > 0) throw new TruncatedToolInput();
          yield { type: "truncated" };
        }
        if (calls.length === 0) continue;

        // Runs the tools now. The runner reuses these results for the next turn.
        const response = await runner.generateToolResponse(options.signal);
        const results = Array.isArray(response?.content) ? response.content : [];
        for (const call of calls) {
          const result = results.find(
            (block): block is Anthropic.Beta.BetaToolResultBlockParam =>
              block.type === "tool_result" && block.tool_use_id === call.id,
          );
          yield {
            type: "tool",
            name: call.name,
            input: call.input,
            result:
              typeof result?.content === "string" ? result.content : JSON.stringify(result?.content),
            isError: result?.is_error ?? false,
          };
        }
      }
      return;
    } catch (error) {
      // API errors and cut-off tool calls go to the caller. Anything else is a
      // dropped connection or unreadable tool input: run the turn again, twice at most.
      if (error instanceof Anthropic.APIError || error instanceof TruncatedToolInput || attempt >= 2) {
        throw error;
      }
      yield { type: "retry", drop: turnChars };
      runner = client.beta.messages.toolRunner({ ...runner.params, stream: true }, requestOptions);
    }
  }
}

// ---------------------------------------------------------------------------
// (b) runWithTools: the same tool loop without streaming. Returns the final
// text and the list of tool calls Claude made.
// ---------------------------------------------------------------------------

export async function runWithTools(
  messages: ChatMessage[],
  tools: RunnableTool[] = defaultTools,
  options: CallOptions = {},
): Promise<{ text: string; toolCalls: ToolCall[]; message: Anthropic.Beta.BetaMessage }> {
  const client = getClient(options);
  const model = options.model ?? MODEL;
  const runner = client.beta.messages.toolRunner(
    {
      model,
      max_tokens: options.maxTokens ?? 16000,
      system: options.system,
      output_config: { effort: options.effort ?? DEFAULT_EFFORT },
      tools,
      messages,
      thread: false,
      max_iterations: MAX_TOOL_TURNS,
      ...refusalFallback(model),
    },
    { signal: options.signal },
  );

  const toolCalls: ToolCall[] = [];
  let last: Anthropic.Beta.BetaMessage | undefined;
  for await (const message of runner) {
    last = message;
    for (const call of toolUses(message)) toolCalls.push({ name: call.name, input: call.input });
  }
  if (!last) throw new Error("Claude returned no message");
  if (last.stop_reason === "refusal") throw new RefusalError();
  return { text: textOf(last), toolCalls, message: last };
}

// ---------------------------------------------------------------------------
// (c) extract: ask for JSON in the shape of a zod schema. The API is held to
// the schema and the SDK validates the reply with zod before returning it.
// Defaults to the fast model, low effort and a small output cap. For a hard
// extraction pass { model: MODEL, effort: "medium", maxTokens: 16000 }.
// ---------------------------------------------------------------------------

const EXTRACT_MAX_TOKENS = 2000;

export async function extract<T>(
  prompt: string,
  schema: z.ZodType<T>,
  options: CallOptions = {},
): Promise<T> {
  const client = getClient(options);
  const model = options.model ?? FAST_MODEL;
  const message = await client.beta.messages.parse(
    {
      model,
      max_tokens: options.maxTokens ?? EXTRACT_MAX_TOKENS,
      system: options.system,
      output_config: {
        effort: options.effort ?? "low",
        format: betaZodOutputFormat(schema),
      },
      messages: [{ role: "user", content: prompt }],
      ...refusalFallback(model),
    },
    { signal: options.signal },
  );
  if (message.stop_reason === "refusal") throw new RefusalError();
  if (message.stop_reason === "max_tokens") {
    throw new Error("The reply was cut off by the output limit. Raise maxTokens and try again.");
  }
  if (message.parsed_output == null) {
    throw new Error("Claude returned no structured output");
  }
  return message.parsed_output;
}

// ---------------------------------------------------------------------------
// Errors: turn anything thrown above into a status code and a short message.
// ---------------------------------------------------------------------------

export function describeError(error: unknown): { status: number; message: string } {
  if (error instanceof MissingApiKeyError) return { status: 500, message: error.message };
  if (error instanceof RefusalError) return { status: 422, message: error.message };
  if (error instanceof Anthropic.AuthenticationError) {
    return { status: 500, message: "The Anthropic API key was rejected" };
  }
  if (error instanceof Anthropic.RateLimitError) {
    return { status: 429, message: "Rate limited by the Claude API. Wait a moment and try again." };
  }
  if (error instanceof Anthropic.APIError) {
    return { status: error.status ?? 500, message: error.message };
  }
  return { status: 500, message: error instanceof Error ? error.message : "Something went wrong" };
}

export function errorResponse(error: unknown): Response {
  const { status, message } = describeError(error);
  return Response.json({ error: message }, { status });
}
