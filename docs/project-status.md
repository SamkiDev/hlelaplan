# HlelaPlan Project Status

12 Nov 2026 · Exported from the team status doc (claude.ai/artifact/G6GMS19JRwGJPQy84xjPaH)

## Summary

HlelaPlan is a working MVP that runs the full demo day end to end on a real database and a real workflow engine; Grok and WhatsApp are wired in but not yet connected, because we have no keys.

**What it is:** a WhatsApp business assistant for spaza shops. The owner records sales, credit and stock in English, isiZulu, Sepedi or Tshivenda, and HlelaPlan keeps the stock, the credit book and the cash-up in order. It also acts on its own: a morning briefing, overdue-credit reminders, power warnings and the closing cash-up.

**The brief it answers:** the Johannesburg Grok Bot community x WeThinkCode hackathon asks for an AI agent built with Grok Bot Agents that saves South African small businesses time, money and effort on a real, repeatable task, tested with made-up data and demonstrated live.

**Where it stands:** code on GitHub ([SamkiDev/hlelaplan](https://github.com/SamkiDev/hlelaplan), private), Supabase connected, Inngest running locally, 37 automated tests passing. Not yet deployed. The stand-in mock agent does Grok's job until we get access.

## What works

Everything below was checked in the browser against Supabase, and the business rules are covered by 37 automated tests.

| Area | What works | How it was checked |
| --- | --- | --- |
| Shop actions | 15 tools: sales, stock counts, deliveries, credit, payments, reminders, cash-up, wholesaler list, power alert | Unit tests + full demo run |
| Money and stock rules | No overselling, no paying back more than owed, each action saved all-or-nothing, repeated messages not recorded twice | Tests + live refusal ("Only 2 bread in stock") |
| Credit book | Who owes what, since when, overdue after 7 days; reminders drafted and approved by the owner | Demo: R215 owed at start, Sipho 14 days overdue |
| Cash-up | Sales split cash/credit, cost of stock sold, gross profit, cash in the till | Demo: R414 sales, R106 gross profit, R432 in the till |
| Wholesaler list | 7-day sales speed, current stock, fits a budget, fast sellers first | Demo: R454 of stock from a R600 budget |
| Autopilot | Morning briefing 07:00, overdue reminder, power warning 2 hours before, closing reminder and cash-up 19:00; each runs once a day | Demo clock + tests |
| Workflow engine | Inngest runs "Autopilot cycle" and "Owner message" as durable, step-by-step workflows | Runs completed in the local engine dashboard |
| Authority | Switches for what HlelaPlan may do alone, overdue limit, all changes logged | "Approve reminders without asking" approved Sipho's reminder by itself |
| Two views | /whatsapp (owner's phone) and /dashboard (web app) stay in sync live | Side-by-side run |
| How HlelaPlan thinks | Notice, Decide, Act, Check, Tell shown live for every action, refusals in red | Browser check |
| Database | Supabase with constraints and an all-or-nothing save function; demo reset to 06:30 | Three resets under load, all clean |
| Languages | English and isiZulu demo phrases understood by the mock agent | Tests |

## What doesn't work yet

Five pieces are written but untested, because each needs an account or key we don't have yet.

| Piece | Status | What it needs |
| --- | --- | --- |
| Grok as the agent | Code written for the xAI API with tool calling (`src/lib/agent/grok-agent.ts`); never run | Grok access from the organisers, and how Grok Bot Agents connect |
| Real WhatsApp (Twilio) | Webhook, signature check and outbound sending written; never run | Twilio account, sandbox joined, a public URL |
| Public deployment | Not deployed | Vercel project + environment variables |
| Workflow engine in the cloud | Runs locally only | Inngest Cloud app + two keys in Vercel |
| Sepedi and Tshivenda | Starter words only (bread, milk, sugar, oil, credit, numbers); not checked by speakers | Our two friends to test 5 phrases each |

The mock agent stands in for Grok. It understands simple patterns ("today: bread 6, milk 4", "Sipho paid R54", "who owes me?") but not free conversation, so the demo uses the scripted phrases.

## Limitations and risks

The biggest demo risk is Grok behaving differently from the mock agent; the biggest real-world gap is that the dashboard has no login.

**For the demo**

- **Grok is untested.** It may word things differently or pick the wrong tool. Test the full script as soon as we have access; the mock agent is the fallback.
- **Speed.** With Supabase and the engine, a reply takes a few seconds and a full owner-message workflow 30 to 40 seconds. Don't click ahead of the replies.
- **WhatsApp's 24-hour rule.** The bot can only message Thandi freely within 24 hours of her last message. Send "Sawubona" at the start of the demo. The Twilio sandbox also needs re-joining every 3 days and shows Twilio's number, not "HlelaPlan".
- **Venue Wi-Fi.** Supabase, Grok and Twilio all need internet. Have a phone hotspot ready, and the web WhatsApp view as backup.

**For real use**

- **No login.** Anyone with the dashboard link can see and change the shop. Needs owner sign-in before real data goes in.
- **One shop.** Built for one demo shop; multi-shop needs sign-up and per-shop access rules.
- **Reminders aren't delivered to customers.** "Approved" means approved; there are no customer phone numbers or consent yet.
- **Power schedule is simulated**, and always labelled that way.
- **Gross profit only.** Rent, transport and other running costs aren't tracked.
- **Text only.** No voice notes yet, though many owners would prefer them.

## What Grok Bot will do

Grok is HlelaPlan's brain: it reads every message and every autopilot moment, decides which of the 15 shop tools to use, and writes the reply. The shop's rules and database make sure it can never invent or break the numbers.

Message flow: Thandi's WhatsApp message or the autopilot clock (07:00, 16:00, 19:00) → workflow engine (Inngest) → Grok agent → 15 shop tools → Supabase, and Grok replies to Thandi in her language. (Diagrams: `docs/workflow.html`.)

Grok only ever changes the shop through the tools, and a tool only reports success once Supabase has saved the change.

| Grok decides | The rules guarantee |
| --- | --- |
| What Thandi means, in English, isiZulu, Sepedi, Tshivenda or a mix | Every number comes from the database, never from the model |
| Which tools to call, and in what order | A tool refuses bad input: overselling, overpaying, unknown products |
| When to ask a question instead of guessing | Nothing counts as recorded until the database confirms it |
| How to word briefings, reminders and the cash-up | Reminders wait for Thandi's OK unless Authority allows otherwise |
| What to say when a tool refuses | Each autopilot check runs once a day; retries never double-record |

**Its instructions** are in `src/lib/agent/instructions.ts`: reply in the owner's language, keep it short, always use the tools, never invent stock, prices, debts or power times, gross profit only, say the power schedule is simulated.

**Two ways to connect it**, depending on what the organisers give us:

1. **Grok Bot calls our tools over the web.** It reads the tool list from `GET /api/tools` and calls `POST /api/tools/<name>` with our API key. Nothing to change in our code.
2. **We get an xAI API key.** Set `AGENT=grok`, `XAI_API_KEY` and `XAI_MODEL`; `grok-agent.ts` runs the tool-calling loop for both owner messages and autopilot moments.

Either way, the judges see Grok in the "Agent steps" under each reply, in the How HlelaPlan thinks strip, and in the workflow engine's run log.

## What can be improved

After the hackathon, the first priority is safety (owner login), then the features owners would feel most: voice notes and reminders that actually reach customers.

1. **Owner login and per-shop access.** Sign-in for the dashboard, and Supabase access rules so each shop only ever sees its own data.
2. **Voice notes.** Turn WhatsApp voice notes into text before the agent reads them; many owners would rather talk than type.
3. **Reminders delivered to customers.** Store customer numbers with their consent and send approved reminders on WhatsApp.
4. **A verified WhatsApp Business number.** HlelaPlan's own name in the chat, and approved templates for the first message after 24 quiet hours.
5. **More languages, tested properly.** Setswana, Sesotho, isiXhosa and Afrikaans, each with a speaker checking real shop phrases.
6. **Real power data.** A live load-shedding and load-reduction feed (for example EskomSePush) instead of the simulated schedule.
7. **Supplier orders.** Send the wholesaler list to a supplier, then record the delivery when it arrives.
8. **Net profit.** Track running costs (rent, transport, electricity) for a true profit figure.
9. **Live updates.** Supabase Realtime instead of the dashboard checking every 2.5 seconds.
10. **Faster replies.** Fewer database round trips per step, so a reply lands in about a second.

## Before the event

The one thing that decides the most is how the organisers want Grok Bot Agents connected, so ask them first.

- [ ] Ask the organisers the five questions below
- [ ] Deploy to Vercel with the Supabase keys, `TOOLS_API_KEY` and `ALLOW_DEMO_RESET=true`
- [ ] Create an Inngest Cloud app and add its two keys to Vercel
- [ ] Set up the Twilio WhatsApp sandbox and point it at `/api/whatsapp`
- [ ] Join the sandbox from the demo phone on the morning of the event
- [ ] Connect Grok and run the full demo script with it
- [ ] Sepedi and Tshivenda speakers test 5 phrases each: a sale, credit, stock left, cash-up, who owes me
- [ ] An isiZulu speaker checks every isiZulu demo phrase
- [ ] Rehearse the demo twice, including a reset in between
- [ ] Bring a phone hotspot for internet

**Questions for the organisers**

1. Do we build agents inside the Grok Bot interface, or do we get API keys?
2. Can Grok Bot call our own HTTPS endpoints?
3. Can agents run scheduled tasks, for the 07:00, 16:00 and 19:00 checks?
4. Is the Twilio WhatsApp sandbox allowed in the demo?
5. Do we get access before the event, or only on the day?

## Running the demo

Two screens: the WhatsApp view on a phone (or a second window) and the dashboard on the laptop; the whole story takes about 5 minutes.

**Start it locally**

```bash
npm run dev
npm run engine
```

Open `/dashboard` and `/whatsapp`. The engine's dashboard is at `http://localhost:8288`.

**The script**

1. **Problem (30 seconds):** the paper notebook, money lost to credit, guessing at the wholesaler.
2. **Reset demo**, then **jump to 07:00**. HlelaPlan sends a morning briefing and drafts a reminder for Sipho, 14 days overdue, all by itself.
3. Thandi replies **"Yebo, send it"**. The reminder is approved; nothing goes out without her OK.
4. **"Lerato uthathe izinkwa ezimbili ngesikweletu"** records credit. **"Sipho paid R54"** clears his book.
5. **Jump to 16:00.** A power warning with a checklist arrives on its own (simulated schedule).
6. **Jump to 19:00.** No sales reported yet, so it reminds Thandi.
7. **"Today: bread 6, milk 6, cooldrink 10"**. The cash-up and tomorrow's list follow automatically: R414 sales, R106 gross profit.
8. Show the **How HlelaPlan thinks** strip and the **Autopilot** panel, then the **workflow engine's** run log.
9. **Authority moment:** turn on "Approve reminders without asking", reset, jump to 07:00, and the reminder is approved without asking.

**If something breaks:** the web WhatsApp view needs no WhatsApp, and without the engine the app runs the same steps directly.
