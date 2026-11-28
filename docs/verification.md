# Verification

## Executed locally

| Check | Result |
|---|---|
| Clean dependency installation | `npm ci` succeeded offline in a separate clean directory using the lockfile and available package cache. |
| Frontend, API and backend type checking | `npm run typecheck` exited 0. Strict TypeScript checks cover the UI, API, storage modules and server. |
| Static analysis | `npm run lint` exited 0 (TypeScript unused local and parameter checks). |
| Automated domain, database and API suite | `npm test` passed 31 tests, 0 failed, 0 skipped. Uses Node's test runner and esbuild. |
| Production compilation | `npm run build` exited 0 with Vite 7.3.5 and esbuild 0.27.7. |
| HTTP startup and persistent storage | `node scripts/restart-check.mjs` passed. A new process served the main screen with no keys, wrote a delivery, stopped, restarted, and recovered exactly one record. A second session had an empty ledger. |
| Secondary browser workflows | Installed Edge rendered the production bundle, entered and confirmed records, and queried the production HTTP server with real SQLite. Browser/API traffic used a local Node relay under sandbox loopback restrictions. Worker registration, attendance, payment, stock consumption, expense settlement, progress notes, incident follow-up, and daily report passed. |
| Optional hosted storage | Tests used a simulated hosted database response to verify conflict retries and missing configuration. |

## Feature acceptance

| Feature | Evidence |
|---|---|
| Delivery draft and corrections | English, Devanagari Hindi and Hinglish parser tests. 100/92/3 gives 8 missing, 89 usable. A contextual correction preserves the supplier and damage, producing 5 missing and 92 usable. |
| Confirmation, cancellation and related intents | Tests confirm stable operation IDs, no premature mutation, replay protection and all-or-nothing batch writes. Ambiguous input can be completed or cancelled. |
| Inventory | Receipts and consumption are validated together. Test data with 95 received, 3 damaged, and 12 consumed produced 80 bags of usable stock. |
| Worker records, attendance and wages | Earned wages, attendance at the registered rate, payments, and outstanding balances are tested. The ₹4,200/₹2,000 demonstration returns ₹2,200. Duplicate daily attendance and overpayment are rejected. |
| Reminders | Tests create an IST reminder, reschedule its original ID and replay a prior change safely. Upcoming and overdue entries are derived from stored timestamps. Browser notifications depend on permission, device and an open page. |
| Expenses | Domain tests cover daily versus all-date totals, unpaid expenses, settlement and wage expenditure counted once. |
| Progress and safety | Browser and API tests add tasks, updates, incidents and follow-ups and exercise the date-filtered reports. |
| Demo isolation | Tests seed and reset the demo ledger, verify a second seed is safe, and check the personal ledger is untouched. |
| Security controls | API tests check session isolation, invalid quantities, conflicting IDs, cross-origin writes, monetary precision and transaction rollback. Database contents and secrets are excluded from the ZIP. |
| Dashboard and reports | UI derives stock, discrepancies, wage totals, attendance, expenditure, activity and reminders from the current ledger. Browser scenarios include stock and daily reports. |

## External checks and operating limits

- Docker and Compose were unavailable on this computer. The production Node process was tested directly. The included GitHub Actions workflow runs Compose validation, builds the container and checks its health when run on GitHub.
- Playwright was unavailable in the local npm cache, and registry DNS failed. The included Playwright configuration and spec share their core scenario with the browser test runner. To run on a networked test checkout after building, use `npm install --no-save --package-lock=false @playwright/test`, `npx playwright install chromium`, then `npx playwright test`.
- Real microphone capture, regional accent accuracy, noisy-site recognition, physical phone behaviour, audible synthesis and operating-system notification delivery require device checks. Automated tests can inject recognition results and errors to exercise the application response.
- `npm audit` could not fetch current advisories (registry DNS failure). A vulnerability-free dependency set cannot be certified from this run.
- The app was built with the available Node 26 runtime. Docker and CI target Node 24. Public GitHub publication, Vercel hosting, live Supabase credential verification and YouTube upload were outside the authorized local actions.
- Site identity is browser-based. Conversation drafts and recent turns are kept in per-tab session storage. Business records are persisted server-side. Shared accounts use authenticated SQLite site membership. Automatic backups and closed-page push delivery are outside this build.


Two isolated browser sessions verified invitations, shared records, logout, returning sign-in and appearance persistence. Concurrent different-ID submissions from two authenticated supervisors produced HTTP 200 and 409, with one delivery stored. A different delivery slip was accepted.
