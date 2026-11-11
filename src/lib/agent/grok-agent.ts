import { runTool, toolDefinitions } from "@/lib/shop/tools";
import { AGENT_INSTRUCTIONS } from "./instructions";
import type { Agent, AgentContext, AgentReply, TraceStep } from "./types";

/**
 * Grok via the public xAI API, using standard tool (function) calling.
 *
 * NOT TESTED YET: we don't have a key. The hackathon's "Grok Bot Agents" may connect
 * differently (for example by calling our /api/tools endpoints directly). Confirm with the
 * organisers before relying on this; see docs/grok-integration.md.
 */

const XAI_URL = "https://api.x.ai/v1/chat/completions";
const MAX_ROUNDS = 6;

type Msg =
  | { role: "system" | "user"; content: string }
  | { role: "assistant"; content: string | null; tool_calls?: ToolCall[] }
  | { role: "tool"; tool_call_id: string; content: string };

interface ToolCall {
  id: string;
  type: "function";
  function: { name: string; arguments: string };
}

export class GrokAgent implements Agent {
  readonly name = "grok" as const;

  constructor(
    private apiKey = process.env.XAI_API_KEY ?? "",
    private model = process.env.XAI_MODEL ?? "",
  ) {}

  get configured() {
    return Boolean(this.apiKey && this.model);
  }

  async respond(message: string, ctx: AgentContext): Promise<AgentReply> {
    if (!this.configured) {
      throw new Error("Grok isn't configured. Set XAI_API_KEY and XAI_MODEL, or use AGENT=mock.");
    }
    const trace: TraceStep[] = [];
    const messages: Msg[] = [
      { role: "system", content: AGENT_INSTRUCTIONS },
      ...(ctx.history ?? []).slice(-10).map((h) => ({ role: h.role, content: h.content }) as Msg),
      { role: "user", content: message },
    ];
    const tools = toolDefinitions();
    let n = 0;

    for (let round = 0; round < MAX_ROUNDS; round++) {
      const res = await fetch(XAI_URL, {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${this.apiKey}` },
        body: JSON.stringify({ model: this.model, messages, tools, tool_choice: "auto" }),
      });
      if (!res.ok) throw new Error(`xAI API error ${res.status}`);
      const json = (await res.json()) as { choices: { message: { content: string | null; tool_calls?: ToolCall[] } }[] };
      const msg = json.choices?.[0]?.message;
      if (!msg) throw new Error("xAI API returned no message");

      if (!msg.tool_calls?.length) {
        return { reply: msg.content?.trim() || "Sorry, I didn't get that. Please try again.", trace, agent: "grok" };
      }

      messages.push({ role: "assistant", content: msg.content ?? null, tool_calls: msg.tool_calls });
      for (const call of msg.tool_calls) {
        let args: unknown = {};
        try {
          args = call.function.arguments ? JSON.parse(call.function.arguments) : {};
        } catch {
          args = null;
        }
        const result =
          args === null
            ? { ok: false as const, error: "The tool arguments were not valid JSON." }
            : await runTool(ctx.store, call.function.name, args, `${ctx.requestId}:${n++}`);
        trace.push({ name: call.function.name, ok: result.ok });
        messages.push({ role: "tool", tool_call_id: call.id, content: JSON.stringify(result) });
      }
    }
    return { reply: "That took too many steps. Please ask again in a simpler way.", trace, agent: "grok" };
  }
}
