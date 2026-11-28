# Build and acceptance plan

The primary user is a site supervisor with one phone. Choose a language, speak or type a site update, inspect the proposed quantities, correct them and confirm. A separate demo workspace keeps practice entries out of the working register.

| Area | Acceptance check |
|---|---|
| Delivery | 100 ordered, 92 received and 3 damaged gives 8 missing and 89 usable. Correct to 95, review 5 missing and 92 usable. Save exactly once. |
| Labour | Earn ₹4,200 and pay ₹2,000 for Ramesh. Confirm. Query ₹2,200 outstanding after reload. Register role, rate, attendance and later payments without overpayment. |
| Reminders | Parse a weekday and clock time in IST, show the date, confirm, then change the same reminder to Tuesday 11 AM. Show overdue items and allow completion. |
| Materials and money | Consumption reduces only available stock. Search named suppliers/materials and workers. Expense totals exclude duplicate wage payment entries. |
| Progress and safety | Confirm a dated task with status and note, and a brief incident with follow-up details. Reports show saved records for the selected date. |
| Speech | Handle live recognition output, denied permission and unsupported browsers; typed input follows the same conversation logic. |
| Privacy and integrity | Independent browser profiles have isolated ledgers. Reject malformed and cross-origin writes. Demo reset cannot touch personal records. |
| Startup | Open the dashboard without keys or an environment file. SQLite survives restart. Compose exposes port 3000 with a persistent volume. |

Implementation order: deterministic parser and tests; transactional mutation validation; language and speech controls; site registers; integration and browser checks; clean build, review and submission evidence. Core local operation uses React, Vite, TypeScript and a Node server with built-in SQLite. Using one runtime keeps the production image independent of Python packages and optional external services.

