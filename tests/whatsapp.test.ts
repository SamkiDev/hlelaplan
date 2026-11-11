import { createHmac } from "node:crypto";
import { describe, expect, it } from "vitest";
import { isValidTwilioSignature, toWhatsAppText, twiml } from "@/lib/whatsapp";

describe("whatsapp helpers", () => {
  it("accepts a correct Twilio signature and rejects a wrong one", () => {
    const token = "test-token";
    const url = "https://example.test/api/whatsapp";
    const params = { From: "whatsapp:+27000000000", Body: "bread 3 left" };
    const data = url + "Body" + params.Body + "From" + params.From;
    const sig = createHmac("sha1", token).update(data).digest("base64");
    expect(isValidTwilioSignature(token, url, params, sig)).toBe(true);
    expect(isValidTwilioSignature(token, url, { ...params, Body: "bread 30 left" }, sig)).toBe(false);
  });

  it("converts bold to WhatsApp style and escapes XML", () => {
    expect(toWhatsAppText("Total **R454**")).toBe("Total *R454*");
    expect(twiml("Milk & bread <3")).toContain("Milk &amp; bread &lt;3");
  });
});
