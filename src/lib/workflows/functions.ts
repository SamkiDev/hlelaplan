import { getAgent } from "@/lib/agent";
import { dueTriggers, runAutopilotTask } from "@/lib/agent/autopilot";
import { replyToOwner, saveOwnerMessage } from "@/lib/conversation";
import { getStore } from "@/lib/shop/store";
import { sendWhatsApp } from "@/lib/whatsapp";
import { EVENTS, inngest } from "./client";

/**
 * Autopilot cycle: runs on a schedule (07:00, 16:00 and 19:00 in Johannesburg), when the demo
 * clock moves, and after each owner message. Each due check is its own step, so the engine
 * shows exactly what HlelaPlan decided to do and retries a step that fails.
 */
export const autopilotCycle = inngest.createFunction(
  { id: "autopilot-cycle", name: "Autopilot cycle", concurrency: { limit: 1 } },
  [{ cron: "TZ=Africa/Johannesburg 0 7,16,19 * * *" }, { event: EVENTS.autopilotCheck }],
  async ({ step }) => {
    const store = getStore();
    const due = await step.run("check-the-shop", () => dueTriggers(store));
    const sent: { trigger: string; reasoning: string; tools: string[] }[] = [];

    for (const trigger of due.triggers) {
      const result = await step.run(trigger.replace(/_/g, "-"), async () => {
        const r = await runAutopilotTask(store, getAgent(), trigger);
        return r ? { reasoning: r.event.reasoning, tools: r.event.actions, text: r.message.text } : null;
      });
      if (!result) continue;
      sent.push({ trigger, reasoning: result.reasoning, tools: result.tools });
      await step.run(`whatsapp-${trigger.replace(/_/g, "-")}`, () => sendWhatsApp([result.text]));
    }
    return { shopTime: due.shopTime, checked: due.triggers, sent };
  },
);

/**
 * Owner message: save it, let the agent reply using the shop tools, send the reply on WhatsApp
 * if it came from WhatsApp, then start an autopilot cycle (e.g. the cash-up once closing sales arrive).
 */
export const ownerMessage = inngest.createFunction(
  { id: "owner-message", name: "Owner message", concurrency: { limit: 1 } },
  { event: EVENTS.messageReceived },
  async ({ event, step }) => {
    const { text, requestId, channel } = event.data as { text: string; requestId: string; channel: "web" | "whatsapp" };
    const store = getStore();
    const saved = await step.run("save-message", async () => {
      const m = await saveOwnerMessage(store, text, requestId);
      return { id: m.id, at: m.createdAt };
    });
    const reply = await step.run("agent-replies", async () => {
      const r = await replyToOwner(store, text, requestId, saved.id);
      return { text: r.text, tools: r.trace.map((t) => `${t.name}${t.human ? "" : t.ok ? " ✓" : " ✗"}`) };
    });
    if (channel === "whatsapp") {
      await step.run("send-on-whatsapp", () => sendWhatsApp([reply.text]));
    }
    await step.sendEvent("start-autopilot-cycle", { name: EVENTS.autopilotCheck, data: { reason: "after owner message" } });
    return { channel, tools: reply.tools };
  },
);

export const functions = [autopilotCycle, ownerMessage];
