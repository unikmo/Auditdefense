# Heaude

US healthcare audit-organization workspace operated by TSquare Ventures LLC.

This repository is a self-contained Node.js application: static pages in `public/`, a local HTTP server in `server.mjs`, and a SQLite database created under `HEAUDE_DATA_DIR`.

## Run

```bash
npm ci
npm start
```

The server listens on `127.0.0.1:39130` by default. Put Caddy in front for `https://heaude.com`.

## Deploy notes

Copy `.env.example` and set `SESSION_SECRET`, Stripe keys, and mail settings. Default mail transport is SMTP (`SMTP_HOST`, `SMTP_PORT`, `SMTP_SECURE`, `SMTP_USER`, `SMTP_PASSWORD`). Optional `MAIL_TRANSPORT=resend` uses `RESEND_API_KEY`. Optional `MAIL_TRANSPORT=mailgun` uses `MAILGUN_API_KEY` and `MAILGUN_DOMAIN`. `MAIL_FROM` defaults to `Heaude <noreply@heaude.com>`. Existing `CONTACT_SMTP_*` values remain accepted as aliases.

New accounts stay `pending` until the user opens `${PUBLIC_SITE_URL}/auth/verify?token=...` or enters the 6-digit code. Admin alerts go to `ADMIN_NOTIFY_EMAIL`.

## Local preview

```bash
npm start
```

Then open `http://127.0.0.1:39130` or `http://127.0.0.1:39130/auth`.

## Safety boundary

This product is workflow/evidence-management software, not legal advice. Heaude manages the audit, not the patient records. Do not enter patient identifiers or PHI.
