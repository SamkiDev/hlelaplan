# HlelaPlan — Project Plan

**Your business, in order.**
HlelaPlan keeps a spaza shop's stock, credit book and cash-up on WhatsApp, in English, isiZulu, Sepedi or Tshivenda. Powered by Grok Bot Agents.

**Languages:** English, isiZulu, Sepedi (Northern Sotho) and Tshivenda, including messages that mix them with English. We only claim a language because someone on the team speaks it and tests it. Others are future work.

Event: Johannesburg Grok Bot community × WeThinkCode hackathon — build an AI agent for South African small businesses that saves time, money and effort on a real, repeatable task. Test with made-up data, demo live.

---

## 1. The problem

Spaza shop owners run their business from memory and a paper notebook:

- **Credit ("the book") leaks money.** Regulars take bread and airtime on credit. Nobody adds it up, nobody follows up, and the money quietly disappears.
- **Restocking is guesswork.** The owner goes to the wholesaler without knowing what is actually selling. They overbuy slow items, run out of bread, and tie up cash.
- **There is no cash-up.** At closing they don't know what they sold, what it cost them, or what they actually made.
- Business apps are expensive, data-heavy, English-only and built for people with time to type into forms.

## 2. The solution

The owner chats to HlelaPlan on WhatsApp, the app they already use all day, in English, isiZulu or a mix. A Grok agent understands the message, calls the right business action, checks the result and replies. A web dashboard shows the same data at a glance.

## 3. Features, in priority order

