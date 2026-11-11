import { handleOwnerMessage } from "@/lib/conversation";
import { getStore } from "@/lib/shop/store";
import { isValidTwilioSignature, toWhatsAppText, twiml } from "@/lib/whatsapp";
import { EVENTS, startWorkflow } from "@/lib/workflows/client";

export const dynamic = "force-dynamic";

const xml = (body: string, status = 200) =>
  new Response(body, { status, headers: { "Content-Type": "text/xml; charset=utf-8" } });

/** The public URL Twilio called (Vercel sits behind a proxy, so rebuild it from the forwarded headers). */
function publicUrl(req: Request): string {
  const u = new URL(req.url);
  const proto = req.headers.get("x-forwarded-proto") ?? u.protocol.replace(":", "");
  const host = req.headers.get("x-forwarded-host") ?? req.headers.get("host") ?? u.host;
  return `${proto}://${host}${u.pathname}${u.search}`;
}

/**
 * Twilio WhatsApp webhook. Set this URL as the sandbox's "When a message comes in" webhook:
 *   https://<your-app>.vercel.app/api/whatsapp
 * The reply can be several bubbles: the agent's answer plus anything the autopilot adds.
 */
export async function POST(req: Request) {
  const form = await req.formData();
  const params: Record<string, string> = {};
  form.forEach((v, k) => (params[k] = String(v)));

  const token = process.env.TWILIO_AUTH_TOKEN;
  if (token) {
    const sig = req.headers.get("x-twilio-signature") ?? "";
    if (!isValidTwilioSignature(token, publicUrl(req), params, sig)) return xml(twiml(), 403);
  } else if (process.env.NODE_ENV === "production") {
    console.warn("TWILIO_AUTH_TOKEN is not set, so WhatsApp requests are not verified.");
  }

  const owner = process.env.OWNER_WHATSAPP;
  if (owner && params.From !== owner) {
    return xml(twiml("Sorry, this HlelaPlan number only works for the shop owner."));
  }

  const message = (params.Body ?? "").trim();
  if (!message) return xml(twiml('Send me a message about your shop, e.g. "bread 3 left".'));

  const requestId = params.MessageSid ? `wa:${params.MessageSid}` : crypto.randomUUID();
  // With the workflow engine on, the reply is sent by the workflow through Twilio's API.
  if (await startWorkflow(EVENTS.messageReceived, { text: message, requestId, channel: "whatsapp" }, requestId)) {
    return xml(twiml());
  }
  const result = await handleOwnerMessage(getStore(), message, requestId);
  return xml(twiml([result.reply, ...result.proactive].map((m) => toWhatsAppText(m.text))));
}
