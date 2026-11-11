import { getAgent } from "@/lib/agent";
import { runAutopilot } from "@/lib/agent/autopilot";
import type { ChatMessage, ShopStore } from "@/lib/shop/types";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * Step 1 of handling a message from the owner: save it to the shared conversation.
 * On the demo clock, each message moves time on by a minute, like a real conversation.
 * The message keeps the request id (when it's a UUID) so the web view can tell when its reply has arrived.
 */
export async function saveOwnerMessage(store: ShopStore, text: string, requestId: string): Promise<ChatMessage> {
  let snap = await store.load();
  if (snap.demoClock) {
    await store.setDemoClock(new Date(Date.parse(snap.demoClock) + 60_000).toISOString());
    snap = await store.load();
  }
  const msg: ChatMessage = { id: UUID.test(requestId) ? requestId : crypto.randomUUID(), from: "owner", text, trace: [], proactive: false, createdAt: snap.now };
  const existing = await store.listMessages(50);
  if (!existing.some((m) => m.id === msg.id)) await store.addMessages([msg]);
  return msg;
}

/** Step 2: the agent reads the message (with recent history), uses the shop tools, and its reply is saved. */
export async function replyToOwner(store: ShopStore, text: string, requestId: string, ownerMessageId: string): Promise<ChatMessage> {
  const agent = getAgent();
  const snap = await store.load();
  const history = (await store.listMessages(12))
    .filter((m) => m.id !== ownerMessageId)
    .map((m) => ({ role: m.from === "owner" ? ("user" as const) : ("assistant" as const), content: m.text }));

  let reply: ChatMessage;
  try {
    const r = await agent.respond(text, { store, requestId, history });
    reply = { id: crypto.randomUUID(), from: "agent", text: r.reply, trace: r.trace, proactive: false, createdAt: snap.now };
  } catch (e) {
    console.error("agent failed", e);
    reply = { id: crypto.randomUUID(), from: "agent", text: "Something went wrong on my side, so nothing was recorded. Please try again.", trace: [], proactive: false, createdAt: snap.now };
  }
  await store.addMessages([reply]);
  return reply;
}

/**
 * The whole flow in one go, for when the workflow engine isn't running (and for tests):
 * save the message, reply, then let the autopilot check whether anything else needs saying.
 */
export async function handleOwnerMessage(store: ShopStore, text: string, requestId: string) {
  const owner = await saveOwnerMessage(store, text, requestId);
  const reply = await replyToOwner(store, text, requestId, owner.id);
  const auto = await runAutopilot(store, getAgent());
  return { reply, proactive: auto.messages, agent: getAgent().name };
}
