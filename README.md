# MediLoop RESCUE — Milestone 3

An academic, fictional medicine-access coordination prototype. No actual medicine sales, prescriptions, dispensing, payments or medical advice. Built from the supplied SRS (see docs/).

## Start locally (Node.js 22+)
Create a dedicated PostgreSQL database (local PostgreSQL or hosted Neon). Do not share it with a real application. Create .env.local with DATABASE_URL set to the connection string and DEMO_PASSWORD set to a private demo password. For remote hosted database connections, use the provider's TLS connection URL. Do not commit .env.local.

```sh
npm ci
npm run db:seed
npm run db:history
npm run dev
```
Open http://localhost:3000. Seed is non-destructive and inserts missing demo records; it does not change existing usernames/passwords or inventory. Use the configured DEMO_PASSWORD for all demo accounts.

| Account | Role |
|---|---|
| patient@mediloop.demo | Customer |
| patient2@mediloop.demo | Second customer for conflict tests |
| pharmacya@mediloop.demo | Greenway Pharmacy |
| pharmacyb@mediloop.demo | CarePoint Pharmacy |
| pharmacyc@mediloop.demo | WellSpring Pharmacy |
| pharmacyd@mediloop.demo | CityCare Pharmacy |
| admin@mediloop.demo | Dispatcher |

For reset on an **isolated demo database only**, run with ALLOW_DEMO_RESET=yes and the desired DEMO_PASSWORD: npm run db:reset. This deliberately deletes demo orders, quotes, accounts, sessions and inventory. Do not reset a shared/production health database.

## Demo walkthrough
1. Sign in as customer; SmartFulfill → Load SRS example → Calculate fulfillment.
2. A=10, B=15, C=10. A supplies A and C; B supplies B. Medicine subtotal ৳270.00; demo route 7.0 km; base ৳40.00 + distance ৳84.00 + extra pickup ৳15.00 = delivery ৳139.00; total ৳409.00.
3. Create demo order within two minutes. One master order with two pharmacy tasks, stock held for up to 30 minutes while awaiting confirmation.
4. Sign out and sign in to Pharmacy A, then B. Confirm and mark prepared. Each sees only its own tasks. Use separate browser profiles for concurrent role demos.
5. Sign in as Admin, simulate pickup (stock is committed) and delivered.
6. Return to customer and inspect the audit timeline. Try changing a pharmacy's price or quantity between quote and checkout to demonstrate stale-quote rejection; try rejection to show full stock release.

## Development and tests
```sh
npm run typecheck
npm test
npm run build
npm start
```
Integration test: on a freshly seeded dedicated database, start production or dev server, set TEST_URL and DEMO_PASSWORD in the shell, then run node tests/integration.mjs. This test deliberately creates orders, changes inventory, and requires the original seed data. Never run on a real database.

## GitHub and Vercel
No external repository or production deployment has been created by this package. Create a single faculty-accessible canonical repository under Developer A's actual GitHub account, then in this project directory:

```sh
git init -b main
git add .
git commit -m "feat: implement MediLoop RESCUE milestone 1"
git remote add origin YOUR_GITHUB_REPOSITORY_URL
git push -u origin main
```

Import the repository in Vercel, select Next.js, use Node.js 22 or newer, and configure DATABASE_URL in Production and Preview. Use an isolated demo database per environment if possible. Seed that database from a local terminal using its DATABASE_URL and DEMO_PASSWORD; the deployed application needs DATABASE_URL only, not the seeding password. The password is hashed with salted scrypt and sessions use hashed random opaque tokens. Vercel builds via npm run build. The About build page displays the linked commit SHA when supplied by Vercel. Do not share demo account passwords publicly. Confirm the production health endpoint, role sign-ins, exact SRS test and full lifecycle before faculty presentation.

For the next milestone, add features through separate Developer B branches/PRs (see docs/CONTRIBUTING.md). F03 is implemented locally. F04 and F05 remain planned.

## Implementation choices
- Pure deterministic bounded optimizer enumerates pharmacy subsets and route permutations; integer paisa and tenths of kilometers avoid currency drift.
- PostgreSQL constraints plus transaction-scoped global advisory lock serialize demo writes to avoid overselling. This is intentionally simple for the six-pharmacy academic limit, not high-scale architecture.
- Active holds expire on the next authenticated transactional request; no background worker. Once all pharmacies confirm, holds persist until pickup or pre-pickup cancellation.
- Drizzle typed catalog reads; parameterized pg SQL for atomic writes and migrations. Data is never persisted to client storage.
- Demo user roles are seeded; no public signup. No real route API, fees or medicine identifiers.
- No actual deployment or developer-authored Git history is claimed.

## F03 · Shortage Intelligence

