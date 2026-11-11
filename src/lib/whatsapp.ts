import { createHmac, timingSafeEqual } from "node:crypto";

/**
 * Checks Twilio's X-Twilio-Signature header: an HMAC-SHA1 (keyed with your auth token)
 * of the full webhook URL followed by every POST parameter name and value, sorted by name.
 */
export function isValidTwilioSignature(authToken: string, url: string, params: Record<string, string>, signature: string): boolean {
  const data = url + Object.keys(params).sort().map((k) => k + params[k]).join("");
  const expected = createHmac("sha1", authToken).update(Buffer.from(data, "utf-8")).digest("base64");
  const a = Buffer.from(expected);
  const b = Buffer.from(signature);
  return a.length === b.length && timingSafeEqual(a, b);
}

const escapeXml = (s: string) =>
  s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&apos;");

/** WhatsApp uses *single asterisks* for bold and _underscores_ for italics. */
export function toWhatsAppText(reply: string): string {
  return reply.replace(/\*\*(.+?)\*\*/g, "*$1*");
}

/** TwiML reply. Several messages become several WhatsApp bubbles. */
export function twiml(messages: string | string[] = []): string {
  const list = Array.isArray(messages) ? messages : [messages];
  const body = list.map((m) => `<Message>${escapeXml(m)}</Message>`).join("");
  return `<?xml version="1.0" encoding="UTF-8"?><Response>${body}</Response>`;
}

/**
 * Sends messages the agent starts by itself (autopilot) to the owner's WhatsApp via Twilio.
 * Needs TWILIO_ACCOUNT_SID, TWILIO_AUTH_TOKEN, TWILIO_WHATSAPP_FROM and OWNER_WHATSAPP.
 * The sandbox only delivers if the owner messaged the number in the last 24 hours.
 * NOT TESTED YET (no Twilio account connected).
 */
export async function sendWhatsApp(texts: string[]): Promise<{ sent: number; skipped?: string }> {
  const sid = process.env.TWILIO_ACCOUNT_SID;
  const token = process.env.TWILIO_AUTH_TOKEN;
  const from = process.env.TWILIO_WHATSAPP_FROM;
  const to = process.env.OWNER_WHATSAPP;
  if (!sid || !token || !from || !to) return { sent: 0, skipped: "Twilio is not configured" };
  let sent = 0;
  for (const text of texts) {
    const res = await fetch(`https://api.twilio.com/2010-04-01/Accounts/${sid}/Messages.json`, {
      method: "POST",
      headers: {
        Authorization: `Basic ${Buffer.from(`${sid}:${token}`).toString("base64")}`,
        "Content-Type": "application/x-www-form-urlencoded",
      },
      body: new URLSearchParams({ From: from, To: to, Body: toWhatsAppText(text) }),
    });
    if (res.ok) sent++;
    else console.error("Twilio send failed", res.status);
  }
  return { sent };
}