| # | Feature | What the owner says | What the agent does | Saves |
|---|---------|---------------------|---------------------|-------|
| 1 | **Credit book** | *"Sipho uthathe izinkwa ezimbili ngesikweletu"* (Sipho took two breads on credit) | Records the debt, shows the balance, flags overdue accounts, drafts a polite reminder **for the owner to approve** | **Money** |
| 2 | **Wholesaler shopping list** | *"What must I buy tomorrow? I have R600."* | Looks at 7 days of sales speed and current stock, builds a list that fits the budget and puts fast sellers first | **Money + time** |
| 3 | **End-of-day sales** (not every sale) | *"Today: bread 6, milk 6, cooldrink 10"* or *"bread 3 left"* | Records the batch, or works out sales from the stock count, then updates stock | **Time** |
| 4 | **Low-stock alerts** | — (proactive) | After every update, warns when an item reaches its minimum level | **Effort** |
| 5 | **Cash-up** | *"Ngenzele i-cash-up yanamuhla"* (do today's cash-up) | Revenue, cost of goods, **gross** profit, best sellers, credit given today | **Time** |
| 6 | Power alerts *(bonus)* | — (proactive) | Simulated outage schedule → preparation checklist. Clearly labelled as simulated. | Effort |

**Why batch sales:** nobody texts every loaf during a rush. Owners report once at closing, or just tell HlelaPlan what's left.

## 4. Agent actions (tools Grok will call)

The backend does the real work and checks everything. The agent only decides which action to call and explains the result.

| Tool | Purpose |
|------|---------|
| `get_products` | List products, prices, costs, stock, minimum levels |
| `record_sales` | Record one or many items sold (single sale or end-of-day batch) |
| `record_stock_count` | Owner reports what's left → infer units sold since the last count |
| `receive_stock` | Record a wholesaler delivery (quantities + unit cost) |
| `get_low_stock` | Items at or below their minimum |
| `get_restock_list` | Suggested shopping list from sales speed, stock and an optional budget |
| `record_credit` | A customer takes goods or cash on credit |
| `record_credit_payment` | A customer pays back some or all of what they owe |
| `get_credit_book` | Balances per customer, oldest unpaid date, overdue flag |
| `draft_credit_reminder` | Data for a reminder message. The owner must approve it, and the agent never sends it on its own. |
| `get_daily_summary` | Cash-up figures for a date |
| `get_power_schedule` | *(bonus)* Next simulated outage for the shop's area |
| `create_power_alert` | *(bonus)* Save and send a preparation alert |

Full schemas go in `docs/tool-definitions.md` (Stage 4).

## 5. Agent rules

- Never invent stock, prices, sales, debts or outage times. Always read them from a tool.
- Only confirm an action after the tool reports success.
- If the product, customer or quantity is unclear, ask. Don't guess.
- Never send a credit reminder, delete a record, change a price or write off a debt without the owner's explicit OK.
- Profit means **gross** profit. Net profit needs rent, transport and other costs we don't track.
- Reply in the language the owner used (English, isiZulu, Sepedi or Tshivenda). Keep it short.

## 6. Demo business (made-up data)

**Thandi's Spaza Shop**, a fictional shop in Johannesburg

| Product | Stock | Sell | Cost* | Min* |
|---------|------:|-----:|------:|-----:|
| Bread | 10 | R18 | R14 | 5 |
| Milk (1L) | 15 | R20 | R16 | 5 |
| Cooking oil (750ml) | 3 | R45 | R36 | 4 |
| Sugar (1kg) | 20 | R28 | R22 | 6 |
| Cooldrink (2L) | 24 | R15 | R10 | 8 |

\*Cost and minimum levels are made up for the demo.

Plus: 7 days of fake sales history (needed for the shopping list), and a credit book with 3 customers. One is overdue, one is recent, and one has partly paid.

## 7. Demo script (about 5 minutes)

Two screens: **`/whatsapp`** (Thandi's phone, ideally a real phone) and **`/dashboard`** (the web app with the demo clock). The story is that HlelaPlan acts **on its own**, and Thandi just replies.

1. **Problem** (30s): the notebook, the money lost to credit, guessing at the wholesaler.
2. **Reset demo**, then **jump to 07:00**. Without being asked, HlelaPlan sends a morning briefing (low stock, what to buy, who owes) and drafts a reminder for Sipho, who is 14 days overdue.
3. Thandi replies **"Yebo, send it"**. The reminder is approved, and nothing goes out without her OK.
4. **"Lerato uthathe izinkwa ezimbili ngesikweletu"** → credit recorded. **"Sipho paid R54"** → his book is cleared.
5. **Jump to 16:00.** HlelaPlan warns about the 18:00 power cut by itself, with a checklist (simulated schedule).
6. **Jump to 19:00.** No sales reported yet, so it reminds Thandi.
7. **"Today: bread 6, milk 6, cooldrink 10"** → the cash-up and tomorrow's list arrive **automatically**.
8. Point at the dashboard's **Autopilot** panel: what it noticed, why, and which tools it called.

### Language testing

| Language | Tester | To do |
|----------|--------|-------|
| isiZulu | (team) | Check every isiZulu demo phrase |
| Sepedi | Friend 1 | Write 5 shop messages (a sale, credit, stock left, cash-up, who owes me) and check HlelaPlan's replies |
| Tshivenda | Friend 2 | Same 5 messages in Tshivenda |

- Tshivenda and Sepedi have far less text online than English or isiZulu, so AI models are usually weaker at them. Test them against Grok **as soon as we get access**. If one isn't reliable, say so in the pitch ("supported, still improving") instead of hiding it.
- Starter words in the prototype's mock agent (friends must confirm): bread *borotho* (Sepedi) / *vhurotho* (Tshivenda), milk *maswi* / *mafhi*, sugar *swikiri* / *swigiri*, cooking oil *makhura* / *mapfura*, credit/debt *sekoloto* / *tshikolodo*.
- Good pitch moment: one sale in isiZulu, one credit in Sepedi and the cash-up in Tshivenda, all on the same shop. Very few apps support Tshivenda.

## 8. Architecture

```
Owner (WhatsApp / demo chat on the web page)
        │
        ▼
Grok Bot Agent ── mock agent during development
        │  tool calls
        ▼
Next.js API routes ── business rules, validation, audit log
        │
        ▼
Supabase Postgres  +  simulated power schedule
        │  Realtime
        ▼
Web dashboard (stock, credit book, cash-up, alerts)
```

- **Claude Code is only the development assistant.** The product never runs on Claude.
- **Mock agent:** a simple rule-based stand-in so the workflows can be tested before Grok access.
- **Grok adapter:** an empty slot until the organisers publish how Grok Bot Agents connect. Don't invent endpoints.
- **Proactive alerts** (low stock, closing-time cash-up, power) run as Vercel Cron jobs.

## 9. Stack

Clickable prototype: `prototype/index.html` (published as a private artifact).

| Piece | Choice | Why |
|-------|--------|-----|
| App | **Next.js + TypeScript** | Dashboard, shop actions (API routes) and WhatsApp webhook in one codebase and one language |
| Data | **Supabase (Postgres)** | Real relational data with constraints. The dashboard polls every 4 seconds so WhatsApp messages show up live (Supabase Realtime is a possible later upgrade). |
| Agent | **Grok** (Grok Bot Agents) | Calls the shop actions as tools. A mock agent stands in until we get access. |
| Hosting | **Vercel** | Public HTTPS URL that Grok and Twilio can reach, plus Cron for proactive alerts |
| Messaging | **Twilio WhatsApp sandbox** | Real WhatsApp for the demo if allowed. The web chat is the fallback. |
| Validation | **Zod** | One schema per action, used both for API checks and Grok tool definitions |
| Tests | **Vitest** | Money and stock rules: no overselling, no overpaying, correct cash-up |
| UI | Plain CSS carried over from the approved prototype | Same look as the prototype, works on small Android screens |

## 10. Build stages

1. ~~Inspect and plan~~ ✅
2–6. ✅ Built 11 Nov: shop actions, Supabase schema, API, WhatsApp webhook, chat + dashboard, 28 tests, README. Grok connection written but untested (no key yet).
2. **Backend:** Supabase schema, demo data, shop actions (sales, stock, credit, restock, cash-up), API routes, tests
3. **Web app:** turn the prototype into the real dashboard and demo chat, wired to Supabase Realtime
4. **Agent prep:** mock agent, Grok adapter slot, `tool-definitions.md`, agent instructions
5. **Testing:** happy paths plus unclear messages, overselling stock, overpaying credit
6. **Docs:** README, setup steps, demo script, Grok integration notes
7. **At the event:** connect Grok, test it on the demo script, rehearse

## 11. Open questions for the organisers

1. Do we build agents inside the Grok Bot interface, or do we get API keys?
2. Can Grok Bot call our own backend URLs? If so, we need a public URL: Render, Railway or an ngrok tunnel.
3. Can agents run scheduled or background tasks, for proactive alerts?
4. Is WhatsApp (Twilio sandbox) allowed, or should the demo stay inside Grok Bot or our web page?
5. When do we get access: before the event or on the day?
