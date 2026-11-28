# SiteSathi

Your Site, Your Voice, Your Companion.

SiteSathi is a voice-first construction register for a supervisor in India. Speak or type in English, Hindi or Hinglish, review the extracted quantities, and confirm to update the site. A new personal workspace starts empty. Use Settings to enter a separate demo workspace and load sample records.

## Start with Docker

From the directory containing `docker-compose.yml` run:

```sh
docker compose up --build
```

Open **http://localhost:3000**. The initial build needs access to Docker Hub and the npm registry. Startup requires no API keys or environment file. The named volume `site-data` preserves SQLite records when the container is recreated. `docker compose down` stops the app and retains the volume. The health endpoint is `/healthz`.

## Start from the ZIP

The release includes a compiled web client and Node server under `dist/`. With Node.js 24.13+ or 26 installed, extract the archive, open a terminal in the SiteSathi folder, and run:

```sh
node dist/server.mjs
```

Open **http://localhost:3000**. This route needs no package installation or network for data entry via text. Microphone recognition can still depend on the device's speech service. Keep using the same browser profile and address to return to the same workspace.

## Build and verify from source

```sh
npm ci
npm run typecheck
npm run lint
npm test
npm run build
node scripts/restart-check.mjs
npm start
```

Use `npm.cmd` on Windows if the PowerShell script execution policy blocks `npm.ps1`. After starting the backend, you can run `npm run dev` in another terminal for Vite hot reload. The Vite development server proxies API calls to port 3000. Production serves both the built frontend and the API on the same origin. Server options are documented in `.env.example`; set them in your shell or use Node's `--env-file` switch explicitly.

## First demo

1. Choose your preferred language and open the dashboard.
2. Click the microphone, allow browser access and say “Sharma se 100 cement bags aane the, 92 aaye aur 3 damaged hain.” Review 8 missing and 89 usable.
3. Say “Nahi, 92 nahi, 95 bags aaye hain.” Verify 5 missing and 92 usable. Say “Haan, save kar do.” Open Inventory.
4. Say “Monday subah 10 baje supplier ko call karna yaad dilana.” Check the absolute date in India time and confirm. Say “Monday ki jagah Tuesday subah 11 baje kar do” and confirm the change.
5. Say “Ramesh ki total majdoori 4200 rupaye hai aur 2000 de diye hain.” Confirm, then ask “Ramesh ko kitne paise dene baaki hain?” Starting from an empty worker record, the answer is ₹2,200.

For a timed walkthrough, see [the demo script](docs/demo-script.md). The [five-slide PDF](docs/SiteSathi-pitch.pdf) and [editable pitch outline](docs/pitch-outline.md) cover the problem, audience, running costs and proposed pilot.

## Voice, language and reminders

Use a browser exposing SpeechRecognition or webkitSpeechRecognition, such as a supported Chrome build. Microphone access requires localhost or HTTPS and permission. Recognition quality, supported languages and availability depend on the browser, OS, installed voices, speech provider and network. The browser may send audio to its speech provider. SiteSathi itself processes transcripts locally and does not store audio. The editable text box uses the same parser. For a noisy site, check the transcript, numbers and supplier before confirming. Voice commands use a bounded grammar; use the structured forms for entries the parser cannot resolve.

All business dates use Asia/Kolkata. Allow notifications through Settings for browser alerts where supported, and keep SiteSathi open. Browser suspension or a closed page can delay alerts. Persisted overdue reminders are visible when you return.

## Architecture and storage

| Location | Purpose |
|---|---|
| `app/page.tsx`, `app/globals.css` | Language selection, speech input/output, session state, draft preview, navigation and site dashboard |
| `app/Operations.tsx`, `lib/operations.ts` | Worker, attendance, payment, consumption, expense, task, incident and report workflows |
| `lib/voice.ts`, `lib/conversation.ts` | Deterministic language parsing, contextual corrections, confirmation and query handling |
| `app/api/site/route.ts`, `lib/site-model.ts`, `lib/site-store.ts` | Session isolation, validation, idempotent operations and database transactions |
| `server/`, `api/` | Local Node HTTP server and optional hosted function adapter |
| `tests/`, `e2e/`, `scripts/` | Domain, API, browser and restart checks |
| `docs/` | Acceptance plan, verification report, pitch deck and demonstration script |

React and Vite compile the web app. A TypeScript Node backend uses the built-in SQLite driver, keeping a single production runtime. The local app uses ordinary CSS and the Node test runner. Core workflows have no dependency on Supabase, Firebase or a paid speech or LLM API.

GET `/api/site` opens the browser workspace and returns its registers. POST accepts a JSON operation with a stable UUID and validated fields; successful mutations return the updated registers. Storage groups the site's entities in a versioned transactional ledger, preserving atomic stock and wage checks within a write. The workspace is identified by a high-entropy HTTP-only cookie. Personal mode belongs to a single browser profile. Team mode uses individual supervisor accounts and a shared register. Clearing browser cookies removes access from that profile. Personal records have no account recovery. Team members can sign in on another device. Back up the data volume and retain the browser profile before relying on it for ongoing records.

## Deployment and GitHub submission

A single Docker host with persistent disk supports the local storage setup. Place it behind an HTTPS reverse proxy for a field deployment and set PUBLIC_ORIGIN to the exact browser origin. The default Compose port binds to loopback. A site open from a phone needs a reachable HTTPS hostname for voice access.

The optional Vercel adapter uses hosted PostgreSQL. Apply the included Supabase migration, then configure SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY as **server-side** environment variables. Never use a VITE_ prefix on secrets. Configure Node 24.x, install with `npm ci`, build with `npm run build`, and publish `dist/web`. Local SQLite is unsuitable for durable serverless storage. Remote deployment and real hosted persistence require separate verification in the target account.

For the competition, review the files locally, create a GitHub repository when ready to publish, and push only the source and documentation. Exclude local databases, .env files, node_modules, test profiles and credentials. From a fresh clone, run the Compose command and open the main screen before submitting the repository link. Record the real demo and upload the video according to the contest instructions. Verification details are in [the test report](docs/verification.md).



## Supervisor accounts and appearance

Choose **Settings → Theme** to use Light, Dark or the device preference. The choice is saved separately on each device.

For a shared register, the first supervisor creates a site with a username and password. The site owner generates an invitation and sends it privately to another supervisor. The invited supervisor opens the same SiteSathi server, joins with the code, and chooses their own credentials. Returning supervisors use Sign in. Each member can work on the site's register. Personal and demonstration records stay in their original workspaces.

All phones must connect to the **same HTTPS site address**. On a phone, localhost refers to that phone. Running separate copies creates independent databases. The shared-account feature uses the SQLite server and persistent volume. The optional hosted Supabase adapter supports personal/demo storage; it does not supply authentication for shared sites.

Confirmed shared-site entries are compared inside the SQLite write transaction. Different client IDs cannot bypass a match. For deliveries, enter the supplier's slip number in Inventory when available. Two different slips can identify otherwise identical loads. Without a slip, matching supplier, material, unit, date and counts are treated as one delivery. Different descriptions or inconsistent source details can still require supervisor review.
