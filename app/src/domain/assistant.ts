import { safeCalculate } from "./calculator";

export type ToolCall = { id: string; type: "function"; function: { name: string; arguments: string } };
export type ChatMessage =
  | { role: "user"; content: string }
  | { role: "assistant"; content: string; tool_calls?: ToolCall[] }
  | { role: "tool"; content: string; tool_call_id: string };

export type AssistantError = "network" | "daily_limit" | "unavailable" | "not_configured" | "unknown_installation" | "unauthorized" | "too_large" | "error";

export interface AssistantTransport {
  chat(messages: ChatMessage[], language: string): Promise<{ ok: true; message: { content: string; tool_calls: ToolCall[] } } | { ok: false; error: AssistantError }>;
}
export type ToolRunner = (name: string, args: Record<string, unknown>) => Promise<string>;

export const MAX_STEPS = 5;
export const KEEP_MESSAGES = 24;
export const MAX_TOOL_CHARS = 6_000;
/** Keep the request well inside the server's limits (per-message 12k, total 80k). */
const MAX_TOTAL_CHARS = 60_000;

export function clip(s: string, max = MAX_TOOL_CHARS): string {
  return s.length <= max ? s : s.slice(0, max - 20) + "\n…(truncated)";
}

/** Drops the oldest messages but never leaves a tool result without its assistant tool-call, or starts on a non-user turn. */
export function trimHistory(msgs: ChatMessage[]): ChatMessage[] {
  let out = msgs.slice(-KEEP_MESSAGES);
  const size = (m: ChatMessage[]) => m.reduce((n, x) => n + x.content.length, 0);
  while (out.length > 1 && size(out) > MAX_TOTAL_CHARS) out = out.slice(1);
  while (out.length > 1 && out[0]!.role !== "user") out = out.slice(1);
  return out;
}

export interface AgentResult { messages: ChatMessage[]; reply: string | null; error: AssistantError | null; toolsUsed: string[] }

/**
 * The model asks for read-only tools; the phone runs them locally and sends back only the (small, clipped) result.
 * The loop is bounded (MAX_STEPS) so a confused model cannot loop forever.
 */
export async function runAgent(api: AssistantTransport, run: ToolRunner, history: ChatMessage[], userText: string, language: string): Promise<AgentResult> {
  const msgs: ChatMessage[] = [...history, { role: "user", content: userText.slice(0, 2_000) }];
  const used: string[] = [];
  for (let step = 0; step < MAX_STEPS; step++) {
    const r = await api.chat(trimHistory(msgs), language);
    if (!r.ok) return { messages: msgs, reply: null, error: r.error, toolsUsed: used };
    const m = r.message;
    msgs.push({ role: "assistant", content: m.content, ...(m.tool_calls.length ? { tool_calls: m.tool_calls } : {}) });
    if (m.tool_calls.length === 0) return { messages: msgs, reply: m.content.trim() || null, error: m.content.trim() ? null : "error", toolsUsed: used };
    for (const c of m.tool_calls) {
      let out: string;
      try {
        const args = c.function.arguments ? (JSON.parse(c.function.arguments) as Record<string, unknown>) : {};
        used.push(c.function.name);
        out = clip(await run(c.function.name, args));
      } catch (e) {
        out = JSON.stringify({ error: e instanceof Error ? e.message : "tool_failed" });
      }
      msgs.push({ role: "tool", tool_call_id: c.id, content: out });
    }
  }
  return { messages: msgs, reply: null, error: "error", toolsUsed: used };
}

export { safeCalculate };
