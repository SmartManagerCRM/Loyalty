import type { AccessRuntime } from "./accessRuntime";
import type { AssistantError, AssistantTransport, ChatMessage, ToolCall } from "../domain/assistant";

const MAP: Record<string, AssistantError> = {
  daily_limit: "daily_limit", assistant_unavailable: "unavailable", assistant_not_configured: "not_configured",
  unknown_installation: "unknown_installation", unauthorized: "unauthorized", too_large: "too_large",
};

/** POST /v1/assistant/chat. Sends only the conversation (including small tool results) with the anonymous installation id; no account, no database. */
export class AssistantApi implements AssistantTransport {
  constructor(private readonly access: AccessRuntime, private readonly baseUrl: string, private readonly fetchFn: typeof fetch = (...a) => fetch(...a)) {}

  private async once(messages: ChatMessage[], language: string) {
    const { installationId, deviceKey } = this.access.credentials();
    const ctl = new AbortController();
    const timer = setTimeout(() => ctl.abort(), 45_000);
    try {
      const res = await this.fetchFn(this.baseUrl.replace(/\/+$/, "") + "/v1/assistant/chat", {
        method: "POST", signal: ctl.signal, cache: "no-store", headers: { "content-type": "application/json" },
        body: JSON.stringify({ installationId, deviceKey, language, messages }),
      });
      const json = (await res.json().catch(() => null)) as { message?: { content?: string; tool_calls?: ToolCall[] }; error?: string } | null;
      if (res.ok && json?.message) return { ok: true as const, message: { content: json.message.content ?? "", tool_calls: json.message.tool_calls ?? [] } };
      return { ok: false as const, error: MAP[json?.error ?? ""] ?? ("error" as AssistantError) };
    } catch {
      return { ok: false as const, error: "network" as AssistantError };
    } finally {
      clearTimeout(timer);
    }
  }

  async chat(messages: ChatMessage[], language: string) {
    let r = await this.once(messages, language);
    // The installation may not be known to the server yet (first launch was offline): register, then retry once.
    if (!r.ok && (r.error === "unknown_installation" || r.error === "unauthorized")) {
      await this.access.registerNow();
      r = await this.once(messages, language);
    }
    return r;
  }
}
