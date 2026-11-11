# Connecting Grok

The hackathon is about proving **Grok Bot Agents** work, so Grok must be the agent in the final demo. The mock agent is only for testing before we have access.

We don't yet know exactly how the organisers want teams to connect Grok Bot Agents. HlelaPlan is ready for the two likely ways.

## Option A: Grok Bot calls our tools over HTTP

If Grok Bot Agents run in their own environment and can call web APIs:

1. Deploy HlelaPlan to Vercel with Supabase and set `TOOLS_API_KEY`.
2. Give Grok Bot the tool list from `GET https://<app>/api/tools`. It's in the standard function-calling format.
3. Each tool is `POST https://<app>/api/tools/<name>` with a JSON body, and these headers:
   - `x-hlelaplan-key: <TOOLS_API_KEY>`
   - `Idempotency-Key: <unique per call>` (optional, stops double-recording on retries)
4. Paste the instructions from `src/lib/agent/instructions.ts` into Grok Bot's agent setup.

Example:

```bash
curl -X POST https://<app>/api/tools/record_sales \
  -H "Content-Type: application/json" -H "x-hlelaplan-key: $TOOLS_API_KEY" \
  -d '{"items":[{"product":"bread","qty":2}]}'
```

## Option B: we get an xAI API key

`src/lib/agent/grok-agent.ts` already runs the tool-calling loop against the public xAI API (`https://api.x.ai/v1/chat/completions`).

1. Set `AGENT=grok`, `XAI_API_KEY`, and `XAI_MODEL` (check the current model name in the xAI docs).
2. Restart. The pill at the top of the page should say "Grok agent".
3. Run the demo script and check every "Agent steps" line.

**Not tested yet.** We had no key while building, so test this first when access arrives.

## Autopilot with Grok

The autopilot (`src/lib/agent/autopilot.ts`) decides **when** to act with plain code: 07:00 briefing, overdue credit, 2 hours before a power cut, closing time. With `AGENT=grok`, it hands each moment to Grok as a task, for example: "It's 07:00, opening time. Send Thandi a short morning briefing…". Grok then chooses the tools and writes the message. That's the autonomous part judges should see, with the decisions shown in the dashboard's Autopilot panel.

If Grok Bot Agents can run scheduled tasks themselves, they could call `GET /api/autopilot` or the tools directly instead.

## Questions for the organisers

1. Do we build agents inside the Grok Bot interface, or do we get API keys?
2. Can Grok Bot call our own HTTPS endpoints?
3. Can agents run scheduled tasks (for the closing-time and power alerts)?
4. Is the Twilio WhatsApp sandbox allowed?
5. Do we get access before the event or on the day?

## Language check once Grok is connected

Have the isiZulu, Sepedi and Tshivenda speakers send their 5 test messages each (a sale, credit, stock left, cash-up, who owes me) and check that the right tool runs with the right numbers.
