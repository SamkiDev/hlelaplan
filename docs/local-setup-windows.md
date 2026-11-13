# Running HlelaPlan on Windows (local setup + troubleshooting)

Written after a full local setup on Windows 11 with Node v22.15 and npm 10.9.
Follow this instead of the two-line "Run it" block in the README if anything fails.

## 1. Prerequisites

- Node 22.x (worked: v22.15.1)
- Git
- PowerShell (Windows Terminal)

## 2. One-time setup

```powershell
cd "C:\Users\smalu\OneDrive\Documents\Default Project\hlelaplan"
npm ci
```

Use `npm ci` (not `npm install`) so the lockfile is respected and `node_modules` is rebuilt from scratch.

### PowerShell blocks `npm` ("npm.ps1 ... is not digitally signed")

If `npm` fails with `PSSecurityException` / `UnauthorizedAccess`, your execution policy is `AllSigned`.
Fix for your user only (no admin needed):

```powershell
Set-ExecutionPolicy -Scope CurrentUser RemoteSigned -Force
```

Undo with `Set-ExecutionPolicy -Scope CurrentUser Undefined`.

## 3. Running it

### Fast mode (use this for demos)

```powershell
npm run build
npm start
```

Open http://localhost:3000. Pages are precompiled, so navigation is instant.

Caveats:

- Re-run `npm run build` after code changes.
- The in-memory store resets when the server restarts (demo data reseeds itself).
- `npm start` must not run at the same time as `npm run dev`.

### Dev mode (hot reload, slower)

```powershell
npm run dev
```

Routes compile on first visit, so the first load of `/`, `/whatsapp` and `/dashboard` takes
several seconds each. That is normal, not a bug.

### Workflow engine (optional)

`.env.local`:

```bash
INNGEST_DEV=1
```

Then, in a second terminal:

```powershell
npm run engine   # dashboard at http://localhost:8288
```

Without `INNGEST_DEV=1` (and without an engine running) the app runs the same steps directly.
Nothing breaks; you just lose the workflow dashboard and durable steps.
If the engine is unreachable while `INNGEST_DEV=1`, the app logs
"Workflow engine not reachable, running directly instead" and falls back.

## 4. Troubleshooting

### The page opens but has no styling / "only HTML"

Symptom: HTML loads, but `/_next/static/css/app/layout.css` and
`/_next/static/chunks/*.js` return **404**.

Cause: two `next dev` processes are running against the same `.next` directory.
The second one silently starts on port 3001 ("Port 3000 is in use ... using 3001 instead")
and the two corrupt each other's build output.

Fix:

```powershell
# list dev servers
Get-CimInstance Win32_Process |
  Where-Object { $_.CommandLine -match 'next(.cmd)?\s+dev|next\\dist\\bin\\next' } |
  Select-Object ProcessId, CommandLine

# stop them (use the node PIDs, then the cmd PIDs)
Stop-Process -Id <pid1>,<pid2> -Force

Remove-Item -Recurse -Force .next
npm run dev      # exactly one instance
```

Then hard-refresh the browser (`Ctrl+Shift+R`).

Never run `npm run dev` when a dev server is already running. If the log says it is using
port 3001, find and kill the other instance.

### `npm run typecheck` fails: "Could not find a declaration file for module 'inngest'"

Cause: a half-written `node_modules` (for example an interrupted install).
Check with:

```powershell
Test-Path node_modules/inngest/index.d.ts   # must be True
```

Fix:

```powershell
Remove-Item -Recurse -Force node_modules
npm ci
```

### Port 3000 already in use

```powershell
Get-NetTCPConnection -LocalPort 3000 -State Listen | Select-Object OwningProcess
Stop-Process -Id <pid> -Force
```

### Everything is slow

Measured on this machine (OneDrive folder, Windows 11):

| Setup | `/` | `/whatsapp` | `/dashboard` | Chat reply |
|---|---|---|---|---|
| `npm run dev` (cold) | 35.6 s | 6.1 s | 2.3 s | ~1.8 s |
| `npm start` + Inngest engine | 246 ms | 1488 ms | 4319 ms | ~25 s (queued) |
| `npm start`, no engine | ~78 ms | ~100 ms | ~120 ms | ~700 ms |

