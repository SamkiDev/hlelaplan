# Deploy HlelaPlan to Vercel

The deployed app is the same Next.js app: `/whatsapp` and `/dashboard` share one shop, the voice
recorder works over HTTPS, and Twilio can reach `/api/whatsapp`.

Two things change on Vercel:

1. **Use Supabase.** Serverless functions don't share memory, so the in-memory demo store would
   give each visitor a different shop and lose changes. Supabase keeps one shop.
2. **Set `CRON_SECRET`.** The autopilot endpoint must not be open on a public URL.

## 1. Create the database (5 minutes)

1. Sign in at <https://supabase.com> and create a free project (any name, nearest region:
   **Europe (Frankfurt)** or **Africa (Johannesburg)** if offered).
2. Open **SQL Editor**, paste the whole of [`supabase/schema.sql`](../supabase/schema.sql), and run it.
   It creates the tables, constraints and the `apply_changes` transaction function.
3. Open **Project Settings → API** and copy:
   - **Project URL** — the `SUPABASE_URL` value (a bare `https://xxxx.supabase.co` is fine).
   - **service_role** secret key — the `SUPABASE_SERVICE_ROLE_KEY` value. This is server-only;
     never put it in a `NEXT_PUBLIC_` variable or commit it.
4. Leave Row Level Security on. The app only uses the service role key from the server.

The demo shop seeds itself on the first page load.

## 2. Import the repo into Vercel

1. Push this repo to GitHub (already at `SamkiDev/hlelaplan`).
2. In Vercel, **Add New → Project → Import** the repo. Framework preset: **Next.js**.
3. Add the environment variables below before pressing **Deploy**.

### Required

