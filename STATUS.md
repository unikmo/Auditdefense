# Heaude build status

Last updated: 2026-12-28

## Runtime

- Self-contained Node.js server: `server.mjs`
- Default bind: `127.0.0.1:39130`
- Database: SQLite via `node:sqlite` at `$HEAUDE_DATA_DIR/heaude.sqlite`
- Auth: local users, scrypt password hashes, signed HttpOnly session cookies
- Payments: Stripe Checkout in USD with card and US ACH
- Admin review: `/admin` requires `ADMIN_USER` / `ADMIN_PASSWORD` or an admin session

## Safety boundary

Heaude manages the audit, not the patient records. Original clinical records remain in the practice EHR. Public pages, free triage, and the workspace track de-identified evidence references only. Do not enter patient identifiers or PHI.
