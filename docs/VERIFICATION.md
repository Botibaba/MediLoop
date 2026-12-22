# Milestone 1 verification

Executed in development environment on 23 December 2026.

- Next.js production build: PASS (compiled and completed TypeScript check).
- Vitest: 6 tests PASS (SRS quote, shortage, reservation, split allocation, deterministic ranking, objective comparison).
- Real PostgreSQL integration using an isolated embedded PostgreSQL process and the production Next.js server: PASS. The test verified exact ৳409.00 quote, repeat checkout idempotency, pharmacy isolation (403), invalid dispatcher transition (409), valid pharmacy confirmations and preparation, pickup/delivery, stock commit, staleness after price adjustment, rejection and release, and concurrent checkouts (one 201, one 409).
- Health endpoint connected to PostgreSQL: PASS.
- Browser visual smoke test: NOT RUN. The installed Chromium wrapper could not locate its executable. Responsive CSS is implemented; manual verification at 360, 768 and 1366px remains required.
- Production GitHub and Vercel setup: NOT PERFORMED. Existing matching repository not found in connected installations. Source is prepared for the actual developer's own account and deployment.
- Performance benchmarks and complete WCAG audit: NOT RUN.
- Demo-safe constraints: no real sales, payments, prescription processing or patient details.

Additional scope notes: an authenticated transaction lazily expires unconfirmed holds; a scheduler is not included. The optional interactive admin reset is not included; a guarded CLI reset is provided instead. Login has hashed passwords and opaque cookie sessions but dedicated login rate limiting and production operational hardening remain to be added before any public-facing non-academic use. The SQL schema stores quote and master order pricing/request snapshots as JSONB, with pharmacy order lines, inventory holds, inventory movements and order events as relational records. This is a prototype implementation, not a licensed pharmacy service.