| Variable | Value |
|----------|-------|
| `SUPABASE_URL` | Your Supabase project URL |
| `SUPABASE_SERVICE_ROLE_KEY` | Supabase service_role key |
| `GEMINI_API_KEY` | Free key from [aistudio.google.com/apikey](https://aistudio.google.com/apikey) — this is what lets the recorder hear isiZulu, Sepedi, Tshivenda and Afrikaans |
| `CRON_SECRET` | A long random string, e.g. run `openssl rand -hex 32`. Vercel Cron sends it as `Authorization: Bearer …` |
| `ALLOW_DEMO_RESET` | `false` on a real shop. Set `true` only while demoing, so the **Reset demo** button works on Supabase |

### Recommended

| Variable | Value |
|----------|-------|
| `TOOLS_API_KEY` | Long random string. External agents must send `x-hlelaplan-key`. The dashboard still works because same-origin browser requests are allowed |
| `AGENT` | `mock` (default) or `grok` |
| `XAI_API_KEY`, `XAI_MODEL` | Only with `AGENT=grok` |
| `STT_PROVIDER` | `gemini` is detected automatically from `GEMINI_API_KEY`; set it only to force a provider |
| `STT_MODEL` | Defaults to `gemini-3.1-flash-lite` |

### WhatsApp (Twilio sandbox)

| Variable | Value |
|----------|-------|
| `TWILIO_ACCOUNT_SID` | From the Twilio console |
| `TWILIO_AUTH_TOKEN` | From the Twilio console; also used to verify webhook signatures |
| `TWILIO_WHATSAPP_FROM` | e.g. `whatsapp:+14155238886` |
| `OWNER_WHATSAPP` | The owner's number, e.g. `whatsapp:+27821234567` |

After the first deploy, set the Twilio sandbox **“When a message comes in”** webhook to:

```
https://<your-project>.vercel.app/api/whatsapp
```

Method: **POST**. Leave the status callback empty.

### Workflow engine (optional, Inngest Cloud)

**Easiest: the Vercel Marketplace integration.** Open
<https://vercel.com/marketplace/inngest>, add it to this project for **Production**, and finish the
install. It provisions an Inngest account, sets `INNGEST_EVENT_KEY` and `INNGEST_SIGNING_KEY`, and
syncs `https://<your-project>.vercel.app/api/inngest` on the next deployment. Use the Inngest
dashboard link from the integration to watch runs.

**Manual:** create an app at <https://app.inngest.com>, then set `INNGEST_EVENT_KEY` and
`INNGEST_SIGNING_KEY` and sync `https://<your-project>.vercel.app/api/inngest`.

With the engine connected, the autopilot runs at 07:00, 16:00 and 19:00 Johannesburg time from
Inngest itself, and every owner message is a durable workflow. Without Inngest, the app runs the
same steps directly and the daily Vercel Cron drives the morning briefing.

## 3. Deploy

Press **Deploy**. When the build finishes, open the URL and check:

> Environment variables are read when a deployment is created. If you add or change one later,
> redeploy (`vercel --prod`) — existing deployments keep the old values.


- `/dashboard` shows Thandi's shop and the voice recorder says
  **Server voice · Gemini · all five languages**.
- A sale typed in `/whatsapp` appears on `/dashboard` within a refresh, and the other way round.
- `https://<your-project>.vercel.app/api/state` returns `"store": "supabase"` (not `"memory"`).

If `store` says `memory`, the Supabase variables are missing or wrong; fix them and redeploy.

## 4. Phone microphone

Vercel gives you HTTPS, so the browser mic works on a phone at
`https://<your-project>.vercel.app/dashboard`. That was not possible over
`http://<pc-ip>:3000`.

## 5. Autopilot schedule

[`vercel.json`](../vercel.json) registers one daily cron:

```json
{ "path": "/api/autopilot", "schedule": "0 5 * * *" }
```

`05:00 UTC` is `07:00` in Johannesburg — the morning briefing. Vercel Hobby allows cron jobs to
run once a day; for the 16:00 power warning and 19:00 cash-up during a demo, use the **demo clock**
in the dashboard, or connect Inngest Cloud for a fuller schedule.

Trigger it by hand at any time:

```bash
curl -H "Authorization: Bearer $CRON_SECRET" https://<your-project>.vercel.app/api/autopilot
```

Without `CRON_SECRET`, the endpoint returns `503` in production on purpose.

If you deployed with the CLI, pushes to GitHub do not redeploy automatically. Run `vercel git connect`
once, or deploy with `vercel --prod` after each push.

## 6. Security notes

- The dashboard, `/api/chat` and `/api/settings` are public like any web app; anyone with the URL
  can use the demo. Don't put real customer data in a public demo.
- `/api/tools/*` refuses non-browser requests in production unless they carry
  `x-hlelaplan-key: <TOOLS_API_KEY>`. The dashboard's own writes are same-origin, so they keep
  working.
- `/api/reset` only works when `ALLOW_DEMO_RESET=true` on Supabase.
- Twilio requests are signature-checked when `TWILIO_AUTH_TOKEN` is set. Always set it.
- `SUPABASE_SERVICE_ROLE_KEY`, `GEMINI_API_KEY`, `XAI_API_KEY`, `TWILIO_AUTH_TOKEN`,
  `CRON_SECRET` and `TOOLS_API_KEY` are server-only. Never prefix them with `NEXT_PUBLIC_`.

## CLI alternative

```bash
npm i -g vercel
vercel login
vercel link
vercel env add SUPABASE_URL production
vercel env add SUPABASE_SERVICE_ROLE_KEY production
vercel env add GEMINI_API_KEY production
vercel env add CRON_SECRET production
vercel env add ALLOW_DEMO_RESET production
vercel --prod
```

`vercel env add` reads the value from stdin, so paste it when prompted.

## Troubleshooting

| Symptom | Cause |
|---------|-------|
| `store` is `memory` after deploy | Supabase variables missing or the schema wasn't run |
| Voice says “isn't switched on yet” | `GEMINI_API_KEY` missing, or the deployment wasn't rebuilt after adding it |
| Voice says “free speech service is busy” | Gemini free-tier demand spike; the app already retries once |
| Autopilot returns `503` | Set `CRON_SECRET` |
| Inngest shows no functions after a deploy | Open the app in Inngest and choose **Resync**, or `POST https://api.inngest.com/v2/apps/hlelaplan/syncs` with `{"url":"https://<your-project>.vercel.app/api/inngest"}` and the signing key as a Bearer token |
| Dashboard writes say “Not authorised” | A proxy is stripping `Origin`/`Sec-Fetch-Site`; set `TOOLS_API_KEY` and send it, or use the app directly |
| WhatsApp returns 403 | `OWNER_WHATSAPP` doesn't match the sender, or the Twilio signature check failed |
