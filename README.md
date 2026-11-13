# HlelaPlan

**Your business, in order.** A WhatsApp business assistant for spaza shops: the owner records sales, credit and stock counts in English, isiZulu, Sepedi or Tshivenda, and HlelaPlan keeps the stock, credit book and cash-up in order. Built for the Johannesburg Grok Bot × WeThinkCode hackathon. Grok is the agent that runs it.

All shop data is made up (Thandi's Spaza Shop).

**Team docs** (in this repo):
- [Pitch deck](docs/deck/README.md): 15 slides with speaker notes
- [Project status](docs/project-status.md): what works, what doesn't, risks, what Grok Bot will do, next steps, pre-event checklist
- [Workflow diagrams](docs/workflow.html): the agent loop and the daily cycle

## Run it

```bash
npm install
npm run dev
```

Open http://localhost:3000 and pick a view. With no settings it uses in-memory demo data and the mock agent.

- **`/whatsapp`**: the shop owner's phone. Open it on a real phone or in a second window. `/whatsapp?clean` hides the demo buttons.
- **`/dashboard`**: the web app, with the **demo clock** that drives the day. The **Today** page opens with a **voice recorder**: tap the mic, speak in English, isiZulu, Sepedi, Tshivenda or Afrikaans, check the words, and HlelaPlan updates the shop. Replies can be read out loud. See [voice input](docs/local-setup-windows.md#voice-input) for HTTPS and local-language notes.

Both views share the same conversation and update live.

### Running the demo

1. On the dashboard, press **Reset demo**. The clock goes to 06:30.
2. **Jump to 07:00.** HlelaPlan checks the shop **by itself**: it sends a morning briefing and drafts a reminder for Sipho (14 days overdue).
3. On the phone: **"Yebo, send it"** → **"Lerato uthathe izinkwa ezimbili ngesikweletu"** → **"Sipho paid R54"**.
4. **Jump to 16:00.** HlelaPlan sends a power warning on its own, with a checklist (simulated schedule).
5. **Jump to 19:00.** No sales reported yet, so it reminds Thandi to send them.
6. On the phone: **"Today: bread 6, milk 6, cooldrink 10"**. The cash-up and tomorrow's list follow **automatically**.
7. Optional: **"What must I buy tomorrow? I have R600"** and **"Who owes me?"**

The dashboard's **Autopilot** panel shows what HlelaPlan noticed, why, and which tools it used. Messages it starts by itself are marked "Autopilot" on the phone. **How HlelaPlan thinks** shows each loop live (Notice → Decide → Act → Check → Tell), and **Authority** switches control what it may do alone.

### The workflow engine (Inngest)

Every autopilot cycle and every owner message runs as a durable workflow in [Inngest](https://www.inngest.com): each step is recorded, retried if it fails, and visible in the engine's dashboard. That's the "engine underneath" to show judges.

```bash
# .env.local: INNGEST_DEV=1
npm run dev        # the app on :3000
npm run engine     # the engine; dashboard at http://localhost:8288
```

| Workflow | Starts when | Steps |
|----------|-------------|-------|
| **Autopilot cycle** | 07:00, 16:00 and 19:00 (Johannesburg), the demo clock, or after a message | `check-the-shop` → one step per due check (`morning-briefing`, `overdue-credit`, `power-warning`, `closing-cashup`) → `whatsapp-…` |
| **Owner message** | Thandi writes (web view or WhatsApp) | `save-message` → `agent-replies` → `send-on-whatsapp` → `start-autopilot-cycle` |

Without the engine (no `INNGEST_*` settings), HlelaPlan runs the same steps directly, so the demo still works.

```bash
npm test          # 35 tests for the money, stock, credit and autopilot rules
npm run typecheck
npm run build
```

## What's inside

| Path | What it does |
|------|--------------|
| `src/lib/shop/actions.ts` | The business rules: sales, stock counts, deliveries, credit, payments, reminders, cash-up, shopping list, power alert |
| `src/lib/shop/schemas.ts` | Input checks for every action (Zod). Also used to describe the tools to Grok. |
| `src/lib/shop/tools.ts` | The 15 tools the agent can call, plus `runTool()` (validate → run → save atomically) |
| `src/lib/shop/memory-store.ts` / `supabase-store.ts` | Where data lives: memory for local/demo, Supabase for the deployed app |
| `src/lib/agent/mock-agent.ts` | Rule-based stand-in for Grok, for testing before we have access |
| `src/lib/agent/grok-agent.ts` | Grok via the xAI API with tool calling (**not tested yet**, no key) |
| `src/lib/agent/instructions.ts` | Grok's system instructions |
| `src/lib/agent/autopilot.ts` | HlelaPlan acting on its own: morning briefing, overdue credit, power warning, closing cash-up |
| `src/lib/conversation.ts` | Handles an owner message from either channel, then runs the autopilot |
| `src/lib/workflows/*` | The Inngest workflows (autopilot cycle, owner message) and client |
| `src/app/api/*` | `chat`, `messages`, `state`, `demo/clock`, `autopilot`, `tools`, `tools/[name]`, `whatsapp`, `reset` |
| `src/components/*` | The WhatsApp view and the dashboard |
| `supabase/schema.sql` | Database tables, constraints and the `apply_changes` transaction function |
| `docs/` | Plan, Grok integration notes, agent instructions |

## Settings

Copy `.env.example` to `.env.local`. Everything is optional:

- **Supabase:** run `supabase/schema.sql` in the SQL editor, then set `SUPABASE_URL` and `SUPABASE_SERVICE_ROLE_KEY`. The demo shop seeds itself on first load.
- **Grok:** set `AGENT=grok`, `XAI_API_KEY` and `XAI_MODEL`. See [docs/grok-integration.md](docs/grok-integration.md) first.
- **Voice:** create a free key at [aistudio.google.com/apikey](https://aistudio.google.com/apikey) and set `GEMINI_API_KEY`. This is what lets the recorder hear isiZulu, Sepedi, Tshivenda and Afrikaans; the browser's own engine silently falls back to English. See [voice input](docs/local-setup-windows.md#voice-input).
- **WhatsApp:** point the Twilio WhatsApp sandbox at `https://<your-app>/api/whatsapp`, and set the `TWILIO_*` values and `OWNER_WHATSAPP`. Autopilot messages are then also sent to the real phone (sandbox rule: only within 24 hours of the owner's last message).
- **Autopilot in real time:** with Inngest Cloud connected (`INNGEST_EVENT_KEY`, `INNGEST_SIGNING_KEY`), the 07:00 / 16:00 / 19:00 schedule runs by itself. Without it, call `GET /api/autopilot` from a scheduler with `Authorization: Bearer <CRON_SECRET>`.
- **Tools over HTTP:** set `TOOLS_API_KEY` before deploying, so only your agent can call `/api/tools/*`.

## Deploying to Vercel

Full walkthrough: [docs/deploy-vercel.md](docs/deploy-vercel.md).

1. Run `supabase/schema.sql` in a Supabase project, then set `SUPABASE_URL` and
   `SUPABASE_SERVICE_ROLE_KEY`. **Use Supabase on Vercel**: in-memory data isn't shared between
   serverless instances.
2. Import the repo in Vercel and add the environment variables. At minimum:
   `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY`, `GEMINI_API_KEY`, `CRON_SECRET` and
   `ALLOW_DEMO_RESET=false`. Add `TOOLS_API_KEY` so strangers can't call `/api/tools/*` (the
   dashboard's own same-origin writes keep working).
3. Deploy. Vercel gives you HTTPS, so the phone microphone works at
   `https://<your-project>.vercel.app/dashboard`. A daily cron at 05:00 UTC (07:00 in Johannesburg)
   runs the autopilot; `vercel.json` has the schedule.
4. Point the Twilio WhatsApp sandbox at `https://<your-project>.vercel.app/api/whatsapp`.

## Rules the app enforces

- Stock can never go below zero (checked in code and by a database constraint).
- Payments can't be more than the customer owes.
- Every write is one transaction, and retried messages aren't recorded twice.
- Reminders are drafts until the owner approves them. Nothing is sent to customers automatically.
- Each autopilot check runs at most once a day, even if two runs happen at the same time.
- Profit is **gross** profit, clearly labelled.
- The power schedule is simulated and always labelled that way.
- Every change goes into the activity log.
