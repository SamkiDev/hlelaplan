import { getAgent } from "@/lib/agent";
import { runAutopilot } from "@/lib/agent/autopilot";
import type { ChatMessage, ShopStore } from "@/lib/shop/types";

/**
 * Handles one message from the owner, wherever it came from (web demo or WhatsApp):
 * saves it, gets the agent's reply, saves that, then lets the autopilot check
 * whether anything else needs saying (e.g. the cash-up once closing sales arrive).
 */
export async function handleOwnerMessage(store: ShopStore, text: string, requestId: string) {
  const agent = getAgent();
  let snap = await store.load();
  // On the demo clock, each message moves time on by a minute, like a real conversation.
  if (snap.demoClock) {
    await store.setDemoClock(new Date(Date.parse(snap.demoClock) + 60_000).toISOString());
    snap = await store.load();
  }
  const ownerMsg: ChatMessage = { id: crypto.randomUUID(), from: "owner", text, trace: [], proactive: false, createdAt: snap.now };
  await store.addMessages([ownerMsg]);

  const history = (await store.listMessages(12))
    .filter((m) => m.id !== ownerMsg.id)
    .map((m) => ({ role: m.from === "owner" ? ("user" as const) : ("assistant" as const), content: m.text }));

  let replyMsg: ChatMessage;
  try {
    const r = await agent.respond(text, { store, requestId, history });
    replyMsg = { id: crypto.randomUUID(), from: "agent", text: r.reply, trace: r.trace, proactive: false, createdAt: snap.now };
  } catch (e) {
    console.error("agent failed", e);
    replyMsg = { id: crypto.randomUUID(), from: "agent", text: "Something went wrong on my side, so nothing was recorded. Please try again.", trace: [], proactive: false, createdAt: snap.now };
  }
  await store.addMessages([replyMsg]);

  const auto = await runAutopilot(store, agent);
  return { reply: replyMsg, proactive: auto.messages, agent: agent.name };
}