What each cause is:

- **Dev mode compiles on demand.** That is the 35s first load. Use `npm run build` + `npm start`
  for demos.
- **The Inngest dev engine is the biggest drain here.** Its own log had **97** queue operations
  taking over a second, worst **11.1 s**, plus trace-export timeouts and repeated
  "cron health check failed". While it ran, `next start` took **164.5 s** just to become ready;
  without it, 26.9 s. It also polls `/api/inngest` continuously.
  Leave `INNGEST_DEV` commented out for normal demos. Only enable it for the segment where you
  show the workflow dashboard, and expect the rest of the app to feel heavier meanwhile.
- **OneDrive syncs and locks files.** If dev feels flaky or the watcher misses saves, move the
  repo to `C:\dev\hlelaplan` (git history moves with the folder).
- Optional: exclude the repo folder from Windows Defender real-time scanning.

### Testing on a phone (same Wi-Fi)

Open `http://<pc-ip>:3000`. Next.js prints the network URL on startup.
Next 15.5 logs a cross-origin warning for `/_next/*`; if assets ever fail to load from a
phone, add `allowedDevOrigins` to `next.config.ts` (dev only).

### Voice input

The **Today** page starts with a large recorder. Tap the mic, speak, check the words, then send —
the same `/api/chat` pipeline and shop tools run, so the dashboard and WhatsApp stay in step.
Replies can be read out loud with the browser's speech engine.

- **Local languages need the server voice.** Chrome's built-in recogniser advertises isiZulu,
  Sepedi and Tshivenda, then quietly transcribes them as English. Whisper (OpenAI/Groq) cannot
  hear them either — only Afrikaans. The recorder therefore sends every language to
  `/api/voice/transcribe` when a server engine is configured.
- **Set up the free Gemini key (recommended, no card):**
  1. Open <https://aistudio.google.com/apikey> and create an API key.
  2. Add `GEMINI_API_KEY=...` to `.env.local`.
  3. Restart `npm start`. The recorder should show
     “Server voice · Gemini · all five languages”.
  Gemini supports isiZulu, Sepedi, Tshivenda, Afrikaans and English. The free tier is enough for
  testing a shop. `STT_MODEL` defaults to `gemini-3.1-flash-lite` (the free tier currently answers
  “high demand” on the larger Flash models); change it if Google renames models.
- **Whisper route (optional).** `STT_PROVIDER=openai` with `STT_API_KEY` still works for English
  and Afrikaans only. The recorder now warns instead of silently returning English for the other
  languages.
- **On a phone over plain `http://<pc-ip>:3000`** the browser blocks the microphone, because it
  only allows it on HTTPS or localhost. Until the app is deployed behind HTTPS, use the phone
  keyboard's microphone key to dictate into the "Or type it here" box. Android's Gboard supports
  isiZulu and other local languages.
- **On the laptop** use `http://localhost:3000`; the mic works there without HTTPS.
- Real **WhatsApp voice notes** still need the WhatsApp channel connected first. Once Twilio is
  live, the same transcription endpoint can be pointed at downloaded voice notes.

## 5. Useful commands

| Command | What it does |
|---|---|
| `npm test` | 37 tests: money, stock, credit, autopilot |
| `npm run typecheck` | TypeScript, no emit |
| `npm run build` | Production build |
| `npm start` | Serve the production build |
| `npm run dev` | Dev server with hot reload |
| `npm run engine` | Inngest dev engine (:8288) |

## 6. Demo checklist

1. `npm run build && npm start` (or `npm run dev`)
2. Open `/dashboard` and `/whatsapp` side by side
3. Dashboard: **Reset demo** → clock to 06:30
4. Jump to **07:00** → morning briefing + Sipho reminder arrive on their own
5. Phone view: "Yebo, send it" → "Lerato uthathe izinkwa ezimbili ngesikweletu" → "Sipho paid R54"
6. Jump to **16:00** (power warning), then **19:00** (closing nudge)
7. "Today: bread 6, milk 6, cooldrink 10" → cash-up + tomorrow's list