The local feature branch is `feature/m3-shortage-intelligence`. This workspace originally had no Git history. No publication or deployment is needed for the demonstration. Do not stage environment files.

### Updating an existing demo (PowerShell)

Use Node 22+ and a dedicated PostgreSQL database. Stop an existing Next.js server before rebuilding or switching between dev and production on the same port. Keep the original DATABASE_URL and DEMO_PASSWORD in .env.local.

```powershell
Set-Location E:\MediLoop_Project
npm run predev
npm run db:migrate
npm run db:history
npm run dev
```

On this Windows machine predev starts the locally installed portable server if needed. Other installations should start their configured PostgreSQL service first. A new database needs `npm run db:seed` before `npm run db:history`. No new app dependencies are required. The migration is additive. The separate fictional history seed skips existing dates, includes 42 recent days for A–K and four for L on a fresh database, and adds one sample delivery per site for DEMO-F. Rerun it to populate more recent days for a later demonstration. It never resets inventory or orders.

### Data and method

- The fulfilled_daily view aggregates delivered order lines by pharmacy, exact product and Dhaka pickup day. Matching PICKUP movements are grouped before joining, so duplicate events cannot multiply quantities. Canceled orders, adjustments, holds and undelivered pickups are excluded.
- The analysis uses the previous 42 completed calendar days. Fulfilled units replace fictional units for the same day. After the first fulfilled day, otherwise unrecorded days count as zero. Earlier missing observations are skipped. A minimum of 14 observations is required. The simulator stays unavailable for unknown forecasts.
- SMA averages the latest seven observations. WMA gives them weights 1 through 7. SES starts at the first observation and updates the level with 30% weight on each new value. Each model predicts the last seven observations one at a time from prior values only. Lowest mean absolute error wins, then lowest root mean squared error, then SMA, WMA, SES in that order. The selected rate is refitted on all observations and held constant. These statistical estimates are not clinical rules or guarantees.
- Available units exclude active reservations. Expired unconfirmed holds are discounted without changing records. Cover is available divided by daily demand, excluding future arrivals. Zero demand has unlimited cover. Tomorrow is day one. Scheduled units arrive before daily demand. The first unmet day marks the shortage. Balances stop at zero and unmet units do not become backorders.
- Risk always considers 30 days, including when inspecting shorter windows. Optional server variables RISK_CRITICAL, RISK_HIGH and RISK_MEDIUM default to 2, 5 and 10 days and must increase strictly within 1–30. Later gaps and no gaps are low risk. The selected 1–30 day window controls charts, unmet demand, ending balances and sharing estimates.
- Only admins see alternative sites. Candidates must be active, low risk, carry the identical product and cover their own demand throughout the chosen horizon. Shareable whole units are capped at the lowest projected balance including today. Estimates assume availability now, omit logistics, and never initiate orders or transfers.
- GET /api/shortage reads live forecasts. POST /api/shortage/simulate runs a read-only scenario. Admin PATCH /api/shortage/schedule sets units for one future date or removes it with zero. Dates are planning assumptions only and do not receive stock automatically. Admin POST /api/shortage/snapshot saves forecast_runs and shortage_alerts. The overview shows the newest 100 alert entries. There are no background jobs. All endpoints use the existing session cookie. Operators are scoped to their pharmacy and customers have no analytics access.

### Faculty walkthrough

1. Open http://localhost:3000/shortage after signing in as Admin. Review the network totals and risk distribution. Save a forecast and expand the alert history.
2. Search DEMO-D and open Greenway Pharmacy. Inspect fictional observations, errors and the risk explanation. Select 7 days and use 120 starting units with no scheduled deliveries. Normal demand is 20 units/day on fresh demo history. Click +100%. The two rows show 6 and 3 full days of cover, with the first shortfalls on days 7 and 4 and 20 versus 160 unmet units. CityCare can cover part of that gap. The original inventory remains unchanged.
3. Select Greenway DEMO-E to illustrate the SRS example of 10 to 20 units/day. Try DEMO-F and a seven-day supplier delay. Add a future delivery, review the new baseline, then remove the demo entry. Schedule changes persist separately from what-if inputs.
4. Open DEMO-L to see insufficient data. Sign in as Pharmacy A to verify only its 12 SKUs are visible. Sign in as Customer to verify analytics are inaccessible and SmartFulfill still works.

### Verification

```powershell
npm run typecheck
npm test
npm run build
node --env-file=.env.local tests/isolated.cjs
npm start
```

The isolated runner requires localhost PostgreSQL and permission to create a temporary database. It seeds that database, starts a production server on a temporary loopback port, runs the existing order tests and F03 API tests, then drops only the database it created. Never run tests/integration.mjs directly against a shared database.
