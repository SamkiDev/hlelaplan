import type { ShopStore, TraceStep } from "@/lib/shop/types";

export type { TraceStep };

export interface AgentReply {
  /** Plain text. Supports **bold**, _notes_, "- " bullet lines, "> " quotes and line breaks. */
  reply: string;
  trace: TraceStep[];
  agent: "mock" | "grok";
}

export interface AgentContext {
  store: ShopStore;
  /** Unique per incoming message, so retried messages don't double-record. */
  requestId: string;
  /** Earlier turns, oldest first (used by Grok for context). */
  history?: { role: "user" | "assistant"; content: string }[];
}

export interface Agent {
  readonly name: "mock" | "grok";
  respond(message: string, ctx: AgentContext): Promise<AgentReply>;
}
