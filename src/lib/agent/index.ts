import { GrokAgent } from "./grok-agent";
import { MockAgent } from "./mock-agent";
import type { Agent } from "./types";

/** AGENT=grok uses Grok when it's configured. Anything else uses the mock agent. */
export function getAgent(): Agent {
  if (process.env.AGENT === "grok") {
    const grok = new GrokAgent();
    if (grok.configured) return grok;
    console.warn("AGENT=grok but XAI_API_KEY or XAI_MODEL is missing. Falling back to the mock agent.");
  }
  return new MockAgent();
}
