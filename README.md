# Heaude

US healthcare audit-organization workspace operated by TSquare Ventures LLC.

This repository is a self-contained Node.js application: static pages in `public/`, a local HTTP server in `server.mjs`, and a SQLite database created under `HEAUDE_DATA_DIR`.

## Run

```bash
npm ci
npm start
```

The server listens on `127.0.0.1:39130` by default. Put Caddy in front for `https://heaude.com`.

## Local preview

```bash
npm start
```

Then open `http://127.0.0.1:39130` or `http://127.0.0.1:39130/auth`.

## Safety boundary

This product is workflow/evidence-management software, not legal advice. Heaude manages the audit, not the patient records. Do not enter patient identifiers or PHI.
